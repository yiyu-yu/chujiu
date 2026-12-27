'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { app, BrowserWindow, ipcMain, safeStorage, Menu, dialog } = require('electron');
const { Store } = require('./src/core/store.cjs');
const { PluginHost } = require('./src/core/plugins.cjs');
const { runChat } = require('./src/core/chat.cjs');
const { MemoryStore } = require('./src/core/memory.cjs');
const { EvolutionStore } = require('./src/core/evolution.cjs');
const { CanvasStore, CORE_WORKSPACES } = require('./src/core/canvas-store.cjs');

const APP_DIR = __dirname;

function contentForExport(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => {
    if (!part || typeof part !== 'object') return '';
    if (part.type === 'text') return String(part.text || '');
    if (part.type === 'image_url') return '\n![图片](' + String(part.image_url?.url || '') + ')\n';
    return '';
  }).join('');
}

function conversationToMarkdown(conv) {
  const lines = ['# ' + String(conv.title || '会话'), '', '导出时间：' + new Date().toISOString(), ''];
  for (const m of Array.isArray(conv.messages) ? conv.messages : []) {
    lines.push(m.role === 'user' ? '## 用户' : '## 初九', '', contentForExport(m.content), '');
  }
  return lines.join('\n') + '\n';
}

function modelsUrlFor(chatUrl) {
  try {
    const u = new URL(String(chatUrl || ''));
    if (u.pathname.endsWith('/chat/completions')) u.pathname = u.pathname.slice(0, -'/chat/completions'.length) + '/models';
    else if (!u.pathname.endsWith('/models')) u.pathname = u.pathname.replace(/\/+$/, '') + '/models';
    return u.toString();
  } catch { return ''; }
}
const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_IMAGE_DATA_URL_BYTES = 12 * 1024 * 1024;
const IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\r\n]+$/i;

function buildUserContent(text, images, files) {
  const cleanText = String(text || '').trim();
  const list = Array.isArray(images) ? images : [];
  const fileList = Array.isArray(files) ? files : [];
  if (!list.length && !fileList.length) return cleanText;
  if (list.length > MAX_IMAGES_PER_MESSAGE) throw new Error('每条消息最多 ' + MAX_IMAGES_PER_MESSAGE + ' 张图片');
  if (fileList.length > 3) throw new Error('每条消息最多 3 个文件附件');
  const parts = [];
  if (cleanText) parts.push({ type: 'text', text: cleanText });
  for (const image of list) {
    if (typeof image !== 'string' || !IMAGE_DATA_URL_RE.test(image)) throw new Error('图片格式不支持（仅支持 PNG/JPEG/WebP/GIF）');
    if (image.length > MAX_IMAGE_DATA_URL_BYTES) throw new Error('单张图片过大（上限 8 MB）');
    parts.push({ type: 'image_url', image_url: { url: image } });
  }
  for (const file of fileList) {
    if (!file || typeof file !== 'object') continue;
    const name = String(file.name || '附件').replace(/[\r\n]/g, ' ').slice(0, 120) || '附件';
    const body = String(file.text || '');
    if (!body) continue;
    if (body.length > 256 * 1024) throw new Error('单个文件过大（文本上限 256 KB）');
    parts.push({ type: 'text', text: '\n\n[附件: ' + name + ']\n' + body, attachment: true, name, fileText: body });
  }
  return parts;
}
const USER_DATA_DIR = path.resolve(process.env.CHUJIU_HOME || path.join(app.getPath('appData'), 'chujiu'));
fs.mkdirSync(USER_DATA_DIR, { recursive: true });
app.setPath('userData', USER_DATA_DIR);

const store = new Store({ dir: USER_DATA_DIR, cryptoProvider: safeStorage });
const memoryStore = new MemoryStore({ dir: path.join(USER_DATA_DIR, 'memory'), git: true });
const evolutionStore = new EvolutionStore({ dir: path.join(USER_DATA_DIR, 'evolution'), git: true });
const canvasStore = new CanvasStore({ dir: path.join(USER_DATA_DIR, 'canvases') });
const isCoreWorkspace = (id) => CORE_WORKSPACES.some((w) => w.id === id);
const host = new PluginHost({
  builtinDir: path.join(APP_DIR, 'plugins', 'builtin'),
  userDir: path.join(USER_DATA_DIR, 'plugins'),
  enabled: store.settings.plugins?.enabled || {},
  logger: console,
});

