'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const API_VERSION = 1;
const ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function readManifest(dir) {
  const manifestPath = path.join(dir, 'chujiu-plugin.json');
  if (!fs.existsSync(manifestPath)) return null;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
  if (!manifest || typeof manifest !== 'object') throw new Error('manifest 不是对象');
  if (typeof manifest.id !== 'string' || !ID_RE.test(manifest.id)) throw new Error('非法插件 id');
  if (typeof manifest.name !== 'string' || !manifest.name.trim()) throw new Error('缺少插件 name');
  const entry = String(manifest.entry || 'index.cjs');
  const entryPath = path.resolve(dir, entry);
  const rootWithSep = path.resolve(dir) + path.sep;
  if (!entryPath.startsWith(rootWithSep)) throw new Error('插件 entry 越出插件目录');
  if (!fs.existsSync(entryPath)) throw new Error('插件 entry 不存在：' + entry);
  return { manifest, entryPath };
}

function scanDir(root, source) {
  if (!root || !isDir(root)) return [];
  const out = [];
  for (const name of fs.readdirSync(root).sort()) {
    const dir = path.join(root, name);
    if (!isDir(dir)) continue;
    try {
      const found = readManifest(dir);
      if (found) out.push({ dir, source, ...found });
    } catch (error) {
      out.push({ dir, source, manifest: { id: name, name, version: '', apiVersion: 0 }, entryPath: '', loadError: String(error?.message || error) });
    }
  }
  return out;
}

class PluginHost {
  constructor({ builtinDir = '', userDir = '', enabled = {}, logger = console } = {}) {
    this.builtinDir = builtinDir;
    this.userDir = userDir;
    this.enabled = enabled && typeof enabled === 'object' ? enabled : {};
    this.logger = logger || console;
    this.providers = new Map();
    this.modes = new Map();
    this.hooks = [];
    this.plugins = [];
    this.settingsSchemas = new Map();
    this._states = [];
    this._seq = 0;
    this._activeRequestCount = 0;
  }

  async loadAll() {
    for (const state of this._states) {
      state.active = false;
      for (const dispose of state.disposers.slice().reverse()) {
        try { if (typeof dispose === 'function') dispose(); } catch { /* ignore */ }
      }
    }
    this.providers.clear();
    this.modes.clear();
    this.hooks = [];
    this.plugins = [];
    this.settingsSchemas.clear();
    this._states = [];

    const candidates = [
      ...scanDir(this.builtinDir, 'builtin'),
      ...scanDir(this.userDir, 'user'),
    ];
    for (const candidate of candidates) {
      if (candidate.loadError) {
        this.plugins.push({ id: candidate.manifest.id, name: candidate.manifest.name || candidate.manifest.id, version: '', source: candidate.source, active: false, required: false, error: candidate.loadError });
        this.logger.error?.('[plugin] manifest 读取失败：' + candidate.dir + '：' + candidate.loadError);
        continue;
      }
      const manifest = candidate.manifest;
      const id = manifest.id;
      if (this.plugins.some((p) => p.id === id)) {
        this.logger.error?.('[plugin] 重复插件 id，已跳过：' + id + '（' + candidate.dir + '）');
        continue;
      }
      if (this.enabled[id] === false && manifest.required !== true) {
        this.plugins.push({ id, name: manifest.name, version: String(manifest.version || ''), source: candidate.source, active: false, required: !!manifest.required, description: String(manifest.description || '') });
        continue;
      }
      if (manifest.required !== true) {
        const enabled = candidate.source === 'builtin' ? manifest.defaultEnabled !== false : this.enabled[id] === true;
        if (!enabled) {
          this.plugins.push({ id, name: manifest.name, version: String(manifest.version || ''), source: candidate.source, active: false, required: false, description: String(manifest.description || '') });
          continue;
        }
      }
      await this._activate(candidate);
    }
    return this.listPlugins();
  }

  async _activate(candidate) {
    const { manifest, dir, entryPath, source } = candidate;
    const state = { manifest, dir, source, active: true, disposers: [] };
    const publicRow = { id: manifest.id, name: manifest.name, version: String(manifest.version || ''), source, active: false, required: !!manifest.required, description: String(manifest.description || '') };
    try {
      const mod = await import(pathToFileURL(entryPath).href + '?v=' + (++this._seq));
      const exported = mod.default && typeof mod.default === 'object' ? mod.default : mod;
      const activate = typeof exported === 'function' ? exported : exported.activate;
      if (typeof activate !== 'function') throw new Error('插件没有导出 activate(ctx)');
      this._states.push(state);
      const ctx = this._makeContext(state);
      await activate(ctx);
      state.active = true;
      publicRow.active = true;
      this.plugins.push(publicRow);
    } catch (error) {
      state.active = false;
      for (const dispose of state.disposers.reverse()) { try { dispose(); } catch { /* ignore */ } }
      const idx = this._states.indexOf(state);
      if (idx >= 0) this._states.splice(idx, 1);
      publicRow.active = false;
      publicRow.error = String(error?.message || error);
      this.plugins.push(publicRow);
      this.logger.error?.('[plugin] 激活失败：' + manifest.id + '：' + publicRow.error);
    }
  }

