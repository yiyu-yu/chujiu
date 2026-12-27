'use strict';

module.exports.activate = function activate(ctx) {
  ctx.registerProvider({
    id: 'echo-provider',
    name: 'Echo 示例 Provider',
    async *stream(request) {
      const last = [...(request.messages || [])].reverse().find((m) => m.role === 'user');
      yield { type: 'text', text: 'Echo: ' + String(last?.content || '') };
      yield { type: 'finish', reason: 'stop' };
    },
  });
  ctx.logger.info('echo-provider loaded');
};
