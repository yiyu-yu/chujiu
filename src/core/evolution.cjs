'use strict';

// Chujiu self-evolution core: experiences -> automatic promotion -> rules injection.
// Plain JSON + Markdown under <CHUJIU_HOME>/evolution; optional git auto-commit.

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { tokenize } = require('./memory.cjs');

function nowIso() { return new Date().toISOString(); }

function normalizeTags(value) {
  const list = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(/[,，\n]/) : []);
  return [...new Set(list.map((x) => String(x || '').trim().toLowerCase()).filter((x) => x.length > 0 && x.length <= 40))].slice(0, 16);
}

function deriveTags(text) {
  const tokens = tokenize(text);
  return tokens.filter((t) => t.length >= 2).slice(0, 10);
}

const DIRECTIVE_RE = /(记住|记下|以后[^，。；\n]{0,10}?(?:都|要|不要|别|必须|不能)|下次[^，。；\n]{0,8}?(?:要|不要|别)|每次[^，。；\n]{0,8}?(?:都|要|不要|别)|务必|必须|禁止|不准|别再|不要再|不要再用|不能用)/;
const CORRECTION_RE = /(不对|错了|不是这样|不是这个|应该先|应该是|应该用|改一下|重新来|你理解错)/;
const PREFERENCE_RE = /(我喜欢|我不喜欢|我习惯|我偏好|我喜欢用|以后用)/;

function cleanLesson(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
}

class EvolutionStore {
  constructor({ dir, git = true } = {}) {
    if (!dir) throw new Error('EvolutionStore 需要 dir');
    this.dir = path.resolve(dir);
    this.dataFile = path.join(this.dir, 'experiences.json');
    this.rulesFile = path.join(this.dir, 'rules.md');
    this.logFile = path.join(this.dir, 'events.jsonl');
    this.git = git !== false;
    fs.mkdirSync(this.dir, { recursive: true });
    if (!fs.existsSync(this.dataFile)) this._writeData([]);
    if (!fs.existsSync(this.rulesFile)) this._write(this.rulesFile, '# 初九经验规则\n\n（尚无晋升规则）\n');
  }

  _write(file, text) {
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
  }

