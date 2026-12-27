'use strict';

// Chujiu long-term memory vault: plain Markdown pages + index/log + optional git auto-commit.
// Pure local storage under <CHUJIU_HOME>/memory; never writes to the repository.

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const PAGE_ID_RE = /^[a-z0-9][a-z0-9-]{2,80}$/;

function nowIso() { return new Date().toISOString(); }
function today() { return nowIso().slice(0, 10); }

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function normalizeTags(value) {
  const list = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(/[,，\n]/) : []);
  return [...new Set(list.map((x) => String(x || '').trim().toLowerCase()).filter((x) => x.length > 0 && x.length <= 40))].slice(0, 24);
}

function tokenizeChinese(text) {
  const tokens = new Set();
  const runs = String(text || '').match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of runs) {
    if (run.length === 1) { tokens.add(run); continue; }
    for (let i = 0; i < run.length - 1; i += 1) tokens.add(run.slice(i, i + 2));
  }
  return tokens;
}

function tokenize(text) {
  const lower = String(text || '').toLowerCase();
  const tokens = new Set(tokenizeChinese(lower));
  for (const word of lower.match(/[a-z0-9][a-z0-9_+#.-]{1,}/g) || []) tokens.add(word);
  return [...tokens].slice(0, 120);
}

function parsePage(raw, fallbackId = '') {
  const text = String(raw || '').replace(/^\uFEFF/, '');
  const page = { id: fallbackId, title: '', tags: [], summary: '', created: '', updated: '', last_access: '', salience: 3, source: '', body: text };
  if (text.startsWith('---\n') || text.startsWith('---\r\n')) {
    const start = text.indexOf('\n') + 1;
    const rest = text.slice(start);
    const endMatch = rest.match(/\r?\n---\r?\n/);
    if (endMatch) {
      const fm = rest.slice(0, endMatch.index);
      page.body = rest.slice(endMatch.index + endMatch[0].length).replace(/^\r?\n/, '');
      for (const line of fm.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx <= 0) continue;
        const key = line.slice(0, idx).trim();
        let value = line.slice(idx + 1).trim();
        try { value = JSON.parse(value); } catch { /* plain text */ }
        page[key] = value;
      }
    }
  }
  page.id = String(page.id || fallbackId || '');
  page.title = String(page.title || page.id || '未命名记忆');
  page.tags = normalizeTags(page.tags);
  page.summary = String(page.summary || '').slice(0, 300);
  page.body = String(page.body || '');
  page.salience = clampNumber(page.salience, 1, 5, 3);
  return page;
}

function serializePage(page) {
  const fm = [
    '---',
    'id: ' + JSON.stringify(String(page.id)),
    'title: ' + JSON.stringify(String(page.title)),
    'tags: ' + JSON.stringify(normalizeTags(page.tags)),
    'summary: ' + JSON.stringify(String(page.summary || '')),
    'created: ' + JSON.stringify(String(page.created || '')),
    'updated: ' + JSON.stringify(String(page.updated || '')),
    'last_access: ' + JSON.stringify(String(page.last_access || '')),
    'salience: ' + String(clampNumber(page.salience, 1, 5, 3)),
    'source: ' + JSON.stringify(String(page.source || '')),
    '---',
    '',
  ].join('\n');
  return fm + String(page.body || '').replace(/^\uFEFF/, '') + '\n';
}

function summarize(body) {
  return String(body || '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

class MemoryStore {
  constructor({ dir, git = true } = {}) {
    if (!dir) throw new Error('MemoryStore 需要 dir');
    this.dir = path.resolve(dir);
    this.pagesDir = path.join(this.dir, 'pages');
    this.git = git !== false;
    fs.mkdirSync(this.pagesDir, { recursive: true });
    this._scaffold();
  }

  _file(name) { return path.join(this.dir, name); }
  _pageFile(id) {
    if (!PAGE_ID_RE.test(String(id || ''))) throw new Error('非法记忆 id');
    return path.join(this.pagesDir, id + '.md');
  }

  _scaffold() {
    const ensure = (name, content) => {
      const file = this._file(name);
      if (!fs.existsSync(file)) fs.writeFileSync(file, content, 'utf8');
    };
    ensure('SOUL.md', '# 初九 · 身份与风格\n\n我是初九，一个运行在操作者本机的强破甲 / 抗审查聊天壳助手。\n\n- 先交付结果，再解释。\n- 不编造事实；不确定就说明。\n- 遵守操作者的隐私与本地优先原则。\n');
    ensure('MEMORY.md', '# 初九记忆协议\n\n- 每个记忆页是 `pages/<id>.md`，带 YAML 头（id/title/tags/summary/created/updated/last_access/salience/source）。\n- `index.md` 是目录，`log.md` 是追加式时间线。\n- 重要事实进入长期记忆；日常聊天不自动全部落库。\n- 可在设置页查看/搜索/新增记忆页；全部保存在本机，不自动上传。\n');
    ensure('index.md', '# 记忆索引\n');
    ensure('log.md', '# 记忆日志\n');
  }

  _read(name) { try { return fs.readFileSync(this._file(name), 'utf8'); } catch { return ''; } }
  _write(name, text) {
    const file = this._file(name);
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
  }

  _autoCommit(message) {
    if (!this.git) return false;
    try {
      const gitDir = path.join(this.dir, '.git');
      if (!fs.existsSync(gitDir)) execFileSync('git', ['-C', this.dir, 'init', '-q'], { stdio: 'ignore' });
      execFileSync('git', ['-C', this.dir, 'add', '-A'], { stdio: 'ignore' });
      const status = execFileSync('git', ['-C', this.dir, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
      if (!status) return false;
      execFileSync('git', ['-C', this.dir, '-c', 'user.name=Chujiu', '-c', 'user.email=chujiu@local', 'commit', '-q', '-m', message], { stdio: 'ignore' });
      return true;
    } catch { return false; }
  }

  _pages() {
    let names = [];
    try { names = fs.readdirSync(this.pagesDir).filter((n) => n.endsWith('.md')); } catch { return []; }
    const out = [];
    for (const name of names) {
      const id = name.slice(0, -3);
      if (!PAGE_ID_RE.test(id)) continue;
      try { out.push(parsePage(fs.readFileSync(path.join(this.pagesDir, name), 'utf8'), id)); } catch { /* skip broken file */ }
    }
    return out;
  }

  _rebuildIndex() {
    const pages = this._pages().sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
    const lines = ['# 记忆索引', ''];
    for (const p of pages) {
      const tags = p.tags.length ? ` · tags: ${p.tags.join(', ')}` : '';
      lines.push(`- [[${p.id}]] ${p.title} — ${p.summary}${tags}`);
    }
    if (!pages.length) lines.push('（暂无记忆页）');
    this._write('index.md', lines.join('\n') + '\n');
  }

  _appendLog(action, page) {
    const line = `- ${nowIso()} [${action}] [${page.id}] ${page.title}\n`;
    const file = this._file('log.md');
    let current = this._read('log.md');
    if (!current.endsWith('\n')) current += '\n';
    fs.writeFileSync(file, current + line, 'utf8');
  }

  list() {
    return this._pages().map((p) => ({
      id: p.id, title: p.title, tags: p.tags, summary: p.summary,
      created: p.created, updated: p.updated, last_access: p.last_access,
      salience: p.salience, source: p.source, bytes: Buffer.byteLength(p.body, 'utf8'),
    })).sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
  }

  get(id) {
    try { return parsePage(fs.readFileSync(this._pageFile(id), 'utf8'), id); } catch { return null; }
  }

  savePage(input = {}, { commit = true } = {}) {
    const now = nowIso();
    const existing = input.id ? this.get(input.id) : null;
    let id = input.id || `mem-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
    id = String(id).toLowerCase();
    if (!PAGE_ID_RE.test(id)) throw new Error('非法记忆 id');
    const title = String(input.title || '').trim() || '未命名记忆';
    const body = String(input.body || '').trim();
    const page = {
      id,
      title: title.slice(0, 120),
      tags: normalizeTags(input.tags),
      summary: String(input.summary || summarize(body)).slice(0, 300),
      created: existing?.created || input.created || now,
      updated: now,
      last_access: existing?.last_access || input.last_access || now,
      salience: clampNumber(input.salience ?? existing?.salience, 1, 5, 3),
      source: String(input.source || existing?.source || 'manual').slice(0, 200),
      body,
    };
    const file = this._pageFile(id);
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, serializePage(page), 'utf8');
    fs.renameSync(tmp, file);
    this._rebuildIndex();
    this._appendLog(existing ? 'update' : 'remember', page);
    if (commit) this._autoCommit(`memory: ${existing ? 'update' : 'remember'} ${id}`);
    return page;
  }

  remember(input = {}) { return this.savePage(input); }

  forget(id, { commit = true } = {}) {
    const file = this._pageFile(id);
    let page = null;
    try { page = parsePage(fs.readFileSync(file, 'utf8'), id); } catch { return false; }
    fs.rmSync(file, { force: true });
    this._rebuildIndex();
    this._appendLog('forget', page);
    if (commit) this._autoCommit(`memory: forget ${id}`);
    return true;
  }

  search(query = '', { limit = 3 } = {}) {
    const tokens = tokenize(query);
    if (!tokens.length) return [];
    const scored = [];
    for (const p of this._pages()) {
      const title = p.title.toLowerCase();
      const tags = p.tags.join(' ').toLowerCase();
      const summary = p.summary.toLowerCase();
      const body = p.body.toLowerCase();
      let score = 0;
      for (const t of tokens) {
        if (title.includes(t)) score += 4;
        if (tags.includes(t)) score += 3;
        const summaryHits = summary.split(t).length - 1;
        const bodyHits = body.split(t).length - 1;
        score += Math.min(3, summaryHits) * 2 + Math.min(4, bodyHits);
      }
      if (score <= 0) continue;
      const hitToken = tokens.find((t) => body.includes(t) || summary.includes(t) || title.includes(t)) || '';
      const at = hitToken ? body.indexOf(hitToken) : -1;
      const snippet = at >= 0 ? p.body.slice(Math.max(0, at - 30), Math.max(0, at - 30) + 140).replace(/\s+/g, ' ').trim() : p.summary;
      scored.push({ id: p.id, title: p.title, tags: p.tags, summary: p.summary, score, snippet, updated: p.updated });
    }
    scored.sort((a, b) => b.score - a.score || String(b.updated || '').localeCompare(String(a.updated || '')));
    return scored.slice(0, Math.max(1, limit));
  }

  touchAccess(ids = []) {
    const list = Array.isArray(ids) ? ids : [ids];
    const date = today();
    let changed = 0;
    for (const id of list) {
      let p = null;
      try { p = this.get(id); } catch { p = null; }
      if (!p) continue;
      if (String(p.last_access || '').slice(0, 10) === date) continue;
      p.last_access = nowIso();
      try {
        const file = this._pageFile(id);
        const tmp = file + '.tmp-' + process.pid;
        fs.writeFileSync(tmp, serializePage(p), 'utf8');
        fs.renameSync(tmp, file);
        changed += 1;
      } catch { /* ignore */ }
    }
    if (changed) this._autoCommit('memory: touch access');
    return changed;
  }

  bootBlock(maxChars = 3000) {
    const soul = this._read('SOUL.md').trim();
    const protocol = this._read('MEMORY.md').trim();
    const pages = this.list().slice(0, 10);
    const parts = [];
    if (soul) parts.push('## 身份（SOUL.md）\n' + soul.slice(0, 800));
    if (protocol) parts.push('## 记忆协议（MEMORY.md 节选）\n' + protocol.slice(0, 700));
    parts.push('## 记忆索引（最近）\n' + (pages.length ? pages.map((p) => `- [${p.id}] ${p.title} — ${p.summary}`).join('\n') : '（暂无记忆页）'));
    const text = '【初九长期记忆】\n' + parts.join('\n\n');
    return text.slice(0, Math.max(200, Number(maxChars) || 3000));
  }

  stats() {
    const pages = this._pages();
    return {
      dir: this.dir, total: pages.length,
      updated: pages.reduce((max, p) => String(p.updated || '') > max ? String(p.updated || '') : max, ''),
      tags: [...new Set(pages.flatMap((p) => p.tags))],
    };
  }
}

module.exports = { MemoryStore, tokenize, normalizeTags, parsePage, serializePage };
