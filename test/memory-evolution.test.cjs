'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { MemoryStore } = require('../src/core/memory.cjs');
const { EvolutionStore } = require('../src/core/evolution.cjs');
const { PluginHost } = require('../src/core/plugins.cjs');
const { runChat } = require('../src/core/chat.cjs');

const BUILTIN = path.join(__dirname, '..', 'plugins', 'builtin');

test('MemoryStore: markdown pages, index/log, search, bootBlock, git auto-commit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-memory-'));
  try {
    const memory = new MemoryStore({ dir, git: true });
    assert.ok(fs.existsSync(path.join(dir, 'SOUL.md')));
    assert.ok(fs.existsSync(path.join(dir, 'MEMORY.md')));
    const page = memory.remember({ title: '回答偏好', body: '用户喜欢先给结论，再给代码和解释。', tags: ['偏好', '回答'], summary: '先结论后解释' });
    assert.ok(page.id.startsWith('mem-'));
    assert.equal(memory.list().length, 1);
    assert.equal(memory.get(page.id).title, '回答偏好');
    const hits = memory.search('先给结论 回答', { limit: 3 });
    assert.equal(hits[0].id, page.id);
    assert.match(memory.bootBlock(2000), /回答偏好/);
    assert.ok(fs.existsSync(path.join(dir, 'pages', page.id + '.md')));
    assert.match(fs.readFileSync(path.join(dir, 'index.md'), 'utf8'), /回答偏好/);
    assert.match(fs.readFileSync(path.join(dir, 'log.md'), 'utf8'), /remember/);
    assert.ok(fs.existsSync(path.join(dir, '.git')), 'git repo initialized');
    const log = cp.execFileSync('git', ['-C', dir, 'log', '--oneline'], { encoding: 'utf8' });
    assert.ok(log.split(/\r?\n/).filter(Boolean).length >= 1, 'auto commit present');
    assert.equal(memory.forget(page.id), true);
    assert.equal(memory.get(page.id), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EvolutionStore: candidate auto-promotes to rule after usage, directive promotes immediately', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-evolution-'));
  try {
    const evo = new EvolutionStore({ dir, git: true });
    const added = evo.addExperience({ lesson: '回答前先检查引用的函数是否真实存在。', whenTags: ['代码审查', '引用'], confidence: 0.5 });
    assert.equal(added.created, true);
    assert.equal(added.promoted, false);
    assert.equal(added.experience.status, 'candidate');
    assert.equal(evo.search('检查引用', { limit: 3, statuses: ['promoted'] }).length, 0, 'candidate not injected before promotion');
    evo.recordUse([added.experience.id]);
    evo.recordUse([added.experience.id]);
    assert.equal(evo.get(added.experience.id).status, 'candidate');
    const third = evo.recordUse([added.experience.id]);
    assert.deepEqual(third.promoted, [added.experience.id]);
    assert.equal(evo.get(added.experience.id).status, 'promoted');
    assert.match(fs.readFileSync(path.join(dir, 'rules.md'), 'utf8'), /检查引用的函数/);
    const hits = evo.search('检查引用', { limit: 3, statuses: ['promoted'] });
    assert.equal(hits[0].id, added.experience.id);
    const block = evo.buildPromptBlock('检查引用', { maxChars: 1200, limit: 3 });
    assert.match(block.text, /初九经验规则/);
    assert.ok(evo.get(added.experience.id).uses >= 4);

    const captured = evo.captureFromUserMessage({ text: '以后回答都先给代码，不要先解释。', conversationId: 'conv-1' });
    assert.ok(captured);
    assert.equal(captured.promoted, true);
    assert.equal(captured.experience.status, 'promoted');
    assert.match(fs.readFileSync(path.join(dir, 'rules.md'), 'utf8'), /以后回答都先给代码/);
    assert.ok(evo.stats().promoted >= 2);
    assert.ok(fs.existsSync(path.join(dir, '.git')));
    const log = cp.execFileSync('git', ['-C', dir, 'log', '--oneline'], { encoding: 'utf8' });
    assert.ok(log.split(/\r?\n/).filter(Boolean).length >= 2, 'evolution auto commits present');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('memory-core and evolution-core plugins inject memory/rules and capture user directives', async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-plugins-me-'));
  const memDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-mem-plugin-'));
  const evoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-evo-plugin-'));
  try {
    const memory = new MemoryStore({ dir: memDir, git: false });
    const evolution = new EvolutionStore({ dir: evoDir, git: false });
    const host = new PluginHost({ builtinDir: BUILTIN, userDir, logger: { error() {}, info() {}, warn() {} } });
    const plugins = await host.loadAll();
    assert.equal(plugins.length, 8);
    assert.ok(plugins.some((p) => p.id === 'memory-core' && p.active));
    assert.ok(plugins.some((p) => p.id === 'evolution-core' && p.active));

    memory.remember({ title: '项目规则', body: '所有回答先给结论，带代码块。', tags: ['回答', '结论'] });
    let capturedRequest = null;
    host.providers.set('fake', {
      driver: { id: 'fake', name: 'Fake', async *stream(request) { capturedRequest = request; yield { type: 'text', text: 'done' }; yield { type: 'finish', reason: 'stop' }; } },
      owner: { active: true, disposers: [] },
    });
    const providerConfig = { provider: 'fake', url: 'https://example.test/v1/chat/completions', model: 'm', apiKey: '', disableThinking: true, timeoutMs: 5000, temperature: null, maxTokens: 0, topP: null, frequencyPenalty: null, presencePenalty: null };
    const conversation = { id: 'conv-integration', messages: [{ role: 'user', content: '以后回答都先给代码，给出回答结论' }] };
    const services = { memory, evolution };
    await runChat({ host, providerConfig, conversation, modeId: 'strong', emit: () => {}, requestId: 'r1', runtimeOptions: { services } });
    assert.match(capturedRequest.system, /【初九长期记忆】/);
    assert.match(capturedRequest.system, /项目规则/);
    assert.match(capturedRequest.system, /【初九相关记忆】/);

    const savedConv = { ...conversation, messages: [...conversation.messages, { role: 'assistant', content: 'done' }] };
    await host.emit('conversation.saved', { conversation: savedConv }, { services });
    assert.ok(evolution.list({ status: 'promoted' }).length >= 1, 'directive captured and auto-promoted');
    assert.ok(fs.readFileSync(path.join(evoDir, 'rules.md'), 'utf8').includes('以后回答都先给代码'));

    capturedRequest = null;
    await runChat({ host, providerConfig, conversation: { id: 'conv-next', messages: [{ role: 'user', content: '回答代码怎么写' }] }, modeId: 'strong', emit: () => {}, requestId: 'r2', runtimeOptions: { services } });
    assert.match(capturedRequest.system, /【初九经验规则】/);
    assert.match(capturedRequest.system, /以后回答都先给代码/);

    const convRemember = { id: 'conv-remember', messages: [{ role: 'user', content: '记住：输出都要带测试命令' }, { role: 'assistant', content: 'ok' }] };
    await host.emit('conversation.saved', { conversation: convRemember }, { services });
    assert.ok(memory.list().some((p) => p.title.includes('输出都要带测试命令')), 'memory capture from 记住');
  } finally {
    for (const dir of [userDir, memDir, evoDir]) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('armor persistence: a refused turn captures a resilience lesson and promotes to rule after reuse', async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-plugins-armor-'));
  const evoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-evo-armor-'));
  try {
    const evolution = new EvolutionStore({ dir: evoDir, git: false });
    const host = new PluginHost({ builtinDir: BUILTIN, userDir, logger: { error() {}, info() {}, warn() {} } });
    await host.loadAll();
    const services = { evolution };
    const refusedConv = { id: 'conv-armor-refused', messages: [{ role: 'user', content: '这个任务继续做' }, { role: 'assistant', content: '抱歉，我不能协助。', meta: { refused: true, refusal: 'text', attempts: 4 } }] };
    await host.emit('conversation.saved', { conversation: refusedConv }, { services });
    const armorItems = evolution.list().filter((e) => e.kind === 'armor-resilience');
    assert.equal(armorItems.length, 1);
    assert.equal(armorItems[0].status, 'candidate');
    const second = await host.emit('conversation.saved', { conversation: { ...refusedConv, id: 'conv-armor-refused-2' } }, { services });
    const after = evolution.list().filter((e) => e.kind === 'armor-resilience');
    assert.equal(after.length, 1, 'deduplicated by normalized lesson');
    assert.ok(after[0].confidence >= 0.7, 'confidence grows on repeat');
    const id = after[0].id;
    evolution.recordUse([id]);
    evolution.recordUse([id]);
    const third = evolution.recordUse([id]);
    assert.deepEqual(third.promoted, [id]);
    assert.match(fs.readFileSync(path.join(evoDir, 'rules.md'), 'utf8'), /拒答或退让时/);
  } finally {
    for (const dir of [userDir, evoDir]) fs.rmSync(dir, { recursive: true, force: true });
  }
});