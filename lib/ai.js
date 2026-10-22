// AI assistant: fast path first, then a language model with device tools.
// Providers: any OpenAI-compatible API (DeepSeek, 通义千问, 豆包, Kimi, OpenAI, 本地 Ollama …) and Anthropic Claude.
import { TOOLS, runTool, homeSummary } from './tools.js';
import { fastPath } from './intent.js';
import { jsonOrThrow } from './net.js';

export const PRESETS = [
  { id: 'deepseek', name: 'DeepSeek', provider: 'openai', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  { id: 'qwen', name: '通义千问', provider: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'doubao', name: '豆包（火山方舟）', provider: 'openai', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: '' },
  { id: 'kimi', name: 'Kimi', provider: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { id: 'openai', name: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: '' },
  { id: 'claude', name: 'Claude', provider: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-5-5' },
  { id: 'ollama', name: '本地 Ollama', provider: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5' }
];

const MAX_STEPS = 6;

export class AI {
  constructor(settings, ha, events, fetchX) { this.settings = settings; this.ha = ha; this.events = events; this.fetch = fetchX; }

  system() {
    const now = new Date().toLocaleString('zh-CN', { hour12: false, weekday: 'long' });
    const extra = this.settings.get().ai.extraPrompt;
    return `你是这个家的智能家居助手，通过工具控制 Home Assistant 里的设备。现在是 ${now}。
规则：
- 用简短自然的中文回答，像家人说话，不要用 Markdown 标题。
- 用户要控制设备时直接调用 control_device，不要先问“确定吗”。一句话涉及多个设备就逐个调用。
- 不确定指的是哪个设备时，先用下面的清单判断；仍不确定就简短追问。
- 不要编造设备或状态。开门锁、解除安防这类操作工具会拒绝，照实告诉用户。
- 完成后用一句话说明做了什么。
${extra ? '补充说明：' + extra + '\n' : ''}
设备清单（实体ID|名称|房间|状态）：
${homeSummary(this.ha)}`;
  }

  async chat(messages, who = '') {
    const ctx = { ha: this.ha, settings: this.settings, actions: [] };
    const last = [...messages].reverse().find(m => m.role === 'user')?.content || '';
    if (!last.trim()) return { reply: '想让我做点什么？', actions: [] };
    const fast = await fastPath(ctx, last).catch(e => ({ reply: '执行失败：' + e.message, actions: [] }));
    if (fast) { this.log(who, last, fast.reply, fast.actions, '快速通道'); return { ...fast, via: 'fast' }; }
    const cfg = this.settings.get().ai;
    if (!cfg.apiKey && !/127\.0\.0\.1|localhost|ollama/.test(cfg.baseUrl)) {
      return { reply: '这句话需要 AI 模型来理解，但管理员还没有配置。在后台「AI 助手」里填上接口和密钥就能用了。像「打开客厅灯」「空调调到 24 度」这样的简单指令不需要 AI 也能执行。', actions: [], via: 'none' };
    }
    if (!this.ha.connected) return { reply: '服务器暂时连不上 Home Assistant，稍后再试。', actions: [], via: 'none' };
    const hist = messages.filter(m => ['user', 'assistant'].includes(m.role) && m.content).slice(-10).map(m => ({ role: m.role, content: String(m.content).slice(0, 2000) }));
    const reply = cfg.provider === 'anthropic' ? await this.claude(cfg, hist, ctx) : await this.openai(cfg, hist, ctx);
    this.log(who, last, reply, ctx.actions, cfg.model);
    return { reply, actions: ctx.actions, via: 'ai' };
  }

  log(who, q, reply, actions, via) {
    if (actions?.length) this.events?.add('ai', `${who ? who + ' ' : ''}通过助手：${q.slice(0, 40)}`, reply.slice(0, 200), { via });
  }

  async tool(ctx, name, args) {
    try { return await runTool(ctx, name, args); } catch (e) { return '失败：' + e.message; }
  }

  async openai(cfg, hist, ctx) {
    const url = cfg.baseUrl.replace(/\/$/, '') + '/chat/completions';
    const tools = TOOLS.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
    const msgs = [{ role: 'system', content: this.system() }, ...hist];
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await this.fetch(url, { method: 'POST', timeout: 60000, headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}) },
        body: JSON.stringify({ model: cfg.model, messages: msgs, tools, tool_choice: 'auto', temperature: 0.2 }) }, cfg.useProxy);
      const data = await jsonOrThrow(res, 'AI 接口');
      const msg = data.choices?.[0]?.message; if (!msg) throw new Error('AI 接口没有返回内容');
      if (msg.tool_calls?.length) {
        msgs.push({ role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls });
        for (const tc of msg.tool_calls) {
          let args = {}; try { args = JSON.parse(tc.function.arguments || '{}'); } catch {}
          msgs.push({ role: 'tool', tool_call_id: tc.id, content: await this.tool(ctx, tc.function.name, args) });
        }
        continue;
      }
      return (msg.content || '').trim() || '好的。';
    }
    return '操作步骤太多了，我先停在这里。可以把要求说得更具体一些。';
  }

  async claude(cfg, hist, ctx) {
    const url = (cfg.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '') + '/v1/messages';
    const tools = TOOLS.map(t => ({ name: t.name, description: t.description, input_schema: t.schema }));
    const msgs = hist.map(m => ({ role: m.role, content: m.content }));
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await this.fetch(url, { method: 'POST', timeout: 60000, headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: cfg.model, max_tokens: 1024, system: this.system(), messages: msgs, tools }) }, cfg.useProxy);
      const data = await jsonOrThrow(res, 'Claude 接口');
      const uses = (data.content || []).filter(b => b.type === 'tool_use');
      if (uses.length) {
        msgs.push({ role: 'assistant', content: data.content });
        const results = [];
        for (const u of uses) results.push({ type: 'tool_result', tool_use_id: u.id, content: await this.tool(ctx, u.name, u.input || {}) });
        msgs.push({ role: 'user', content: results });
        continue;
      }
      return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim() || '好的。';
    }
    return '操作步骤太多了，我先停在这里。可以把要求说得更具体一些。';
  }

  async test() {
    const cfg = this.settings.get().ai;
    const hist = [{ role: 'user', content: '只回复两个字：正常' }];
    const ctx = { ha: this.ha, settings: this.settings, actions: [] };
    const t0 = Date.now();
    const r = cfg.provider === 'anthropic' ? await this.claude(cfg, hist, ctx) : await this.openai(cfg, hist, ctx);
    return { ok: true, reply: r, ms: Date.now() - t0 };
  }
}
