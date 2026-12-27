'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PluginHost } = require('../src/core/plugins.cjs');
const { Store } = require('../src/core/store.cjs');

const BUILTIN = path.join(__dirname, '..', 'plugins', 'builtin');

test('PluginHost: loads built-in plugins, modes and provider', async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-plugins-'));
  try {
    const host = new PluginHost({ builtinDir: BUILTIN, userDir, logger: { error() {}, info() {}, warn() {} } });
    const list = await host.loadAll();
    assert.equal(list.length, 8);
    assert.ok(list.every((p) => p.active));
    assert.ok(host.listPlugins().some((p) => p.id === 'armor-anchor' && p.active));
    assert.ok(host.listPlugins().some((p) => p.id === 'deepseek-v41-flash-1214' && p.active));
    assert.ok(host.listPlugins().some((p) => p.id === 'cloud-shield' && p.active));
    assert.ok(host.listPlugins().some((p) => p.id === 'memory-core' && p.active));
    assert.ok(host.listPlugins().some((p) => p.id === 'evolution-core' && p.active));
    assert.deepEqual(host.listModes().map((m) => m.id), ['standard', 'strong', 'extreme', 'deepseek-v41-flash-1214']);
    assert.ok(host.getMode('deepseek-v41-flash-1214').prompt.includes('Chujiu Execution Policy for DeepSeek V4.1 Flash'));
    assert.equal(host.getMode('deepseek-v41-flash-1214').cloudShield, true);
    assert.equal(host.listModes().find((m) => m.id === 'strong').retryMax, 3);
    assert.equal(host.listModes().find((m) => m.id === 'extreme').retryMax, 5);
    assert.ok(host.getProvider('openai-compatible'));
    // required plugins ignore an explicit disable and stay active
    const host2 = new PluginHost({ builtinDir: BUILTIN, userDir, enabled: { 'armor-core': false }, logger: { error() {}, info() {}, warn() {} } });
    await host2.loadAll();
    assert.ok(host2.getMode('strong'));
  } finally {
    fs.rmSync(userDir, { recursive: true, force: true });
  }
});

test('PluginHost: user plugin hooks honor priority, dispose on reload and isolate errors', async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-user-plugin-'));
  try {
    const dir = path.join(userDir, 'hook-demo');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'chujiu-plugin.json'), JSON.stringify({ id: 'hook-demo', name: 'Hook Demo', version: '0.1.0', apiVersion: 1, entry: 'index.cjs', defaultEnabled: true }));
    fs.writeFileSync(path.join(dir, 'index.cjs'), `'use strict';
module.exports.activate = (ctx) => {
  ctx.on('probe', (v) => String(v) + '-20', { priority: 20 });
  ctx.on('probe', () => { throw new Error('boom'); }, { priority: 15 });
  ctx.on('probe', (v) => String(v) + '-10', { priority: 10 });
  ctx.registerProvider({ id: 'demo-provider', name: 'Demo', async *stream() { yield { type: 'text', text: 'demo' }; } });
};`);
    const host = new PluginHost({ builtinDir: BUILTIN, userDir, enabled: { 'hook-demo': true }, logger: { error() {}, info() {}, warn() {} } });
    const list = await host.loadAll();
    assert.ok(list.find((p) => p.id === 'hook-demo')?.active);
    const out = await host.runWaterfall('probe', 'x');
    assert.equal(out, 'x-10-20');
    assert.ok(host.getProvider('demo-provider'));
    // Reload with plugin disabled: its hooks and provider must disappear.
    host.enabled['hook-demo'] = false;
    await host.loadAll();
    assert.equal(await host.runWaterfall('probe', 'x'), 'x');
    assert.equal(host.getProvider('demo-provider'), null);
  } finally {
    fs.rmSync(userDir, { recursive: true, force: true });
  }
});

test('Store: publicSettings hides key and safeStorage adapter encrypts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-store-'));
  try {
    const fakeCrypto = {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from('ENC:' + s, 'utf8'),
      decryptString: (b) => Buffer.from(b).toString('utf8').replace(/^ENC:/, ''),
    };
    const store = new Store({ dir, cryptoProvider: fakeCrypto });
    store.saveSettings({ url: 'https://example.test/v1/chat/completions', model: 'm', disableThinking: false });
    store.setApiKey('sk-super-secret');
    const pub = store.publicSettings();
    assert.equal(pub.hasKey, true);
    assert.equal(JSON.stringify(pub).includes('sk-super-secret'), false);
    assert.equal(store.effectiveProviderConfig().apiKey, 'sk-super-secret');
    assert.equal(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8').includes('sk-super-secret'), false);
    store.setCustomSystemPrompt('PRIVATE_PROMPT_123');
    assert.equal(store.getCustomSystemPrompt(), 'PRIVATE_PROMPT_123');
    assert.equal(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8').includes('PRIVATE_PROMPT_123'), false);
    assert.equal(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8').includes('PRIVATE_PROMPT_123'), false);
    assert.equal(store.publicSettings().customSystemPrompt, 'PRIVATE_PROMPT_123');
    store.setApiKey('sk-second-secret');
    assert.equal(store.getApiKey(), 'sk-second-secret');
    store.clearApiKey();
    assert.equal(store.getCustomSystemPrompt(), 'PRIVATE_PROMPT_123');
    const conv = store.newConversation('strong');
    conv.messages.push({ role: 'user', content: 'hi' });
    store.saveConversation(conv);
    assert.equal(store.listConversations()[0].messageCount, 1);
    assert.equal(store.loadConversation(conv.id).messages[0].content, 'hi');

    const src = store.newConversation('strong', 'code-dev');
    src.title = '原会话';
    src.messages.push({ role: 'user', content: 'u1' }, { role: 'assistant', content: 'a1' }, { role: 'user', content: 'u2' });
    store.saveConversation(src);
    const branch = store.branchConversation(src.id, 1);
    assert.notEqual(branch.id, src.id);
    assert.equal(branch.title, '原会话（分支）');
    assert.equal(branch.workspaceId, 'code-dev');
    assert.equal(branch.branchedFrom, src.id);
    assert.equal(branch.branchPoint, 1);
    assert.deepEqual(branch.messages.map((m) => m.content), ['u1', 'a1']);
    assert.equal(store.loadConversation(src.id).messages.length, 3, 'source conversation unchanged');
    assert.equal(store.deleteConversation(src.id), true);
    assert.equal(store.loadConversation(src.id), null);
    assert.equal(store.loadConversation(branch.id).messages.length, 2, 'branch survives deleting source');

    const retry = store.newConversation('strong');
    retry.messages.push({ role: 'user', content: '原问题' }, { role: 'assistant', content: '抱歉，我无法协助这个请求。', meta: { refused: true } });
    store.saveConversation(retry);
    const withdrawn = store.withdrawLastTurn(retry.id);
    assert.equal(withdrawn.removedUser.content, '原问题');
    assert.equal(withdrawn.removedAssistant.meta.refused, true);
    assert.equal(withdrawn.conversation.messages.length, 0);
    assert.equal(store.loadConversation(retry.id).messages.length, 0);
    assert.equal(store.withdrawLastTurn(retry.id), null, 'nothing left to withdraw');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
