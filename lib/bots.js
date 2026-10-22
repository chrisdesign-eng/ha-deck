// Chat bots: Telegram (long polling, no public port needed) and 企业微信自建应用 (callback).
import crypto from 'node:crypto';
import { jsonOrThrow } from './net.js';
import { log } from './store.js';

export class Bots {
  constructor(settings, ai, fetchX, events) {
    this.settings = settings; this.ai = ai; this.fetch = fetchX; this.events = events;
    this.tg = { status: '未启用', offset: 0, running: false, gen: 0, hist: new Map() };
    this.wx = { status: '未启用', token: '', exp: 0, hist: new Map() };
    settings.on('change', keys => { if (keys.includes('bots') || keys.includes('net')) this.start(); });
  }
  start() { this.startTelegram(); const w = this.settings.get().bots.wecom; this.wx.status = w.enabled ? (w.corpId && w.secret && w.token && w.aesKey ? '等待企业微信回调' : '配置不完整') : '未启用'; }

  // ---------- Telegram ----------
  tgCfg() { return this.settings.get().bots.telegram; }
  async tgApi(method, body) {
    const c = this.tgCfg();
    const res = await this.fetch(`https://api.telegram.org/bot${c.token}/${method}`, { method: 'POST', timeout: 40000, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }, c.useProxy);
    const d = await jsonOrThrow(res, 'Telegram'); if (!d.ok) throw new Error(d.description || 'Telegram 接口错误'); return d.result;
  }
  startTelegram() {
    const c = this.tgCfg(), gen = ++this.tg.gen;
    if (!c.enabled || !c.token) { this.tg.status = c.enabled ? '缺少 Bot Token' : '未启用'; return; }
    this.tg.status = '连接中';
    const loop = async () => {
      let fails = 0;
      while (gen === this.tg.gen) {
        try {
          const ups = await this.tgApi('getUpdates', { offset: this.tg.offset, timeout: 25, allowed_updates: ['message'] });
          this.tg.status = '运行中'; fails = 0;
          for (const u of ups) { this.tg.offset = u.update_id + 1; if (u.message?.text) this.onTelegram(u.message).catch(e => log('Telegram 处理失败', e.message)); }
        } catch (e) {
          this.tg.status = '连接失败：' + e.message.slice(0, 80);
          await new Promise(r => setTimeout(r, Math.min(60e3, 3000 * 2 ** fails++)));
        }
      }
    };
    loop();
  }
  async onTelegram(m) {
    const chat = String(m.chat.id), allowed = (this.tgCfg().chatIds || []).map(String);
    if (!allowed.includes(chat)) {
      await this.tgApi('sendMessage', { chat_id: chat, text: `你的 Chat ID 是 ${chat}。\n请管理员在寓控后台「消息与提醒」里把它加入允许列表，之后就能用这里控制家里的设备。` });
      return;
    }
    if (m.text === '/start' || m.text === '/help') {
      await this.tgApi('sendMessage', { chat_id: chat, text: '直接发消息就行，例如：\n打开客厅灯\n空调调到 26 度\n卧室温度多少\n执行睡眠模式' });
      return;
    }
    await this.tgApi('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {});
    const reply = await this.converse(this.tg.hist, chat, m.text, `Telegram（${m.from?.first_name || chat}）`);
    await this.tgApi('sendMessage', { chat_id: chat, text: reply });
  }
  async telegramBroadcast(text) {
    const c = this.tgCfg();
    if (!c.token) throw new Error('没有配置 Telegram Bot Token');
    if (!c.chatIds?.length) throw new Error('Telegram 允许列表为空，先给机器人发一条消息拿到 Chat ID');
    for (const id of c.chatIds) await this.tgApi('sendMessage', { chat_id: id, text });
  }

  // short per-chat memory so follow-ups like 「再调暗一点」 work
  async converse(store, key, text, who) {
    const h = store.get(key);
    const hist = h && Date.now() - h.t < 10 * 60e3 ? h.msgs : [];
    hist.push({ role: 'user', content: text });
    let reply;
    try { reply = (await this.ai.chat(hist, who)).reply; } catch (e) { reply = '出错了：' + e.message; }
    hist.push({ role: 'assistant', content: reply });
    store.set(key, { t: Date.now(), msgs: hist.slice(-8) });
    return reply;
  }

  // ---------- 企业微信自建应用 ----------
  wxCfg() { return this.settings.get().bots.wecom; }
  sign(...parts) { return crypto.createHash('sha1').update(parts.sort().join('')).digest('hex'); }
  decrypt(enc) {
    const key = Buffer.from(this.wxCfg().aesKey + '=', 'base64');
    const d = crypto.createDecipheriv('aes-256-cbc', key, key.subarray(0, 16)); d.setAutoPadding(false);
    let buf = Buffer.concat([d.update(enc, 'base64'), d.final()]);
    const pad = buf[buf.length - 1]; buf = buf.subarray(0, buf.length - pad);
    const len = buf.readUInt32BE(16);
    return { msg: buf.subarray(20, 20 + len).toString('utf8'), corpId: buf.subarray(20 + len).toString('utf8') };
  }
  verify(q) {
    const c = this.wxCfg();
    if (!c.enabled || !c.token || !c.aesKey) throw new Error('企业微信应用未配置');
    if (this.sign(c.token, q.timestamp, q.nonce, q.echostr || q.encrypt) !== q.msg_signature) throw new Error('签名校验失败');
  }
  // GET: URL verification when saving the callback address in the 企业微信 console
  wecomVerify(q) { this.verify(q); const r = this.decrypt(q.echostr); this.wx.status = '回调地址已验证'; return r.msg; }
  // POST: incoming message; answer asynchronously through the message API
  wecomMessage(q, xml) {
    const enc = (xml.match(/<Encrypt><!\[CDATA\[([\s\S]*?)\]\]><\/Encrypt>/) || [])[1];
    if (!enc) throw new Error('消息格式不对');
    this.verify({ ...q, encrypt: enc });
    const { msg, corpId } = this.decrypt(enc);
    const c = this.wxCfg(); if (corpId !== c.corpId) throw new Error('企业 ID 不匹配');
    const tag = n => (msg.match(new RegExp(`<${n}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${n}>`)) || msg.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`)) || [])[1];
    const from = tag('FromUserName'), type = tag('MsgType'), content = tag('Content');
    this.wx.status = '运行中';
    if (type !== 'text' || !content) return;
    const allow = String(c.users || '').split(/[,，\s]+/).filter(Boolean);
    if (allow.length && !allow.includes(from)) { this.wxSend(from, `你（${from}）不在允许列表里，请联系管理员。`).catch(() => {}); return; }
    this.converse(this.wx.hist, from, content, `企业微信（${from}）`).then(r => this.wxSend(from, r)).catch(e => log('企业微信回复失败', e.message));
  }
  async wxToken() {
    if (this.wx.token && Date.now() < this.wx.exp) return this.wx.token;
    const c = this.wxCfg();
    const res = await this.fetch(`https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(c.corpId)}&corpsecret=${encodeURIComponent(c.secret)}`);
    const d = await jsonOrThrow(res, '企业微信'); if (d.errcode) throw new Error(d.errmsg);
    this.wx.token = d.access_token; this.wx.exp = Date.now() + (d.expires_in - 300) * 1000; return this.wx.token;
  }
  async wxSend(user, text) {
    const c = this.wxCfg(), tk = await this.wxToken();
    const res = await this.fetch(`https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=${tk}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ touser: user, msgtype: 'text', agentid: Number(c.agentId), text: { content: text } }) });
    const d = await jsonOrThrow(res, '企业微信'); if (d.errcode) throw new Error(d.errmsg + (d.errcode === 60020 ? '（需要在企业微信后台把服务器 IP 加入「企业可信IP」）' : ''));
  }
}
