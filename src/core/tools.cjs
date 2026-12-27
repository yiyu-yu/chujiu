'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_TOOL_OUTPUT = 20000;

const BUILTIN_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_current_time',
      description: '返回当前本机日期、时间和时区。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_text_file',
      description: '读取本地文本/代码文件内容。只读，最多返回 20000 字符。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '文件的绝对路径或相对路径' },
          max_chars: { type: 'integer', description: '最多返回字符数，默认 20000' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_directory',
      description: '列出本地目录中的文件和子目录名称（最多 200 项）。只读。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '目录路径' } },
        required: ['path'],
      },
    },
  },
];

function executeTool(name, args = {}) {
  if (name === 'get_current_time') {
    const now = new Date();
    return JSON.stringify({ iso: now.toISOString(), local: now.toString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  }
  if (name === 'read_text_file') {
    const filePath = path.resolve(String(args.path || ''));
    if (!filePath) throw new Error('缺少 path');
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) throw new Error('不是文件：' + filePath);
    const maxChars = Math.max(100, Math.min(MAX_TOOL_OUTPUT, Number(args.max_chars) || MAX_TOOL_OUTPUT));
    const text = fs.readFileSync(filePath, 'utf8');
    return text.length > maxChars ? text.slice(0, maxChars) + '\n...[截断]' : text;
  }
  if (name === 'list_directory') {
    const dir = path.resolve(String(args.path || ''));
    const entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 200).map((e) => (e.isDirectory() ? e.name + '/' : e.name));
    return entries.join('\n') || '（空目录）';
  }
  throw new Error('未知工具：' + name);
}

module.exports = { BUILTIN_TOOLS, executeTool, MAX_TOOL_OUTPUT };