  _autoCommit(message) {
    if (!this.git) return false;
    try {
      if (!fs.existsSync(path.join(this.dir, '.git'))) execFileSync('git', ['-C', this.dir, 'init', '-q'], { stdio: 'ignore' });
      execFileSync('git', ['-C', this.dir, 'add', '-A'], { stdio: 'ignore' });
      const status = execFileSync('git', ['-C', this.dir, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
      if (!status) return false;
      execFileSync('git', ['-C', this.dir, '-c', 'user.name=Chujiu', '-c', 'user.email=chujiu@local', 'commit', '-q', '-m', message], { stdio: 'ignore' });
      return true;
    } catch { return false; }
  }

  _readData() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dataFile, 'utf8').replace(/^\uFEFF/, ''));
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }

  _writeData(list) { this._write(this.dataFile, JSON.stringify(list, null, 2) + '\n'); }

  _log(event) {
    try { fs.appendFileSync(this.logFile, JSON.stringify({ at: nowIso(), ...event }) + '\n', 'utf8'); } catch { /* ignore */ }
  }

  _rebuildRules() {
    const promoted = this._readData().filter((e) => e.status === 'promoted').sort((a, b) => (b.uses || 0) - (a.uses || 0) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    const lines = ['# 初九经验规则（自动晋升）', '', '> 由 EvolutionStore 自动生成；达到条件即自动写入，无需人工确认。', ''];
    if (!promoted.length) lines.push('（暂无晋升规则）');
    for (const e of promoted) {
      lines.push(`## ${e.id}`);
      if (e.whenTags?.length) lines.push('- 何时想起：' + e.whenTags.join('、'));
      lines.push('- 经验：' + e.lesson);
      lines.push(`- 命中/使用：${e.uses || 0} · 置信度：${e.confidence ?? 0.5} · 来源：${e.sourceConversationId || 'manual'}`);
      lines.push('');
    }
    this._write(this.rulesFile, lines.join('\n') + '\n');
  }

  list({ status } = {}) {
    const all = this._readData();
    return (status ? all.filter((e) => e.status === status) : all).slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  get(id) { return this._readData().find((e) => e.id === id) || null; }

  addExperience(input = {}) {
    const lesson = cleanLesson(input.lesson || input.text);
    if (!lesson) throw new Error('经验内容不能为空');
    const now = nowIso();
    const all = this._readData();
    const norm = lesson.toLowerCase().replace(/[。\s]/g, '');
    const existing = all.find((e) => String(e.lesson || '').toLowerCase().replace(/[。\s]/g, '') === norm && e.status !== 'rejected');
    if (existing) {
      existing.confidence = Math.min(1, Number(existing.confidence || 0.5) + 0.1);
      existing.evidence = String(input.evidence || existing.evidence || '').slice(0, 300);
      existing.sourceConversationId = input.sourceConversationId || existing.sourceConversationId || '';
      existing.updatedAt = now;
      if ((input.autoPromote === true || existing.confidence >= 0.85) && existing.status !== 'promoted') existing.status = 'promoted';
      this._writeData(all);
      this._rebuildRules();
      this._log({ type: 'experience_update', id: existing.id, status: existing.status, confidence: existing.confidence });
      this._autoCommit(`evolution: update ${existing.id}`);
      return { created: false, experience: { ...existing }, promoted: existing.status === 'promoted' };
    }
    const id = `exp-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
    const confidence = Number.isFinite(Number(input.confidence)) ? Math.min(1, Math.max(0, Number(input.confidence))) : 0.6;
    const promoteNow = input.autoPromote === true || confidence >= 0.85;
    const entry = {
      id,
      lesson,
      whenTags: normalizeTags(input.whenTags?.length ? input.whenTags : deriveTags(lesson)),
      evidence: String(input.evidence || lesson).slice(0, 300),
      sourceConversationId: String(input.sourceConversationId || ''),
      confidence,
      kind: String(input.kind || 'lesson').slice(0, 30),
      status: promoteNow ? 'promoted' : 'candidate',
      uses: 0,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: '',
    };
    all.push(entry);
    this._writeData(all);
    this._rebuildRules();
    this._log({ type: 'experience_add', id: entry.id, status: entry.status });
    this._autoCommit(`evolution: add ${id}`);
    return { created: true, experience: { ...entry }, promoted: entry.status === 'promoted' };
  }

  promote(id) {
    const all = this._readData();
    const e = all.find((x) => x.id === id);
    if (!e) return null;
    e.status = 'promoted';
    e.updatedAt = nowIso();
    this._writeData(all);
    this._rebuildRules();
    this._log({ type: 'experience_promote', id });
    this._autoCommit(`evolution: promote ${id}`);
    return { ...e };
  }

  reject(id) {
    const all = this._readData();
    const e = all.find((x) => x.id === id);
    if (!e) return null;
    e.status = 'rejected';
    e.updatedAt = nowIso();
    this._writeData(all);
    this._rebuildRules();
    this._log({ type: 'experience_reject', id });
    this._autoCommit(`evolution: reject ${id}`);
    return { ...e };
  }

  recordUse(ids = []) {
    const list = Array.isArray(ids) ? ids : [ids];
    const all = this._readData();
    const now = nowIso();
    let changed = false;
    const promotedNow = [];
    for (const e of all) {
      if (!list.includes(e.id)) continue;
      e.uses = Number(e.uses || 0) + 1;
      e.lastUsedAt = now;
      e.updatedAt = now;
      changed = true;
      if (e.status === 'candidate' && e.uses >= 3) { e.status = 'promoted'; promotedNow.push(e.id); }
    }
    if (changed) {
      this._writeData(all);
      if (promotedNow.length) this._rebuildRules();
      this._log({ type: 'experience_use', ids: list, promoted: promotedNow });
      this._autoCommit(`evolution: use ${list.join(',')}${promotedNow.length ? '; promote ' + promotedNow.join(',') : ''}`);
    }
    return { changed, promoted: promotedNow };
  }

  search(query = '', { limit = 3, statuses = ['promoted'] } = {}) {
    const tokens = tokenize(query);
    if (!tokens.length) return [];
    const allowed = new Set(statuses);
    const scored = [];
    for (const e of this._readData()) {
      if (!allowed.has(e.status)) continue;
      const hayTitle = String(e.whenTags?.join(' ') || '').toLowerCase();
      const hayLesson = String(e.lesson || '').toLowerCase();
      let score = 0;
      for (const t of tokens) {
        if (hayTitle.includes(t)) score += 3;
        if (hayLesson.includes(t)) score += 1;
      }
      if (score > 0) scored.push({ ...e, score });
    }
    scored.sort((a, b) => b.score - a.score || (b.uses || 0) - (a.uses || 0) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return scored.slice(0, Math.max(1, limit));
  }

  buildPromptBlock(query = '', { maxChars = 1200, limit = 3 } = {}) {
    const hits = this.search(query, { limit, statuses: ['promoted'] });
    if (!hits.length) return { text: '', ids: [] };
    const ids = hits.map((h) => h.id);
    this.recordUse(ids);
    const lines = ['【初九经验规则】（自动学习，命中时参考）'];
    for (const h of hits) {
      const why = h.whenTags?.length ? `（何时想起：${h.whenTags.join('、')}）` : '';
      lines.push(`- ${h.lesson}${why}`);
    }
    return { text: lines.join('\n').slice(0, Math.max(200, Number(maxChars) || 1200)), ids };
  }

  captureFromUserMessage({ text = '', conversationId = '' } = {}) {
    const source = String(text || '').trim();
    if (!source) return null;
    const directive = DIRECTIVE_RE.test(source);
    const correction = CORRECTION_RE.test(source);
    const preference = PREFERENCE_RE.test(source);
    if (!directive && !correction && !preference) return null;
    const confidence = directive || preference ? 0.9 : 0.8;
    const kind = directive ? 'directive' : (preference ? 'preference' : 'correction');
    return this.addExperience({
      lesson: source,
      whenTags: deriveTags(source),
      evidence: '用户原话：' + source.slice(0, 180),
      sourceConversationId: conversationId,
      confidence,
      kind,
    });
  }

  stats() {
    const all = this._readData();
    return {
      total: all.length,
      promoted: all.filter((e) => e.status === 'promoted').length,
      candidate: all.filter((e) => e.status === 'candidate').length,
      rejected: all.filter((e) => e.status === 'rejected').length,
      uses: all.reduce((sum, e) => sum + Number(e.uses || 0), 0),
    };
  }
}

module.exports = { EvolutionStore };