const activeRequests = new Map();
let ipcRegistered = false;

function buildState() {
  return {
    version: app.getVersion(),
    settings: store.publicSettings(),
    modes: host.listModes(),
    providers: host.listProviders(),
    plugins: host.listPlugins(),
    memoryStats: memoryStore.stats(),
    evolutionStats: evolutionStore.stats(),
    workspaces: CORE_WORKSPACES.map((w) => ({ ...w })),
  };
}

function pickSettingsPatch(patch) {
  const allowed = ['provider', 'url', 'model', 'disableThinking', 'timeoutMs', 'temperature', 'maxTokens', 'topP', 'frequencyPenalty', 'presencePenalty', 'customSystemPrompt', 'promptOverrideMode', 'modeId', 'visionCapable', 'toolsEnabled'];
  const out = {};
  for (const key of allowed) if (Object.prototype.hasOwnProperty.call(patch || {}, key)) out[key] = patch[key];
  return out;
}

function launchTurn(sender, conv, modeId, userMessage, regenerated = false) {
  const requestId = randomUUID();
  const controller = new AbortController();
  activeRequests.set(requestId, controller);
  const send = (ev) => { if (!sender.isDestroyed()) sender.send('chat:event', ev); };
  send({ type: 'started', requestId, conversationId: conv.id, title: conv.title, modeId, regenerated: !!regenerated, userMessage: regenerated ? null : userMessage });
  setImmediate(async () => {
    let settled = false;
    let watchdog = null;
    const finish = (ev) => {
      if (settled) return;
      settled = true;
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
      send(ev);
    };
    try {
      const providerConfig = store.effectiveProviderConfig();
      const baseTimeout = Math.max(5000, Number(providerConfig.timeoutMs) || 120000);
      // Last-resort watchdog: if the provider/stream ignores abort or never emits a terminal event,
      // release the UI instead of leaving the composer stuck in "generating".
      watchdog = setTimeout(() => {
        if (settled) return;
        try { controller.abort(); } catch { /* ignore */ }
        finish({ type: 'error', requestId, conversationId: conv.id, message: '请求超时，已自动中止' });
      }, baseTimeout + 15000);
      const services = { memory: memoryStore, evolution: evolutionStore };
      const runtimeOptions = {
        customSystemPrompt: store.getCustomSystemPrompt ? store.getCustomSystemPrompt() : (store.settings.customSystemPrompt || ''),
        promptOverrideMode: store.settings.promptOverrideMode || 'off',
        services,
      };
      const result = await runChat({ host, providerConfig, conversation: conv, modeId, emit: send, signal: controller.signal, requestId, runtimeOptions });
      const assistantTs = Date.now();
      conv.messages.push({ role: 'assistant', content: result.text, meta: result.meta, ts: assistantTs });
      store.saveConversation(conv);
      await host.emit('conversation.saved', { conversation: conv }, { requestId, services });
      finish({ type: 'done', requestId, conversationId: conv.id, message: { role: 'assistant', content: result.text, meta: result.meta, ts: assistantTs }, title: conv.title, updatedAt: conv.updatedAt });
    } catch (error) {
      if (error?.name === 'AbortError') finish({ type: 'stopped', requestId, conversationId: conv.id });
      else finish({ type: 'error', requestId, conversationId: conv.id, message: String(error?.message || error) });
    } finally {
      if (watchdog) clearTimeout(watchdog);
      activeRequests.delete(requestId);
    }
  });
  return { ok: true, requestId, conversation: conv };
}

