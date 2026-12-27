'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const DEFAULT_SETTINGS = Object.freeze({
  provider: 'openai-compatible',
  url: '',
  model: '',
  disableThinking: true,
  timeoutMs: 120000,
  temperature: null,
  maxTokens: 0,
  topP: null,
  frequencyPenalty: null,
  presencePenalty: null,
  customSystemPrompt: '',
  promptOverrideMode: 'off',
  modeId: 'strong',
  visionCapable: true,
  toolsEnabled: true,
  plugins: { enabled: {} },
});

const CONV_ID_RE = /^[a-zA-Z0-9-]{8,80}$/;

function clone(value) { return JSON.parse(JSON.stringify(value)); }

function normalizeUrl(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return text;
  } catch { return ''; }
}

function normalizeSettings(input) {
  const base = clone(DEFAULT_SETTINGS);
  const source = input && typeof input === 'object' ? input : {};
  base.provider = typeof source.provider === 'string' && source.provider.trim() ? source.provider.trim() : base.provider;
  base.url = normalizeUrl(source.url);
  base.model = typeof source.model === 'string' ? source.model.trim() : '';
  base.disableThinking = source.disableThinking !== false;
  const timeout = Number(source.timeoutMs);
  base.timeoutMs = Number.isFinite(timeout) ? Math.min(600000, Math.max(5000, Math.round(timeout))) : DEFAULT_SETTINGS.timeoutMs;
  const temperature = source.temperature;
  base.temperature = temperature === null || temperature === '' || temperature === undefined || !Number.isFinite(Number(temperature)) ? null : Math.max(0, Math.min(2, Number(temperature)));
  const maxTokens = Number(source.maxTokens);
  base.maxTokens = Number.isFinite(maxTokens) && maxTokens > 0 ? Math.min(131072, Math.round(maxTokens)) : 0;
  const numericOrNull = (value, min, max) => value === null || value === '' || value === undefined || !Number.isFinite(Number(value))
    ? null : Math.max(min, Math.min(max, Number(value)));
  base.topP = numericOrNull(source.topP, 0, 1);
  base.frequencyPenalty = numericOrNull(source.frequencyPenalty, -2, 2);
  base.presencePenalty = numericOrNull(source.presencePenalty, -2, 2);
  base.customSystemPrompt = typeof source.customSystemPrompt === 'string' ? source.customSystemPrompt.slice(0, 20000) : '';
  base.promptOverrideMode = ['off', 'append', 'replace'].includes(source.promptOverrideMode) ? source.promptOverrideMode : 'off';
  base.modeId = typeof source.modeId === 'string' && source.modeId.trim() ? source.modeId.trim() : 'strong';
  base.visionCapable = source.visionCapable !== false;
  base.toolsEnabled = source.toolsEnabled !== false;
  const enabledIn = source.plugins && typeof source.plugins === 'object' ? source.plugins.enabled : {};
  const enabled = {};
  if (enabledIn && typeof enabledIn === 'object' && !Array.isArray(enabledIn)) {
    for (const [id, value] of Object.entries(enabledIn)) if (typeof value === 'boolean') enabled[id] = value;
  }
  base.plugins = { enabled };
  return base;
}

class Store {
  constructor({ dir, cryptoProvider = null }) {
    if (!dir) throw new Error('Store 需要 dir');
    this.dir = path.resolve(dir);
    this.settingsPath = path.join(this.dir, 'settings.json');
    this.secretsPath = path.join(this.dir, 'secrets.json');
    this.conversationsDir = path.join(this.dir, 'conversations');
    this.cryptoProvider = cryptoProvider;
    fs.mkdirSync(this.conversationsDir, { recursive: true });
    this.settings = this.loadSettings();
    if (this.settings.customSystemPrompt) {
      try { this.setCustomSystemPrompt(this.settings.customSystemPrompt); } catch { /* keep legacy if safeStorage unavailable */ }
    }
  }

