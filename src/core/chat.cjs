'use strict';

const { BUILTIN_TOOLS, executeTool, MAX_TOOL_OUTPUT } = require('./tools.cjs');

const MAX_BUFFER_TEXT = 400;
const MAX_REASONING_HEAD = 600;
const MAX_REASONING_WAIT = 16000;
const MAX_TOOL_ROUNDS = 4;

function abortError() {
  const error = new Error('已停止');
  error.name = 'AbortError';
  return error;
}

function normalizeToolCalls(map) {
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, call]) => ({
      id: call.id || ('call_' + index),
      type: 'function',
      function: { name: String(call.name || ''), arguments: String(call.arguments || '{}') },
    }))
    .filter((call) => call.function.name);
}

/**
 * Run one assistant turn through the plugin pipeline.
 * conversation.messages must already include the latest user message.
 */
async function runChat({ host, providerConfig, conversation, modeId, emit = () => {}, signal, fetchImpl, requestId = '', runtimeOptions = {} }) {
  if (!host) throw new Error('缺少 PluginHost');
  if (!providerConfig || !providerConfig.url || !providerConfig.model) throw new Error('请先在设置里配置 Provider URL 与模型');
  if (!conversation || !Array.isArray(conversation.messages)) throw new Error('非法会话');
  const last = conversation.messages[conversation.messages.length - 1];
  if (!last || last.role !== 'user') throw new Error('会话最后一条必须是用户消息');

  const mode = host.getMode(modeId) || host.getMode('strong') || { id: 'strong', name: '强', retryMax: 0, retryStages: [], historyScrub: false, tailAnchor: false };
  const provider = host.getProvider(providerConfig.provider || 'openai-compatible');
  if (!provider) throw new Error('Provider 未注册：' + (providerConfig.provider || 'openai-compatible'));

  const maxRetries = Math.max(0, Number(mode.retryMax) || 0);
  const baseParams = {
    disableThinking: providerConfig.disableThinking,
    temperature: providerConfig.temperature,
    maxTokens: providerConfig.maxTokens,
    topP: providerConfig.topP,
    frequencyPenalty: providerConfig.frequencyPenalty,
    presencePenalty: providerConfig.presencePenalty,
  };

  const workingMessages = conversation.messages.map((m) => {
    const item = { role: m.role, content: m.content };
    if (Array.isArray(m.tool_calls) && m.tool_calls.length) item.tool_calls = m.tool_calls;
    if (m.tool_call_id) item.tool_call_id = m.tool_call_id;
    return item;
  });
  const tools = providerConfig.toolsEnabled === false ? [] : BUILTIN_TOOLS;
  const maxToolRounds = Math.max(0, Math.min(8, Number(providerConfig.maxToolRounds) || MAX_TOOL_ROUNDS));

  let finalText = '';
  let finishReason = 'stop';
  let totalAttempts = 0;
  let stopped = false;
  let stoppedText = '';
  let finalDecision = null;
  let finalUsage = null;
  let toolRound = 0;

  while (true) {
    let roundText = '';
    let roundFinish = 'stop';
    let roundDecision = null;
    let roundUsage = null;
    let roundToolCalls = [];
    let roundStopped = false;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (signal?.aborted) throw abortError();
      totalAttempts += 1;

      const baseDraft = {
        mode,
        system: '',
        messages: workingMessages.map((m) => ({ ...m })),
        params: { ...baseParams },
        attempt,
        retryStage: null,
        promptOverride: {
          customSystemPrompt: typeof runtimeOptions.customSystemPrompt === 'string' ? runtimeOptions.customSystemPrompt : '',
          mode: runtimeOptions.promptOverrideMode || 'off',
        },
      };
      const draft = await host.runWaterfall('prompt.build', baseDraft, { modeId: mode.id, attempt, requestId, services: runtimeOptions.services }) || baseDraft;
      const request = {
        url: providerConfig.url,
        apiKey: providerConfig.apiKey || '',
        model: providerConfig.model,
        system: draft.system || '',
        messages: Array.isArray(draft.messages) ? draft.messages : baseDraft.messages,
        params: { ...baseDraft.params, ...(draft.params || {}) },
        tools,
        tool_choice: tools.length ? 'auto' : undefined,
        signal: null,
        fetchImpl,
      };

      emit({ type: 'status', requestId, status: attempt === 0 ? 'requesting' : 'retry-request', attempt, maxRetries, stage: draft.retryStage || null, modeId: mode.id });

      const attemptAbort = new AbortController();
      let timeoutFired = false;
      let userAborted = false;
      const timeoutMs = Math.max(5000, Number(providerConfig.timeoutMs) || 120000);
      const timer = setTimeout(() => { timeoutFired = true; attemptAbort.abort(); }, timeoutMs);
      const onExternal = () => { userAborted = true; attemptAbort.abort(); };
      if (signal) {
        if (signal.aborted) { clearTimeout(timer); throw abortError(); }
        signal.addEventListener('abort', onExternal, { once: true });
      }
      request.signal = attemptAbort.signal;

      let text = '';
      let reasoningHead = '';
      let reasoningChars = 0;
      let sawTool = false;
      let finish = '';
      let decision = null;
      let usage = null;
      let committed = false;
      const buffer = [];
      const toolCallMap = new Map();
      const state = { text: '', reasoningHead: '', reasoningChars: 0, sawTool: false, decision: null, attempt, mode, finalCheck: false };

      const emitDelta = (channel, piece) => { if (piece) emit({ type: 'delta', requestId, channel, text: piece }); };
      const commitBuffer = () => {
        if (committed) return;
        committed = true;
        if (sawTool) { buffer.length = 0; return; }
        for (const item of buffer) emitDelta(item.type, item.text);
        buffer.length = 0;
      };

      try {
        const stream = provider.stream(request, { signal: attemptAbort.signal, fetchImpl });
        for await (const event of stream) {
          if (!event || typeof event !== 'object') continue;
          if (event.type === 'text') {
            const piece = String(event.text || '');
            if (!piece) continue;
            text += piece;
            if (!sawTool) { if (!committed) buffer.push({ type: 'text', text: piece }); else emitDelta('text', piece); }
          } else if (event.type === 'reasoning') {
            const piece = String(event.text || '');
            if (!piece) continue;
            reasoningChars += piece.length;
            if (reasoningHead.length < MAX_REASONING_HEAD) reasoningHead += piece.slice(0, MAX_REASONING_HEAD - reasoningHead.length);
            if (!committed) buffer.push({ type: 'reasoning', text: piece }); else emitDelta('reasoning', piece);
          } else if (event.type === 'tool_call_delta') {
            sawTool = true;
            buffer.length = 0;
            const idx = Number.isInteger(event.index) ? event.index : 0;
            const cur = toolCallMap.get(idx) || { id: '', name: '', arguments: '' };
            if (event.id) cur.id = String(event.id);
            if (event.name) cur.name += String(event.name);
            if (event.arguments) cur.arguments += String(event.arguments);
            toolCallMap.set(idx, cur);
            continue;
          } else if (event.type === 'tool_call') {
            sawTool = true;
            buffer.length = 0;
            const idx = toolCallMap.size;
            toolCallMap.set(idx, { id: String(event.id || ''), name: String(event.name || ''), arguments: String(event.arguments || '') });
            continue;
          } else if (event.type === 'finish') {
            finish = String(event.reason || 'stop');
          } else if (event.type === 'usage') {
            usage = event.usage && typeof event.usage === 'object' ? event.usage : null;
          }

          state.text = text;
          state.reasoningHead = reasoningHead;
          state.reasoningChars = reasoningChars;
          state.sawTool = sawTool;
          state.decision = decision;
          state.finalCheck = event.type === 'finish' && !committed;
          if (!committed) {
            await host.emit('stream.chunk', state, { attempt, modeId: mode.id, requestId });
            if (state.decision) { decision = state.decision; attemptAbort.abort(); break; }
            if (!sawTool && (text.length >= MAX_BUFFER_TEXT || reasoningChars >= MAX_REASONING_WAIT || finish || event.type === 'finish')) commitBuffer();
          } else if (event.type === 'finish') {
            finishReason = event.reason || finishReason;
          }
        }
      } catch (error) {
        if (userAborted || signal?.aborted) { stopped = true; stoppedText = text; roundStopped = true; break; }
        if (timeoutFired) { clearTimeout(timer); throw new Error('请求超时（' + Math.round(timeoutMs / 1000) + ' 秒）'); }
        if (decision) { /* expected abort after refusing stream */ }
        else { clearTimeout(timer); throw error; }
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onExternal);
      }

      if (!decision && !sawTool) {
        // Make one final refusal check on the complete buffered text (e.g. refusal sent in one short SSE chunk).
        state.text = text; state.reasoningHead = reasoningHead; state.reasoningChars = reasoningChars; state.sawTool = sawTool; state.decision = decision; state.finalCheck = true;
        await host.emit('stream.chunk', state, { attempt, modeId: mode.id, requestId });
        if (state.decision) decision = state.decision;
      }

      if (decision && attempt < maxRetries) {
        const nextStage = Array.isArray(mode.retryStages) ? mode.retryStages[attempt] || 'nudge' : 'nudge';
        emit({ type: 'retry', requestId, attempt: attempt + 1, maxRetries, stage: nextStage, reason: decision });
        continue;
      }

      roundDecision = decision;
      roundUsage = usage;
      roundText = text;
      roundFinish = finish || 'stop';
      roundToolCalls = normalizeToolCalls(toolCallMap);
      if (!committed) commitBuffer();
      break;
    }

    if (roundStopped) break;

    if (roundToolCalls.length && toolRound < maxToolRounds) {
      workingMessages.push({ role: 'assistant', content: roundText || '', tool_calls: roundToolCalls });
      for (const call of roundToolCalls) {
        emit({ type: 'tool', requestId, name: call.function.name, status: 'running' });
        let result;
        try {
          const args = JSON.parse(call.function.arguments || '{}');
          result = executeTool(call.function.name, args);
        } catch (error) {
          result = '工具执行失败：' + String(error?.message || error);
        }
        const content = String(result).slice(0, MAX_TOOL_OUTPUT);
        workingMessages.push({ role: 'tool', tool_call_id: call.id, name: call.function.name, content });
        emit({ type: 'tool', requestId, name: call.function.name, status: 'done' });
      }
      toolRound += 1;
      continue;
    }

    finalDecision = roundDecision;
    finalUsage = roundUsage;
    finalText = roundText;
    finishReason = roundFinish;
    break;
  }

  if (stopped) {
    return { text: stoppedText, meta: { attempts: totalAttempts, modeId: mode.id, finishReason: 'stopped', stopped: true, refused: false, refusal: '', usage: finalUsage, toolRounds: toolRound } };
  }

  const refused = !!finalDecision;
  const after = await host.runWaterfall('response.after', { text: finalText, meta: { attempts: totalAttempts, modeId: mode.id, finishReason, refused, refusal: finalDecision || '', usage: finalUsage, toolRounds: toolRound } }, { requestId, services: runtimeOptions.services });
  if (after && typeof after.text === 'string') finalText = after.text;
  return { text: finalText, meta: { attempts: totalAttempts, modeId: mode.id, finishReason, refused, refusal: finalDecision || '', usage: finalUsage, toolRounds: toolRound } };
}

module.exports = { runChat };
