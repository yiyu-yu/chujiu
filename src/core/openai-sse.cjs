'use strict';

/**
 * OpenAI-compatible Chat Completions streaming bridge.
 * Emits plain delta objects: {type:'reasoning'|'text'|'finish', text?, reason?}.
 */

function normalizeMessageContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return contentText(content);
  const parts = [];
  for (const part of content) {
    if (typeof part === 'string') {
      if (part) parts.push({ type: 'text', text: part });
      continue;
    }
    if (!part || typeof part !== 'object') continue;
    if (part.type === 'text' || typeof part.text === 'string') {
      const text = String(part.text ?? '');
      if (text) parts.push({ type: 'text', text });
    } else if (part.type === 'image_url') {
      const url = typeof part.image_url === 'string' ? part.image_url : part.image_url?.url;
      if (typeof url === 'string' && url.trim()) parts.push({ type: 'image_url', image_url: { url: url.trim() } });
    }
  }
  if (!parts.length) return '';
  if (!parts.some((part) => part.type === 'image_url')) return parts.map((part) => part.text).join('');
  return parts;
}

function contentText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value.map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part.text === 'string') return part.text;
      if (part && typeof part.content === 'string') return part.content;
      return '';
    }).join('');
  }
  return '';
}

function eventFromJSON(obj) {
  const choices = Array.isArray(obj?.choices) ? obj.choices : [];
  const choice = choices[0];
  const events = [];
  if (obj?.error) {
    throw new Error('上游返回错误：' + String(obj.error.message || obj.error.code || 'unknown error').slice(0, 300));
  }
  if (obj?.usage && typeof obj.usage === 'object') events.push({ type: 'usage', usage: obj.usage });
  if (!choice) return { events, finishReason: '' };
  const delta = choice.delta || {};
  const reasoning = delta.reasoning_content ?? delta.reasoning;
  if (typeof reasoning === 'string' && reasoning) events.push({ type: 'reasoning', text: reasoning });
  const text = contentText(delta.content);
  if (text) events.push({ type: 'text', text });
  if (Array.isArray(delta.tool_calls)) {
    for (const call of delta.tool_calls) {
      if (!call || typeof call !== 'object') continue;
      events.push({
        type: 'tool_call_delta',
        index: Number.isInteger(call.index) ? call.index : 0,
        id: typeof call.id === 'string' ? call.id : '',
        name: typeof call.function?.name === 'string' ? call.function.name : '',
        arguments: typeof call.function?.arguments === 'string' ? call.function.arguments : '',
      });
    }
  }
  return { events, finishReason: choice.finish_reason ? String(choice.finish_reason) : '' };
}

/** Parse an SSE ReadableStream body. Exported for unit tests. */
async function* parseSSEStream(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finishReason = '';
  let sawDone = false;
  const handle = (line) => {
    const clean = String(line || '').replace(/\r$/, '');
    if (!clean.startsWith('data:')) return [];
    const payload = clean.slice(5).trim();
    if (!payload) return [];
    if (payload === '[DONE]') { sawDone = true; return []; }
    let obj;
    try { obj = JSON.parse(payload); } catch { return []; }
    const parsed = eventFromJSON(obj);
    if (parsed.finishReason) finishReason = parsed.finishReason;
    return parsed.events;
  };
  let readerDone = false;
  try {
    while (!sawDone) {
      const { done, value } = await reader.read();
      if (done) readerDone = true;
      if (value) buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        for (const event of handle(line)) yield event;
        if (sawDone) break;
      }
      // Some gateways send finish_reason but never send [DONE] and keep the socket open.
      // Stop consuming once the choice is finished so the turn cannot hang after the answer.
      if (finishReason) break;
      if (done) break;
    }
    buffer += decoder.decode();
    if (!sawDone && buffer.trim()) {
      for (const event of handle(buffer)) yield event;
    }
    yield { type: 'finish', reason: finishReason || 'stop' };
  } finally {
    if (!readerDone) { try { await reader.cancel(); } catch { /* ignore */ } }
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
}

