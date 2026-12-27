'use strict';

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const images = content.filter((block) => block && block.type === 'image_url').length;
    const text = content.map((block) => (block && typeof block.text === 'string' ? block.text : '')).join('\n');
    if (!images) return text;
    return (text ? text + '\n' : '') + '[图片×' + images + ']';
  }
  return '';
}

function lastUserMessage(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m && m.role === 'user') return textOf(m.content).trim();
  }
  return '';
}

module.exports.activate = function activate(ctx) {
  ctx.on('prompt.build', (draft, context = {}) => {
    try {
      const memory = context?.services?.memory;
      if (!memory || !draft || typeof draft !== 'object') return draft;
      const query = lastUserMessage(draft.messages);
      const boot = memory.bootBlock(1400);
      const hits = query ? memory.search(query, { limit: 3 }) : [];
      let block = '';
      if (boot) block += '\n\n' + boot;
      if (hits.length) {
        block += '\n\n【初九相关记忆】\n' + hits.map((h) => `- [${h.id}] ${h.title}：${h.snippet || h.summary || ''}`).join('\n');
        memory.touchAccess(hits.map((h) => h.id));
      }
      if (!block) return draft;
      return { ...draft, system: String(draft.system || '') + block };
    } catch {
      return draft;
    }
  }, { priority: 5, id: 'memory-boot-recall' });

  ctx.on('conversation.saved', (payload, context = {}) => {
    try {
      const memory = context?.services?.memory;
      const conversation = payload?.conversation;
      if (!memory || !conversation || !Array.isArray(conversation.messages)) return;
      const text = lastUserMessage(conversation.messages);
      if (!text || text.length < 4) return;
      if (!/(记住|记一下|记下来|别忘|保存到记忆|存入记忆)/.test(text)) return;
      const title = text.replace(/^(请)?(记住|记一下|记下来|别忘|保存到记忆|存入记忆)[：:，,\s]*/, '').slice(0, 40) || text.slice(0, 40);
      memory.remember({
        title,
        body: text,
        summary: title,
        tags: ['auto-memory'],
        salience: 3,
        source: 'conversation:' + conversation.id,
      });
    } catch { /* memory capture must never break chat */ }
  }, { priority: 10, id: 'memory-capture' });
};
