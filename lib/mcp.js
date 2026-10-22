// MCP (Model Context Protocol) server for voice devices and AI clients.
// 1) HTTP endpoint: POST /api/v1/mcp with header "Authorization: Bearer <密钥>" (JSON-RPC 2.0)
// 2) 小智 AI 接入点: the server connects out to the wss:// address from the 小智 console,
//    so no public port is needed.
import WebSocket from 'ws';
import { TOOLS, runTool } from './tools.js';
import { log } from './store.js';

const VERSION = '1.0.0';

export class MCP {
  constructor(settings, ha, ai, events) {
    this.settings = settings; this.ha = ha; this.ai = ai; this.events = events;
    this.xz = null; this.xzStatus = '未配置'; this.xzRetry = 0; this.xzTimer = null;
    settings.on('change', keys => { if (keys.includes('mcp')) this.startXiaozhi(); });
  }
  tools() {
    return [
      { name: 'home_command', description: '用一句中文控制或查询家里的设备，例如「打开客厅灯」「空调调到26度」「卧室温度多少」。优先使用这个工具。',
        inputSchema: { type: 'object', properties: { text: { type: 'string', description: '用户说的话' } }, required: ['text'] } },
      ...TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: t.schema }))
    ];
  }
  async callTool(name, args, via) {
    if (name === 'home_command') {
      const r = await this.ai.chat([{ role: 'user', content: String(args.text || '') }], via);
      return r.reply;
    }
    const ctx = { ha: this.ha, settings: this.settings, actions: [] };
    const out = await runTool(ctx, name, args);
    if (ctx.actions.length) this.events.add('mcp', `${via} 控制设备`, out);
    return out;
  }
  async handle(msg, via = 'MCP') {
    if (Array.isArray(msg)) { const r = (await Promise.all(msg.map(m => this.handle(m, via)))).filter(Boolean); return r.length ? r : null; }
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    const { id, method } = msg, params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    if (id === undefined || id === null) return null; // notifications (e.g. notifications/initialized)
    const ok = result => ({ jsonrpc: '2.0', id, result });
    switch (method) {
      case 'initialize': return ok({ protocolVersion: params.protocolVersion || '2025-03-26', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'ha-deck', title: '寓控中枢', version: VERSION } });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: this.tools() });
      case 'tools/call':
        try { return ok({ content: [{ type: 'text', text: await this.callTool(params.name, params.arguments || {}, via) }], isError: false }); }
        catch (e) { return ok({ content: [{ type: 'text', text: '执行失败：' + e.message }], isError: true }); }
      case 'resources/list': return ok({ resources: [] });
      case 'prompts/list': return ok({ prompts: [] });
      default: return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
    }
  }

  startXiaozhi() {
    clearTimeout(this.xzTimer);
    const old = this.xz; this.xz = null; try { old && old.close(); } catch {}
    const url = this.settings.get().mcp.xiaozhiUrl;
    if (!url) { this.xzStatus = '未配置'; return; }
    if (!/^wss?:\/\//.test(url)) { this.xzStatus = '地址应以 wss:// 开头'; return; }
    this.xzStatus = '连接中';
    let ws;
    try { ws = new WebSocket(url, { handshakeTimeout: 10000 }); } catch (e) { this.xzStatus = '地址无效'; return; }
    this.xz = ws;
    ws.on('open', () => { this.xzStatus = '已连接'; this.xzRetry = 0; log('已连接小智 AI 接入点'); });
    ws.on('message', async d => {
      let m; try { m = JSON.parse(d); } catch { return; }
      try {
        const r = await this.handle(m, '小智 AI');
        if (r && ws.readyState === 1) ws.send(JSON.stringify(r));
      } catch (e) { log('小智消息处理失败', e.message); }
    });
    const ping = setInterval(() => { if (ws.readyState === 1) ws.ping(); }, 30000);
    ws.on('error', e => { this.xzStatus = '连接失败：' + (e.code || e.message); });
    ws.on('close', () => {
      clearInterval(ping);
      if (this.xz !== ws) return;
      if (this.xzStatus === '已连接') this.xzStatus = '已断开，正在重连';
      this.xzTimer = setTimeout(() => this.startXiaozhi(), Math.min(60e3, 2000 * 2 ** this.xzRetry++));
    });
  }
}
