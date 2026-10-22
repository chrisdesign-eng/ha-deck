// fetch with an optional HTTP proxy, for services that are hard to reach from mainland China
// (Telegram, OpenAI, Claude). Configured in 后台 → 服务器 → 网络代理.
import { ProxyAgent, fetch } from 'undici';   // same undici for fetch and the proxy dispatcher

let agent = null, agentFor = '';

export function makeFetch(settings) {
  return (url, opts = {}, useProxy = false) => {
    const proxy = settings.get().net?.proxy;
    const o = { ...opts };
    if (useProxy && proxy) {
      if (agentFor !== proxy) { agent = new ProxyAgent(proxy); agentFor = proxy; }
      o.dispatcher = agent;
    }
    if (!o.signal) o.signal = AbortSignal.timeout(o.timeout || 30000);
    delete o.timeout;
    return fetch(url, o);
  };
}

export async function jsonOrThrow(res, what) {
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = null; }
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || data?.errmsg || data?.description || text.slice(0, 200) || res.statusText;
    throw new Error(`${what}返回错误（${res.status}）：${msg}`);
  }
  return data ?? text;
}