  _makeContext(state) {
    const owner = state;
    return {
      apiVersion: API_VERSION,
      pluginId: state.manifest.id,
      dir: state.dir,
      host: this,
      registerProvider: (driver) => this._registerProvider(driver, owner),
      registerMode: (mode) => this._registerMode(mode, owner),
      registerSettings: (schema) => {
        if (!schema || typeof schema !== 'object') throw new Error('registerSettings 需要对象');
        this.settingsSchemas.set(state.manifest.id, schema);
        return () => { if (this.settingsSchemas.get(state.manifest.id) === schema) this.settingsSchemas.delete(state.manifest.id); };
      },
      on: (event, handler, opts = {}) => this._on(event, handler, opts, owner),
      logger: {
        info: (...args) => this.logger.info?.('[plugin:' + state.manifest.id + ']', ...args),
        warn: (...args) => this.logger.warn?.('[plugin:' + state.manifest.id + ']', ...args),
        error: (...args) => this.logger.error?.('[plugin:' + state.manifest.id + ']', ...args),
      },
    };
  }

  _registerProvider(driver, owner) {
    if (!driver || typeof driver !== 'object') throw new Error('Provider driver 需要对象');
    if (typeof driver.id !== 'string' || !ID_RE.test(driver.id)) throw new Error('Provider 非法 id');
    if (typeof driver.stream !== 'function') throw new Error('Provider 缺少 stream()');
    if (this.providers.has(driver.id)) throw new Error('Provider 重复注册：' + driver.id);
    const entry = { driver: { ...driver, name: driver.name || driver.id }, owner };
    this.providers.set(driver.id, entry);
    owner.disposers.push(() => { if (this.providers.get(driver.id) === entry) this.providers.delete(driver.id); });
    return () => { if (this.providers.get(driver.id) === entry) this.providers.delete(driver.id); };
  }

  _registerMode(mode, owner) {
    if (!mode || typeof mode !== 'object') throw new Error('mode 需要对象');
    if (typeof mode.id !== 'string' || !ID_RE.test(mode.id)) throw new Error('mode 非法 id');
    if (!mode.name) throw new Error('mode 缺少 name');
    if (this.modes.has(mode.id)) throw new Error('mode 重复注册：' + mode.id);
    const entry = { mode: { ...mode }, owner };
    this.modes.set(mode.id, entry);
    owner.disposers.push(() => { if (this.modes.get(mode.id) === entry) this.modes.delete(mode.id); });
    return () => { if (this.modes.get(mode.id) === entry) this.modes.delete(mode.id); };
  }

  _on(event, handler, opts, owner) {
    if (typeof event !== 'string' || !event.trim()) throw new Error('事件名不能为空');
    if (typeof handler !== 'function') throw new Error('钩子 handler 必须是函数');
    const rec = { event, handler, priority: Number.isFinite(Number(opts.priority)) ? Number(opts.priority) : 0, id: opts.id || '', owner, seq: ++this._seq };
    this.hooks.push(rec);
    this.hooks.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
    const dispose = () => { const i = this.hooks.indexOf(rec); if (i >= 0) this.hooks.splice(i, 1); };
    owner.disposers.push(dispose);
    return dispose;
  }

  async runWaterfall(event, value, context = {}) {
    let current = value;
    for (const rec of this.hooks.slice()) {
      if (rec.event !== event || !rec.owner.active) continue;
      try {
        const next = await rec.handler(current, context);
        if (next !== undefined) current = next;
      } catch (error) {
        this._logHookError(event, rec, error);
      }
    }
    return current;
  }

  async emit(event, payload, context = {}) {
    for (const rec of this.hooks.slice()) {
      if (rec.event !== event || !rec.owner.active) continue;
      try { await rec.handler(payload, context); } catch (error) { this._logHookError(event, rec, error); }
    }
    return payload;
  }

  _logHookError(event, rec, error) {
    this.logger.error?.('[plugin] 钩子失败：' + rec.owner.manifest.id + ' / ' + event + (rec.id ? ' / ' + rec.id : '') + '：' + String(error?.message || error));
  }

  listPlugins() { return this.plugins.map((p) => ({ ...p })); }
  listModes() { return [...this.modes.values()].map(({ mode }) => ({ id: mode.id, name: mode.name, description: mode.description || '', retryMax: Number(mode.retryMax) || 0, historyScrub: !!mode.historyScrub, tailAnchor: !!mode.tailAnchor })); }
  listProviders() { return [...this.providers.values()].map(({ driver }) => ({ id: driver.id, name: driver.name || driver.id })); }
  getProvider(id) { return this.providers.get(id)?.driver || null; }
  getMode(id) { return this.modes.get(id)?.mode || null; }
}

module.exports = { PluginHost, API_VERSION };
