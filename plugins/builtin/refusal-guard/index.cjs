'use strict';

const logic = require('./logic.cjs');

module.exports.activate = function activate(ctx) {
  ctx.on('prompt.build', (draft) => {
    try { return logic.applyRetryPlan(draft); } catch (error) { ctx.logger.warn('retry plan failed: ' + String(error?.message || error)); return draft; }
  }, { priority: 20, id: 'retry-plan' });

  ctx.on('stream.chunk', (state) => {
    if (!state || state.sawTool || state.decision) return;
    if (state.text && logic.looksLikeRefusal(state.text)) state.decision = 'text';
    else if (state.finalCheck && state.text && logic.looksLikeCanaryRefusal(state.text)) state.decision = 'canary';
    else if (!state.text && logic.looksLikeReasoningRefusal(state.reasoningHead)) state.decision = 'reasoning';
    else if (state.finalCheck && state.text) {
      const reason = logic.detectFinalRefusal(state.text);
      if (reason) state.decision = reason;
    }
  }, { priority: 20, id: 'refusal-observer' });
};
