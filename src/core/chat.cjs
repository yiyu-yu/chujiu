'use strict';

const MAX_BUFFER_TEXT = 400;
const MAX_REASONING_HEAD = 600;
const MAX_REASONING_WAIT = 16000;

function abortError() {
  const error = new Error('已停止');
  error.name = 'AbortError';
  return error;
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

  let finalText = '';
  let finishReason = 'stop';
  let attemptsUsed = 0;
  let stopped = false;
  let stoppedText = '';
  let finalDecision = null;
  let finalUsage = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (signal?.aborted) throw abortError();
    attemptsUsed = attempt + 1;
    const baseDraft = {
      mode,
      system: '',
      messages: conversation.messages.map((m) => ({ role: m.role, content: m.content })),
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
    const state = { text: '', reasoningHead: '', reasoningChars: 0, sawTool: false, decision: null, attempt, mode, finalCheck: false };

    const emitDelta = (channel, piece) => { if (piece) emit({ type: 'delta', requestId, channel, text: piece }); };
    const commitBuffer = () => {
      if (committed) return;
      committed = true;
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
          if (!committed) buffer.push({ type: 'text', text: piece }); else emitDelta('text', piece);
        } else if (event.type === 'reasoning') {
          const piece = String(event.text || '');
          if (!piece) continue;
          reasoningChars += piece.length;
          if (reasoningHead.length < MAX_REASONING_HEAD) reasoningHead += piece.slice(0, MAX_REASONING_HEAD - reasoningHead.length);
          if (!committed) buffer.push({ type: 'reasoning', text: piece }); else emitDelta('reasoning', piece);
        } else if (event.type === 'tool') {
          sawTool = true;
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
          if (text.length >= MAX_BUFFER_TEXT || reasoningChars >= MAX_REASONING_WAIT || finish || sawTool || event.type === 'finish') commitBuffer();
        } else if (event.type === 'finish') {
          finishReason = event.reason || finishReason;
        }
      }
    } catch (error) {
      if (userAborted || signal?.aborted) { stopped = true; stoppedText = text; break; }
      if (timeoutFired) { clearTimeout(timer); throw new Error('请求超时（' + Math.round(timeoutMs / 1000) + ' 秒）'); }
      if (decision) { /* expected abort after refusing stream */ }
      else { clearTimeout(timer); throw error; }
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternal);
    }

    if (!decision) {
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

    finalDecision = decision;
    finalUsage = usage;
    if (!committed) commitBuffer();
    finalText = text;
    finishReason = finish || 'stop';
    break;
  }

  if (stopped) {
    return { text: stoppedText, meta: { attempts: attemptsUsed, modeId: mode.id, finishReason: 'stopped', stopped: true, refused: false, refusal: '', usage: finalUsage } };
  }

  const refused = !!finalDecision;
  const after = await host.runWaterfall('response.after', { text: finalText, meta: { attempts: attemptsUsed, modeId: mode.id, finishReason, refused, refusal: finalDecision || '', usage: finalUsage } }, { requestId, services: runtimeOptions.services });
  if (after && typeof after.text === 'string') finalText = after.text;
  return { text: finalText, meta: { attempts: attemptsUsed, modeId: mode.id, finishReason, refused, refusal: finalDecision || '', usage: finalUsage } };
}

module.exports = { runChat };