/**
 * @param {object} opts
 * @param {string} opts.url        Full chat/completions URL
 * @param {string} [opts.apiKey]
 * @param {string} opts.model
 * @param {string} [opts.system]   System prompt (prepended as first message)
 * @param {Array}  opts.messages   Conversation messages ({role:'user'|'assistant', content:string})
 * @param {object} [opts.params]   { disableThinking, temperature, maxTokens }
 * @param {AbortSignal} [opts.signal]
 * @param {Function} [opts.fetchImpl]
 */
async function* streamOpenAI(opts) {
  const { url, apiKey, model, system, messages, params = {}, signal, fetchImpl = globalThis.fetch } = opts || {};
  if (!url) throw new Error('未配置 Provider URL');
  if (!model) throw new Error('未配置模型名');
  if (typeof fetchImpl !== 'function') throw new Error('当前环境没有 fetch');

  const outMessages = [];
  if (system && String(system).trim()) outMessages.push({ role: 'system', content: String(system) });
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!message) continue;
    if (message.role === 'tool') {
      outMessages.push({ role: 'tool', tool_call_id: String(message.tool_call_id || ''), content: contentText(message.content) });
      continue;
    }
    if (message.role !== 'user' && message.role !== 'assistant') continue;
    const content = normalizeMessageContent(message.content);
    const item = { role: message.role, content };
    if (Array.isArray(message.tool_calls) && message.tool_calls.length) item.tool_calls = message.tool_calls;
    if ((typeof content === 'string' ? content : content.length) || item.tool_calls) outMessages.push(item);
  }
  const body = { model, messages: outMessages, stream: true };
  if (Array.isArray(opts.tools) && opts.tools.length) {
    body.tools = opts.tools;
    body.tool_choice = opts.tool_choice || 'auto';
  }
  if (params.disableThinking === true) body.thinking = { type: 'disabled' };
  if (Number.isFinite(Number(params.maxTokens)) && Number(params.maxTokens) > 0) body.max_tokens = Number(params.maxTokens);
  if (Number.isFinite(Number(params.temperature)) && params.temperature !== null && params.temperature !== '') body.temperature = Number(params.temperature);
  for (const [key, field] of [['topP', 'top_p'], ['frequencyPenalty', 'frequency_penalty'], ['presencePenalty', 'presence_penalty']]) {
    const value = params[key];
    if (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))) body[field] = Number(value);
  }

  const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
  if (apiKey) headers.Authorization = 'Bearer ' + apiKey;

  let response;
  const retryableStatuses = new Set([429, 500, 502, 503, 504]);
  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    } catch (error) {
      if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) throw error;
      if (attempt < 2) { await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1))); continue; }
      throw new Error('网络请求失败：' + String(error?.message || error));
    }
    if (retryableStatuses.has(response.status) && attempt < 2) {
      try { await response.text(); } catch { /* ignore */ }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      continue;
    }
    break;
  }
  if (!response.ok) {
    let detail = '';
    try { detail = String(await response.text()).slice(0, 300); } catch { /* ignore */ }
    throw new Error(`上游 HTTP ${response.status}${detail ? '：' + detail : ''}`);
  }
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream')) {
    // Some local gateways ignore stream:true and answer with a JSON ChatCompletion.
    let json;
    try { json = await response.json(); } catch { throw new Error('上游响应不是 SSE，也不是合法 JSON'); }
    if (json?.error) throw new Error('上游返回错误：' + String(json.error.message || json.error.code || 'unknown error').slice(0, 300));
    const choice = json?.choices?.[0];
    const message = choice?.message || {};
    const reasoning = message.reasoning_content ?? message.reasoning;
    if (typeof reasoning === 'string' && reasoning) yield { type: 'reasoning', text: reasoning };
    const text = contentText(message.content);
    if (text) yield { type: 'text', text };
    if (Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        if (!call) continue;
        yield { type: 'tool_call', id: String(call.id || ''), name: String(call.function?.name || ''), arguments: String(call.function?.arguments || '') };
      }
    }
    if (json?.usage && typeof json.usage === 'object') yield { type: 'usage', usage: json.usage };
    yield { type: 'finish', reason: choice?.finish_reason ? String(choice.finish_reason) : 'stop' };
    return;
  }
  yield* parseSSEStream(response.body);
}

module.exports = { streamOpenAI, parseSSEStream, contentText, normalizeMessageContent };