  _readSecrets() {
    const saved = this._readJSON(this.secretsPath, null);
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  _writeSecrets(secrets) {
    this._writeJSON(this.secretsPath, { version: 1, ...secrets });
  }

  _readJSON(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
  }

  _writeJSON(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
  }

  loadSettings() { return normalizeSettings(this._readJSON(this.settingsPath, {})); }

  saveSettings(patch = {}) {
    if (Object.prototype.hasOwnProperty.call(patch || {}, 'customSystemPrompt')) {
      const { customSystemPrompt, ...rest } = patch;
      this.setCustomSystemPrompt(customSystemPrompt);
      patch = rest;
    }
    const merged = { ...this.settings, ...patch };
    if (patch && patch.plugins && typeof patch.plugins === 'object') {
      merged.plugins = { enabled: { ...(this.settings.plugins?.enabled || {}), ...(patch.plugins.enabled || {}) } };
    }
    this.settings = normalizeSettings(merged);
    this._writeJSON(this.settingsPath, this.settings);
    return clone(this.settings);
  }

  setPluginEnabled(id, enabled) {
    const current = { ...(this.settings.plugins?.enabled || {}) };
    current[String(id)] = !!enabled;
    return this.saveSettings({ plugins: { enabled: current } }).plugins.enabled;
  }

  setApiKey(plainText) {
    const key = typeof plainText === 'string' ? plainText.trim() : '';
    if (!key) return false;
    if (!this.cryptoProvider || typeof this.cryptoProvider.isEncryptionAvailable !== 'function' || !this.cryptoProvider.isEncryptionAvailable()) {
      throw new Error('当前系统的安全存储不可用，API key 未保存');
    }
    const encrypted = this.cryptoProvider.encryptString(key);
    const secrets = this._readSecrets();
    secrets.data = Buffer.from(encrypted).toString('base64');
    this._writeSecrets(secrets);
    return true;
  }

  clearApiKey() {
    const secrets = this._readSecrets();
    delete secrets.data;
    if (Object.prototype.hasOwnProperty.call(secrets, 'customPrompt')) this._writeSecrets(secrets);
    else { try { fs.unlinkSync(this.secretsPath); } catch { /* ignore */ } }
  }

  getApiKey() {
    if (process.env.CHUJIU_API_KEY) return process.env.CHUJIU_API_KEY;
    const saved = this._readSecrets();
    if (typeof saved.data !== 'string') return '';
    if (!this.cryptoProvider || typeof this.cryptoProvider.decryptString !== 'function') return '';
    try { return this.cryptoProvider.decryptString(Buffer.from(saved.data, 'base64')); } catch { return ''; }
  }

  setCustomSystemPrompt(plainText) {
    const text = typeof plainText === 'string' ? plainText.slice(0, 20000) : '';
    const secrets = this._readSecrets();
    if (!text.trim()) {
      delete secrets.customPrompt;
      if (Object.prototype.hasOwnProperty.call(secrets, 'data')) this._writeSecrets(secrets);
      else { try { fs.unlinkSync(this.secretsPath); } catch { /* ignore */ } }
      this.settings = normalizeSettings({ ...this.settings, customSystemPrompt: '' });
      this._writeJSON(this.settingsPath, this.settings);
      return true;
    }
    if (!this.cryptoProvider || typeof this.cryptoProvider.isEncryptionAvailable !== 'function' || !this.cryptoProvider.isEncryptionAvailable()) {
      throw new Error('当前系统的安全存储不可用，提示词未保存');
    }
    const encrypted = this.cryptoProvider.encryptString(text);
    secrets.customPrompt = Buffer.from(encrypted).toString('base64');
    this._writeSecrets(secrets);
    this.settings = normalizeSettings({ ...this.settings, customSystemPrompt: '' });
    this._writeJSON(this.settingsPath, this.settings);
    return true;
  }

  getCustomSystemPrompt() {
    const secrets = this._readSecrets();
    if (typeof secrets.customPrompt === 'string') {
      if (!this.cryptoProvider || typeof this.cryptoProvider.decryptString !== 'function') return '';
      try { return this.cryptoProvider.decryptString(Buffer.from(secrets.customPrompt, 'base64')); } catch { return ''; }
    }
    return typeof this.settings.customSystemPrompt === 'string' ? this.settings.customSystemPrompt : '';
  }

  effectiveProviderConfig() {
    const env = process.env;
    let apiKey = '';
    try { apiKey = this.getApiKey(); } catch { apiKey = ''; }
    const disableFromEnv = env.CHUJIU_DISABLE_THINKING;
    const disableThinking = disableFromEnv === undefined ? this.settings.disableThinking !== false : !['0', 'false', 'off', 'no'].includes(String(disableFromEnv).toLowerCase());
    return {
      provider: this.settings.provider,
      url: env.CHUJIU_PROVIDER_URL || this.settings.url,
      model: env.CHUJIU_PROVIDER_MODEL || this.settings.model,
      apiKey,
      disableThinking,
      timeoutMs: this.settings.timeoutMs,
      temperature: this.settings.temperature,
      maxTokens: this.settings.maxTokens,
      topP: this.settings.topP,
      frequencyPenalty: this.settings.frequencyPenalty,
      presencePenalty: this.settings.presencePenalty,
    };
  }

  publicSettings() {
    const effective = this.effectiveProviderConfig();
    return {
      ...clone(this.settings),
      customSystemPrompt: this.getCustomSystemPrompt(),
      url: effective.url,
      model: effective.model,
      disableThinking: effective.disableThinking,
      hasKey: !!effective.apiKey,
      configured: Boolean(effective.url && effective.model),
      envOverride: Boolean(process.env.CHUJIU_PROVIDER_URL || process.env.CHUJIU_PROVIDER_MODEL || process.env.CHUJIU_API_KEY),
    };
  }

  _conversationPath(id) {
    if (typeof id !== 'string' || !CONV_ID_RE.test(id)) throw new Error('非法会话 id');
    return path.join(this.conversationsDir, id + '.json');
  }

  newConversation(modeId = 'strong', workspaceId = 'assistant') {
    const now = Date.now();
    return { id: randomUUID(), title: '新对话', createdAt: now, updatedAt: now, modeId, workspaceId: String(workspaceId || 'assistant'), messages: [] };
  }

  saveConversation(conversation) {
    if (!conversation || !Array.isArray(conversation.messages)) throw new Error('非法会话对象');
    conversation.updatedAt = Date.now();
    if (!conversation.createdAt) conversation.createdAt = conversation.updatedAt;
    const file = this._conversationPath(conversation.id);
    this._writeJSON(file, conversation);
    return clone(conversation);
  }

  loadConversation(id) {
    const file = this._conversationPath(id);
    if (!fs.existsSync(file)) return null;
    return this._readJSON(file, null);
  }

  deleteConversation(id) {
    const file = this._conversationPath(id);
    try { fs.unlinkSync(file); return true; } catch { return false; }
  }

  branchConversation(id, upToIndex) {
    const src = this.loadConversation(id);
    if (!src || !Array.isArray(src.messages)) return null;
    const index = Number(upToIndex);
    const validPoint = Number.isInteger(index) && index >= 0 && index < src.messages.length;
    const messages = validPoint ? src.messages.slice(0, index + 1) : src.messages;
    const now = Date.now();
    const baseTitle = String(src.title || '新对话').replace(/（分支）$/, '');
    const branch = {
      id: randomUUID(),
      title: (baseTitle + '（分支）').slice(0, 60),
      createdAt: now,
      updatedAt: now,
      modeId: src.modeId || this.settings.modeId || 'strong',
      workspaceId: src.workspaceId || 'assistant',
      branchedFrom: src.id,
      branchPoint: validPoint ? index : src.messages.length - 1,
      messages: JSON.parse(JSON.stringify(messages)),
    };
    return this.saveConversation(branch);
  }

  withdrawLastTurn(id) {
    const conv = this.loadConversation(id);
    if (!conv || !Array.isArray(conv.messages)) return null;
    const msgs = conv.messages;
    let removedAssistant = null;
    let removedUser = null;
    if (msgs.length && msgs[msgs.length - 1]?.role === 'assistant') removedAssistant = msgs.pop();
    if (msgs.length && msgs[msgs.length - 1]?.role === 'user') removedUser = msgs.pop();
    if (!removedAssistant && !removedUser) return null;
    return { conversation: this.saveConversation(conv), removedUser, removedAssistant };
  }

  listConversations() {
    let names = [];
    try { names = fs.readdirSync(this.conversationsDir).filter((n) => n.endsWith('.json')); } catch { return []; }
    const rows = [];
    for (const name of names) {
      const id = name.slice(0, -5);
      if (!CONV_ID_RE.test(id)) continue;
      const conv = this._readJSON(path.join(this.conversationsDir, name), null);
      if (!conv || !Array.isArray(conv.messages)) continue;
      rows.push({ id: conv.id, title: conv.title || '新对话', modeId: conv.modeId || 'strong', workspaceId: conv.workspaceId || 'assistant', updatedAt: conv.updatedAt || conv.createdAt || 0, messageCount: conv.messages.length });
    }
    rows.sort((a, b) => b.updatedAt - a.updatedAt);
    return rows;
  }
}

module.exports = { Store, DEFAULT_SETTINGS, normalizeSettings };