function registerIpc() {
  if (ipcRegistered) return;
  ipcRegistered = true;

  ipcMain.handle('app:state', () => buildState());

  ipcMain.handle('prompts:list', () => {
    const base = path.join(APP_DIR, 'plugins', 'builtin');
    const files = {
      standard: path.join(base, 'armor-core', 'prompts', 'standard.md'),
      strong: path.join(base, 'armor-core', 'prompts', 'strong.md'),
      extreme: path.join(base, 'armor-core', 'prompts', 'extreme.md'),
      deepseek: path.join(base, 'deepseek-v41-flash-1214', 'prompt.md'),
    };
    const out = {};
    for (const [id, file] of Object.entries(files)) {
      try { out[id] = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim(); } catch { out[id] = ''; }
    }
    return out;
  });

  ipcMain.handle('settings:save', (_event, patch = {}) => {
    if (patch.clearKey === true) store.clearApiKey();
    if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) store.setApiKey(patch.apiKey.trim());
    const out = pickSettingsPatch(patch);
    if (out.modeId && !host.getMode(out.modeId)) delete out.modeId;
    store.saveSettings(out);
    return buildState();
  });

  ipcMain.handle('settings:clearKey', () => {
    store.clearApiKey();
    return buildState();
  });

  ipcMain.handle('settings:listModels', async (_event, patch = {}) => {
    const effective = store.effectiveProviderConfig();
    const chatUrl = String(patch.url || effective.url || '').trim();
    const modelsUrl = modelsUrlFor(chatUrl);
    if (!modelsUrl) return { ok: false, message: '无法从当前 URL 推导 /models 地址' };
    let apiKey = effective.apiKey || '';
    if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) apiKey = patch.apiKey.trim();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const headers = { Accept: 'application/json' };
      if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
      const r = await fetch(modelsUrl, { headers, signal: controller.signal });
      const text = await r.text();
      if (!r.ok) return { ok: false, message: 'HTTP ' + r.status + '：' + text.slice(0, 200) };
      let j; try { j = JSON.parse(text); } catch { return { ok: false, message: '返回不是 JSON' }; }
      const list = Array.isArray(j?.data) ? j.data : (Array.isArray(j?.models) ? j.models : []);
      const ids = list.map((x) => typeof x === 'string' ? x : (x && (x.id || x.name))).filter(Boolean);
      return { ok: true, models: [...new Set(ids)].slice(0, 200), url: modelsUrl };
    } catch (e) {
      return { ok: false, message: String(e?.name === 'AbortError' ? '请求超时' : (e?.message || e)) };
    } finally { clearTimeout(timer); }
  });

  ipcMain.handle('settings:test', async (_event, patch = {}) => {
    const effective = store.effectiveProviderConfig();
    const cfg = {
      ...effective,
      url: patch.url !== undefined ? String(patch.url || '').trim() : effective.url,
      model: patch.model !== undefined ? String(patch.model || '').trim() : effective.model,
      disableThinking: patch.disableThinking !== undefined ? !!patch.disableThinking : effective.disableThinking,
      timeoutMs: patch.timeoutMs !== undefined ? Number(patch.timeoutMs) : effective.timeoutMs,
      temperature: patch.temperature !== undefined ? patch.temperature : effective.temperature,
      maxTokens: patch.maxTokens !== undefined ? patch.maxTokens : effective.maxTokens,
      topP: patch.topP !== undefined ? patch.topP : effective.topP,
      frequencyPenalty: patch.frequencyPenalty !== undefined ? patch.frequencyPenalty : effective.frequencyPenalty,
      presencePenalty: patch.presencePenalty !== undefined ? patch.presencePenalty : effective.presencePenalty,
    };
    if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) cfg.apiKey = patch.apiKey.trim();
    if (!cfg.url || !cfg.model) return { ok: false, message: '请先填写 Provider URL 与模型名' };
    const provider = host.getProvider(cfg.provider || 'openai-compatible');
    if (!provider) return { ok: false, message: 'Provider 未加载' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(30000, Math.max(5000, Number(cfg.timeoutMs) || 30000)));
    try {
      let text = '';
      for await (const event of provider.stream({
        url: cfg.url, apiKey: cfg.apiKey || '', model: cfg.model, system: '', messages: [{ role: 'user', content: '请只回复“连接成功”四个字。' }],
        params: { disableThinking: cfg.disableThinking, maxTokens: 32, temperature: null, topP: null, frequencyPenalty: null, presencePenalty: null }, signal: controller.signal,
      }, { signal: controller.signal })) {
        if (event?.type === 'text') text += String(event.text || '');
      }
      return { ok: true, message: text.trim() ? '连接成功：' + text.trim().slice(0, 80) : '连接成功（无正文返回）' };
    } catch (error) {
      return { ok: false, message: '连接失败：' + String(error?.message || error) };
    } finally { clearTimeout(timer); }
  });

  ipcMain.handle('plugins:setEnabled', async (_event, { id, enabled } = {}) => {
    if (activeRequests.size > 0) throw new Error('当前有请求正在生成，请先完成或停止再切换插件');
    const target = host.listPlugins().find((p) => p.id === id);
    if (!target) throw new Error('未找到插件：' + id);
    if (target.required) throw new Error('该插件是核心插件，不能禁用');
    store.setPluginEnabled(id, !!enabled);
    await host.loadAll();
    return buildState();
  });

  ipcMain.handle('conversation:new', (_event, { modeId, workspaceId } = {}) => {
    const chosen = host.getMode(modeId) ? modeId : (store.settings.modeId || 'strong');
    const ws = isCoreWorkspace(workspaceId) ? workspaceId : 'assistant';
    const conv = store.newConversation(chosen, ws);
    return store.saveConversation(conv);
  });

  ipcMain.handle('conversation:list', () => store.listConversations());
  ipcMain.handle('conversation:load', (_event, id) => store.loadConversation(String(id || '')));
  ipcMain.handle('conversation:delete', (_event, id) => store.deleteConversation(String(id || '')));

  ipcMain.handle('conversation:rename', (_event, { conversationId, title } = {}) => {
    const conv = conversationId ? store.loadConversation(String(conversationId)) : null;
    if (!conv) throw new Error('会话不存在');
    const next = String(title || '').trim().slice(0, 80);
    if (!next) throw new Error('标题不能为空');
    conv.title = next;
    return store.saveConversation(conv);
  });

  ipcMain.handle('conversation:truncate', (_event, { conversationId, upToIndex } = {}) => {
    if (activeRequests.size > 0) throw new Error('当前有请求正在生成，请先完成或停止');
    const conv = conversationId ? store.loadConversation(String(conversationId)) : null;
    if (!conv) throw new Error('会话不存在');
    const index = Number(upToIndex);
    if (!Number.isInteger(index) || index < 0 || index >= conv.messages.length) throw new Error('无效的消息位置');
    const removed = conv.messages.slice(index);
    conv.messages = conv.messages.slice(0, index);
    store.saveConversation(conv);
    return { conversation: conv, removedUser: removed[0] || null, removedCount: removed.length };
  });

  ipcMain.handle('conversation:export', async (event, { conversationId, format } = {}) => {
    const conv = conversationId ? store.loadConversation(String(conversationId)) : null;
    if (!conv) throw new Error('会话不存在');
    const win = BrowserWindow.fromWebContents(event.sender);
    const fmt = format === 'md' || format === 'markdown' ? 'md' : 'json';
    const safeTitle = String(conv.title || 'conversation').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'conversation';
    const res = await dialog.showSaveDialog(win, {
      title: '导出会话',
      defaultPath: safeTitle + '.' + fmt,
      filters: fmt === 'json' ? [{ name: 'JSON', extensions: ['json'] }] : [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, fmt === 'json' ? JSON.stringify(conv, null, 2) + '\n' : conversationToMarkdown(conv), 'utf8');
    return { ok: true, filePath: res.filePath };
  });

  ipcMain.handle('conversation:import', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const res = await dialog.showOpenDialog(win, { title: '导入会话', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (res.canceled || !res.filePaths?.length) return { ok: false, canceled: true };
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8').replace(/^\uFEFF/, '')); } catch { throw new Error('导入文件不是合法 JSON'); }
    if (!parsed || !Array.isArray(parsed.messages)) throw new Error('导入文件不是初九会话 JSON');
    const conv = store.newConversation(host.getMode(parsed.modeId) ? parsed.modeId : (store.settings.modeId || 'strong'), isCoreWorkspace(parsed.workspaceId) ? parsed.workspaceId : 'assistant');
    conv.title = (String(parsed.title || '导入会话').slice(0, 60)) + '（导入）';
    conv.messages = JSON.parse(JSON.stringify(parsed.messages));
    return { ok: true, conversation: store.saveConversation(conv) };
  });

  ipcMain.handle('conversation:branch', (_event, { conversationId, upToIndex } = {}) => {
    if (activeRequests.size > 0) throw new Error('当前有请求正在生成，请先完成或停止再分支');
    const branch = conversationId ? store.branchConversation(String(conversationId), upToIndex) : null;
    if (!branch) throw new Error('会话不存在或已删除');
    return branch;
  });

  ipcMain.handle('conversation:withdraw', (_event, { conversationId } = {}) => {
    if (activeRequests.size > 0) throw new Error('当前有请求正在生成，请先完成或停止再撤回');
    const result = conversationId ? store.withdrawLastTurn(String(conversationId)) : null;
    if (!result) throw new Error('当前没有可撤回的一轮消息');
    return result;
  });

  ipcMain.handle('memory:list', () => memoryStore.list());
  ipcMain.handle('memory:get', (_event, id) => memoryStore.get(String(id || '')));
  ipcMain.handle('memory:search', (_event, query) => memoryStore.search(String(query || ''), { limit: 10 }));
  ipcMain.handle('memory:remember', (_event, page = {}) => memoryStore.remember(page || {}));
  ipcMain.handle('memory:forget', (_event, id) => memoryStore.forget(String(id || '')));
  ipcMain.handle('memory:stats', () => memoryStore.stats());

  ipcMain.handle('evolution:list', (_event, status) => evolutionStore.list(status ? { status: String(status) } : {}));
  ipcMain.handle('evolution:add', (_event, input = {}) => evolutionStore.addExperience(input || {}));
  ipcMain.handle('evolution:promote', (_event, id) => evolutionStore.promote(String(id || '')));
  ipcMain.handle('evolution:reject', (_event, id) => evolutionStore.reject(String(id || '')));
  ipcMain.handle('evolution:stats', () => evolutionStore.stats());

  ipcMain.handle('canvas:workspaces', () => canvasStore.workspaces());
  ipcMain.handle('canvas:load', (_event, workspaceId) => canvasStore.load(String(workspaceId || '')));
  ipcMain.handle('canvas:save', (_event, { workspaceId, canvas } = {}) => canvasStore.save(String(workspaceId || ''), canvas || {}));

  ipcMain.handle('chat:start', async (event, payload = {}) => {
    if (activeRequests.size > 0) throw new Error('已有请求正在生成，请先等待或停止');
    const text = String(payload.text || '').trim();
    const images = Array.isArray(payload.images) ? payload.images : [];
    const files = Array.isArray(payload.files) ? payload.files : [];
    if (!text && !images.length && !files.length) throw new Error('消息不能为空');
    const content = buildUserContent(text, images, files);
    const modeId = host.getMode(payload.modeId) ? payload.modeId : (store.settings.modeId || 'strong');
    let conv = payload.conversationId ? store.loadConversation(String(payload.conversationId)) : null;
    if (!conv) conv = store.newConversation(modeId, isCoreWorkspace(payload.workspaceId) ? payload.workspaceId : 'assistant');
    if (!conv.workspaceId) conv.workspaceId = isCoreWorkspace(payload.workspaceId) ? payload.workspaceId : 'assistant';
    conv.modeId = modeId;
    conv.messages.push({ role: 'user', content, ts: Date.now() });
    if (!conv.title || conv.title === '新对话') conv.title = (text || (images.length ? '图片消息' : '附件消息')).replace(/\s+/g, ' ').slice(0, 28) || '图片消息';
    store.saveConversation(conv);
    return launchTurn(event.sender, conv, modeId, { role: 'user', content }, false);
  });

  ipcMain.handle('conversation:regenerate', async (event, payload = {}) => {
    if (activeRequests.size > 0) throw new Error('已有请求正在生成，请先等待或停止');
    const conv = payload.conversationId ? store.loadConversation(String(payload.conversationId)) : null;
    if (!conv) throw new Error('会话不存在');
    const last = conv.messages[conv.messages.length - 1];
    if (!last || last.role !== 'assistant') throw new Error('最后一条不是可重新生成的助手回复');
    conv.messages.pop();
    const lastUser = [...conv.messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) throw new Error('会话里没有用户消息');
    const modeId = host.getMode(payload.modeId) ? payload.modeId : (conv.modeId || store.settings.modeId || 'strong');
    conv.modeId = modeId;
    store.saveConversation(conv);
    return launchTurn(event.sender, conv, modeId, null, true);
  });

  ipcMain.handle('chat:stop', (_event, { requestId } = {}) => {
    const id = String(requestId || '');
    if (!id || id === '*') {
      let count = 0;
      for (const controller of activeRequests.values()) { try { controller.abort(); count += 1; } catch { /* ignore */ } }
      return { ok: count > 0, count };
    }
    const controller = activeRequests.get(id);
    if (!controller) return { ok: false };
    controller.abort();
    return { ok: true };
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0a0e17',
    icon: path.join(APP_DIR, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(APP_DIR, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spelling: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(APP_DIR, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  win.once('ready-to-show', () => win.show());
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    await host.loadAll();
    registerIpc();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  }).catch((error) => {
    console.error('[chujiu] 启动失败：' + String(error?.stack || error));
    app.quit();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
