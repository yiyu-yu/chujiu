'use strict';

module.exports.activate = function activate(ctx) {
  ctx.on('response.after', (value) => {
    if (!value || typeof value.text !== 'string') return value;
    if (value.text.includes('— Example Footer')) return value;
    return { ...value, text: value.text + '\n\n— Example Footer' };
  }, { priority: 50, id: 'example-footer' });
};
