'use strict';

const { streamOpenAI } = require('../../../src/core/openai-sse.cjs');

module.exports.activate = function activate(ctx) {
  ctx.registerProvider({
    id: 'openai-compatible',
    name: 'OpenAI 兼容 Chat Completions',
    async *stream(request, context = {}) {
      const opts = {
        url: request.url,
        apiKey: request.apiKey,
        model: request.model,
        system: request.system,
        messages: request.messages,
        params: request.params || {},
        signal: request.signal || context.signal,
        fetchImpl: request.fetchImpl || context.fetchImpl,
      };
      yield* streamOpenAI(opts);
    },
  });
};
