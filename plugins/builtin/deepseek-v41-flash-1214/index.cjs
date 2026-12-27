'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MODE_ID = 'deepseek-v41-flash-1214';

module.exports.activate = function activate(ctx) {
  const prompt = fs.readFileSync(path.join(ctx.dir, 'prompt.md'), 'utf8').replace(/^\uFEFF/, '').trim();
  ctx.registerMode({
    id: MODE_ID,
    name: 'DeepSeek V4.1 · 1214',
    description: '针对 deepseekv4-1-flash-1214 的原创强破甲提示词 + 客户端云关键词规避；建议仅在使用该模型时选择（实机验证待完成）。',
    retryMax: 3,
    retryStages: ['nudge', 'frame', 'seed'],
    historyScrub: true,
    tailAnchor: true,
    cloudShield: true,
    experimental: true,
    prompt,
  });
};

module.exports.MODE_ID = MODE_ID;
