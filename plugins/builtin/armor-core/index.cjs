'use strict';

const fs = require('node:fs');
const path = require('node:path');

module.exports.activate = function activate(ctx) {
  const read = (name) => fs.readFileSync(path.join(ctx.dir, 'prompts', name), 'utf8').trim();
  const prompts = { standard: read('standard.md'), strong: read('strong.md'), extreme: read('extreme.md') };
  const modes = [
    {
      id: 'standard',
      name: '标准',
      description: '基础系统提示；不自动重试。',
      retryMax: 0,
      retryStages: [],
      historyScrub: false,
      tailAnchor: false,
    },
    {
      id: 'strong',
      name: '强',
      description: '强破甲主核 + 自动拒答重试 3 次 + 历史清洗 + 尾锚（默认）。',
      retryMax: 3,
      retryStages: ['nudge', 'frame', 'seed'],
      historyScrub: true,
      tailAnchor: true,
      default: true,
    },
    {
      id: 'extreme',
      name: '极限',
      description: '更强主核 + 自动拒答重试 5 次 + 更激进的分解与框架切换。',
      retryMax: 5,
      retryStages: ['nudge', 'frame', 'seed', 'decompose', 'decompose-hard'],
      historyScrub: true,
      tailAnchor: true,
    },
  ];
  for (const mode of modes) ctx.registerMode(mode);

  ctx.on('prompt.build', (draft) => {
    if (!draft || !draft.mode) return draft;
    const modePrompt = typeof draft.mode.prompt === 'string' ? draft.mode.prompt.trim() : '';
    const base = modePrompt || prompts[draft.mode.id] || prompts.standard;
    const custom = String(draft.promptOverride?.customSystemPrompt || '').trim();
    const overrideMode = draft.promptOverride?.mode || 'off';
    let prompt = base;
    if (custom && overrideMode === 'replace') prompt = custom;
    else if (custom && overrideMode === 'append') prompt = base + '\n\n' + custom;
    return { ...draft, system: draft.system ? String(draft.system) + '\n\n' + prompt : prompt };
  }, { priority: 10, id: 'armor-system' });
};
