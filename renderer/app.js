(() => {
  'use strict';

  const api = window.chujiu;
  const $ = (id) => document.getElementById(id);
  const els = {
    newChat: $('new-chat'), convList: $('conv-list'), version: $('version'), openSettings: $('open-settings'),
    convTitle: $('conv-title'), modeBadge: $('mode-badge'), modeSelect: $('mode-select'), modelPill: $('model-pill'),
    notice: $('notice'), noticeSettings: $('notice-settings'), messages: $('messages'), statusbar: $('statusbar'), statusText: $('status-text'),
    input: $('input'), send: $('send'), modal: $('settings-modal'), closeSettings: $('close-settings'), saveSettings: $('save-settings'),
    setUrl: $('set-url'), setModel: $('set-model'), setKey: $('set-key'), setThink: $('set-think'), setHasKey: $('set-has-key'), keyStatus: $('key-status'),
    promptConfigStatus: $('prompt-config-status'), openPromptFromSettings: $('open-prompt-from-settings'), setTopP: $('set-top-p'), setFreqPenalty: $('set-freq-penalty'), setPresPenalty: $('set-pres-penalty'),
    setTimeout: $('set-timeout'), setMode: $('set-mode'), testBtn: $('test-btn'), testResult: $('test-result'), pluginList: $('plugin-list'), toast: $('toast'),
    workspaceSelect: $('workspace-select'), viewCanvas: $('view-canvas'), viewChat: $('view-chat'),
    canvasView: $('canvas-view'), canvasSurface: $('canvas-surface'), canvasWorld: $('canvas-world'), canvasNodes: $('canvas-nodes'), canvasEdges: $('canvas-edges'),
    canvasEmpty: $('canvas-empty'), canvasEmptyText: $('canvas-empty-text'), cvAddChat: $('cv-add-chat'), cvAddNote: $('cv-add-note'), cvAddMemory: $('cv-add-memory'), cvAddExp: $('cv-add-exp'),
    cvFit: $('cv-fit'), cvZoom: $('cv-zoom'), cvWorkspaceLabel: $('cv-workspace-label'), cvEmptyChat: $('cv-empty-chat'), cvEmptyNote: $('cv-empty-note'), composer: document.querySelector('.composer'),
    branchChat: $('branch-chat'), deleteCurrent: $('delete-current'), withdrawChat: $('withdraw-chat'),
    attachImage: $('attach-image'), imageInput: $('image-input'), imagePreview: $('image-preview'),
    attachFile: $('attach-file'), fileInput: $('file-input'), filePreview: $('file-preview'), themeToggle: $('theme-toggle'),
    convSearch: $('conv-search'), renameChat: $('rename-chat'), exportChat: $('export-chat'), importChat: $('import-chat'),
    setTemp: $('set-temp'), setMaxTokens: $('set-max-tokens'), setVision: $('set-vision'), setTools: $('set-tools'), fetchModels: $('fetch-models'), modelList: $('model-list'),
    promptOpen: $('prompt-panel-open'), promptModal: $('prompt-modal'), closePrompt: $('close-prompt'), pmMode: $('pm-mode'), pmPreset: $('pm-preset'), pmText: $('pm-text'), pmSave: $('pm-save'), pmToggleMask: $('pm-toggle-mask'), pmClear: $('pm-clear'),
    lightbox: $('image-lightbox'), lightboxImg: $('lightbox-img'),
  };

  const state = {
    app: null, conversations: [], allConversations: [], current: null, busy: false, activeRequest: null, streaming: null, toastTimer: null, statusTimer: null,
    view: 'canvas', workspaceId: 'assistant', workspaces: [], canvas: null, canvasSelected: null,
    convCache: {}, memoryCache: {}, evoCache: [], canvasSaveTimer: null, pendingImages: [], pendingFiles: [], searchQuery: '', promptPresets: null, promptMasked: false,
  };
  const STAGE_LABEL = { nudge: '提示重试', frame: '框架切换', seed: '续写引导', decompose: '分解交付', 'decompose-hard': '强交付' };
  const MAX_IMAGES = 4;
  const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
  const SUPPORTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  const MAX_FILES = 3;
  const MAX_FILE_BYTES = 256 * 1024;
  const TEXT_FILE_RE = /^(txt|md|markdown|json|csv|tsv|log|js|cjs|mjs|ts|tsx|jsx|py|java|go|rs|c|h|cpp|hpp|cs|php|rb|swift|kt|sql|sh|bash|ps1|bat|cmd|html|htm|css|scss|less|xml|yml|yaml|toml|ini|conf|env|gitignore)$/i;

  function modeName(id) {
    return (state.app?.modes || []).find((m) => m.id === id)?.name || id || '强';
  }

  function workspaceName(id) {
    return (state.workspaces || []).find((w) => w.id === id)?.name || id || '工作区';
  }

  function messageText(content) {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content.map((part) => {
      if (typeof part === 'string') return part;
      if (part && !part.attachment && typeof part.text === 'string') return part.text;
      return '';
    }).join('');
  }

  function messageImages(content) {
    if (!Array.isArray(content)) return [];
    return content.filter((part) => part && part.type === 'image_url' && part.image_url && typeof part.image_url.url === 'string').map((part) => part.image_url.url);
  }

  function messageFiles(content) {
    if (!Array.isArray(content)) return [];
    return content.filter((part) => part && part.attachment && typeof part.text === 'string').map((part) => ({ name: String(part.name || '附件'), text: String(part.fileText ?? part.text) }));
  }

  function messagePreview(content) {
    const text = messageText(content);
    if (text) return text;
    const images = messageImages(content).length; const files = messageFiles(content).length;
    if (images && files) return '[图片×' + images + '][附件×' + files + ']';
    if (images) return '[图片×' + images + ']';
    if (files) return '[附件×' + files + ']';
    return '';
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
      reader.readAsDataURL(file);
    });
  }

  async function addImageFiles(fileList) {
    const list = Array.from(fileList || []);
    if (!list.length) return;
    if (state.app?.settings?.visionCapable === false) { showToast('当前模型未标记为支持图片输入，请在设置里勾选「当前模型支持图片输入（视觉）」', true); return; }
    const room = MAX_IMAGES - state.pendingImages.length;
    if (room <= 0) { showToast('每条消息最多 ' + MAX_IMAGES + ' 张图片', true); return; }
    const accepted = [];
    for (const file of list) {
      if (accepted.length >= room) { showToast('每条消息最多 ' + MAX_IMAGES + ' 张图片', true); break; }
      if (!file || !SUPPORTED_IMAGE_TYPES.has(file.type)) { showToast('仅支持 PNG / JPEG / WebP / GIF 图片', true); continue; }
      if (file.size > MAX_IMAGE_BYTES) { showToast('单张图片不能超过 8 MB', true); continue; }
      try {
        const dataUrl = await prepareImageFile(file);
        if (!/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(dataUrl)) { showToast('图片格式不支持', true); continue; }
        accepted.push(dataUrl);
      } catch { showToast('读取图片失败', true); }
    }
    if (accepted.length) { state.pendingImages.push(...accepted); renderPendingImages(); }
  }

  function renderPendingImages() {
    if (!els.imagePreview) return;
    els.imagePreview.innerHTML = '';
    els.imagePreview.classList.toggle('hidden', !state.pendingImages.length);
    state.pendingImages.forEach((url, index) => {
      const item = document.createElement('div'); item.className = 'image-preview-item';
      const img = document.createElement('img'); img.src = url; img.alt = '待发送图片'; img.addEventListener('click', () => openLightbox(url));
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = '×'; btn.title = '移除图片';
      btn.addEventListener('click', () => { state.pendingImages.splice(index, 1); renderPendingImages(); });
      item.append(img, btn);
      els.imagePreview.appendChild(item);
    });
  }

  async function addFiles(fileList) {
    const list = Array.from(fileList || []);
    if (!list.length) return;
    const room = MAX_FILES - state.pendingFiles.length;
    if (room <= 0) { showToast('每条消息最多 ' + MAX_FILES + ' 个文件', true); return; }
    const accepted = [];
    for (const file of list) {
      if (accepted.length >= room) { showToast('每条消息最多 ' + MAX_FILES + ' 个文件', true); break; }
      const name = String(file?.name || '附件');
      const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
      if (!TEXT_FILE_RE.test(ext)) { showToast('仅支持文本/代码文件：' + name, true); continue; }
      if (file.size > MAX_FILE_BYTES) { showToast('单个文件不能超过 256 KB：' + name, true); continue; }
      try {
        const text = await file.text();
        if (!text.trim()) { showToast('文件内容为空：' + name, true); continue; }
        accepted.push({ name, text });
      } catch { showToast('读取文件失败：' + name, true); }
    }
    if (accepted.length) { state.pendingFiles.push(...accepted); renderPendingFiles(); }
  }

  function renderPendingFiles() {
    if (!els.filePreview) return;
    els.filePreview.innerHTML = '';
    els.filePreview.classList.toggle('hidden', !state.pendingFiles.length);
    state.pendingFiles.forEach((file, index) => {
      const chip = document.createElement('div'); chip.className = 'file-chip';
      const name = document.createElement('span'); name.textContent = '📄 ' + file.name;
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = '×'; btn.title = '移除文件';
      btn.addEventListener('click', () => { state.pendingFiles.splice(index, 1); renderPendingFiles(); });
      chip.append(name, btn); els.filePreview.appendChild(chip);
    });
  }

  function draftKey(id) { return 'chujiu-draft-' + (id || 'new'); }
  function saveDraft() { try { localStorage.setItem(draftKey(state.current?.id), els.input.value); } catch { /* ignore */ } }
  function clearDraft(id) { try { localStorage.removeItem(draftKey(id || state.current?.id)); } catch { /* ignore */ } }
  function restoreDraft(id) {
    try { const value = localStorage.getItem(draftKey(id || state.current?.id)); els.input.value = value || ''; autoGrow(); } catch { /* ignore */ }
  }

  function renderWorkspaceSelect() {
    if (!els.workspaceSelect) return;
    els.workspaceSelect.innerHTML = '';
    for (const w of state.workspaces || []) {
      const opt = document.createElement('option');
      opt.value = w.id;
      opt.textContent = w.name;
      els.workspaceSelect.appendChild(opt);
    }
    els.workspaceSelect.value = state.workspaceId;
  }

  async function copyText(text) {
    const value = String(text || '');
    try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(value); return true; } } catch { /* fallback */ }
    try {
      const ta = document.createElement('textarea'); ta.value = value; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch { return false; }
  }

  function openLightbox(url) {
    if (!els.lightbox || !els.lightboxImg || !url) return;
    els.lightboxImg.src = url;
    els.lightbox.classList.remove('hidden');
  }
  function closeLightbox() { els.lightbox?.classList.add('hidden'); }

  async function prepareImageFile(file) {
    if (file.type === 'image/gif' || file.size <= 1.5 * 1024 * 1024) return readFileAsDataURL(file);
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => reject(new Error('decode')); im.src = objectUrl; });
      const maxDim = 2048; let w = img.naturalWidth || img.width; let h = img.naturalHeight || img.height;
      if (Math.max(w, h) > maxDim) { const scale = maxDim / Math.max(w, h); w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale)); }
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
      const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      const out = canvas.toDataURL(type, 0.85);
      const original = await readFileAsDataURL(file);
      return out.length < original.length ? out : original;
    } catch { return readFileAsDataURL(file); } finally { URL.revokeObjectURL(objectUrl); }
  }

  function appendInline(parent, text) {
    const source = String(text || '');
    const re = /(!\[[^\]\n]*\]\((?:https?:\/\/[^)\s]+|data:image\/[^)\s]+)\)|\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;
    let last = 0; let m;
    while ((m = re.exec(source))) {
      if (m.index > last) parent.appendChild(document.createTextNode(source.slice(last, m.index)));
      const token = m[0];
      if (token.startsWith('![')) {
        const mm = token.match(/^!\[([^\]]*)\]\((.+)\)$/);
        const img = document.createElement('img'); img.className = 'md-image'; img.alt = mm[1] || '图片'; img.src = mm[2]; img.addEventListener('click', () => openLightbox(mm[2])); parent.appendChild(img);
      }
      else if (token.startsWith('**')) { const b = document.createElement('strong'); b.textContent = token.slice(2, -2); parent.appendChild(b); }
      else if (token.startsWith('`')) { const c = document.createElement('code'); c.className = 'inline-code'; c.textContent = token.slice(1, -1); parent.appendChild(c); }
      else {
        const mm = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        const a = document.createElement('a'); a.textContent = mm[1]; a.href = mm[2]; a.target = '_blank'; a.rel = 'noopener noreferrer'; parent.appendChild(a);
      }
      last = m.index + token.length;
    }
    if (last < source.length) parent.appendChild(document.createTextNode(source.slice(last)));
  }

  function renderMarkdownBlocks(container, text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const isTableSep = (line) => /^\s*\|?\s*:?-{3,}/.test(line) && line.includes('|');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i += 1; continue; }
      const h = line.match(/^(#{1,3})\s+(.+)$/);
      if (h) { const el = document.createElement('h' + h[1].length); appendInline(el, h[2].trim()); container.appendChild(el); i += 1; continue; }
      if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) { container.appendChild(document.createElement('hr')); i += 1; continue; }
      if (/^\s*>\s?/.test(line)) {
        const quote = document.createElement('blockquote'); const arr = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { arr.push(lines[i].replace(/^\s*>\s?/, '')); i += 1; }
        const p = document.createElement('p'); appendInline(p, arr.join('\n')); quote.appendChild(p); container.appendChild(quote); continue;
      }
      if (i + 1 < lines.length && line.includes('|') && isTableSep(lines[i + 1])) {
        const headerCells = line.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
        i += 2; const rows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim())); i += 1; }
        const table = document.createElement('table'); const thead = document.createElement('thead'); const tr = document.createElement('tr');
        for (const c of headerCells) { const th = document.createElement('th'); appendInline(th, c); tr.appendChild(th); }
        thead.appendChild(tr); table.appendChild(thead); const tbody = document.createElement('tbody');
        for (const r of rows) { const tr2 = document.createElement('tr'); for (let c = 0; c < headerCells.length; c += 1) { const td = document.createElement('td'); appendInline(td, r[c] || ''); tr2.appendChild(td); } tbody.appendChild(tr2); }
        table.appendChild(tbody); container.appendChild(table); continue;
      }
      if (/^\s*(?:[-*]|\d+[.)])\s+/.test(line)) {
        const ordered = /^\s*\d+[.)]\s+/.test(line); const list = document.createElement(ordered ? 'ol' : 'ul');
        const listRe = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*]\s+/;
        while (i < lines.length && listRe.test(lines[i])) { const li = document.createElement('li'); appendInline(li, lines[i].replace(listRe, '')); list.appendChild(li); i += 1; }
        container.appendChild(list); continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,3})\s+/.test(lines[i]) && !/^\s*>\s?/.test(lines[i]) && !/^\s*(?:[-*]|\d+[.)])\s+/.test(lines[i]) && !/^\s*(?:---+|\*\*\*+)\s*$/.test(lines[i])) { para.push(lines[i]); i += 1; }
      const p = document.createElement('p'); appendInline(p, para.join('\n')); container.appendChild(p);
    }
  }

  function renderRichText(container, text) {
    container.innerHTML = '';
    container.classList.add('md');
    const source = String(text || '');
    const parts = source.split(/(```[\s\S]*?```)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('```') && part.endsWith('```') && part.length >= 6) {
        const inner = part.slice(3, -3).replace(/^\n/, '');
        const nl = inner.indexOf('\n');
        let lang = ''; let code = inner;
        if (nl >= 0) { const first = inner.slice(0, nl).trim(); if (/^[a-zA-Z0-9_+#.-]*$/.test(first)) { lang = first; code = inner.slice(nl + 1); } }
        const block = document.createElement('div'); block.className = 'code-block';
        const head = document.createElement('div'); head.className = 'code-head';
        const langEl = document.createElement('span'); langEl.textContent = lang || 'code';
        const copyBtn = document.createElement('button'); copyBtn.className = 'code-copy'; copyBtn.type = 'button'; copyBtn.textContent = '复制';
        copyBtn.addEventListener('click', async () => { const ok = await copyText(code.replace(/\n$/, '')); copyBtn.textContent = ok ? '已复制' : '复制失败'; setTimeout(() => { copyBtn.textContent = '复制'; }, 1200); });
        head.append(langEl, copyBtn);
        const pre = document.createElement('pre'); const codeEl = document.createElement('code'); codeEl.textContent = code.replace(/\n$/, ''); pre.appendChild(codeEl);
        block.append(head, pre); container.appendChild(block);
      } else {
        renderMarkdownBlocks(container, part);
      }
    }
  }

  function setView(view) {
    state.view = view === 'canvas' ? 'canvas' : 'chat';
    const isCanvas = state.view === 'canvas';
    els.viewCanvas.classList.toggle('active', isCanvas);
    els.viewChat.classList.toggle('active', !isCanvas);
    els.canvasView.classList.toggle('hidden', !isCanvas);
    els.messages.classList.toggle('hidden', isCanvas);
    if (els.composer) els.composer.classList.toggle('hidden', isCanvas);
    els.statusbar.classList.toggle('hidden', isCanvas || !els.statusText.textContent);
    if (isCanvas) renderCanvas().catch(() => {});
    else if (!state.current) createNewConversation({ openChat: false }).catch(() => {});
  }

  function formatTime(ts) {
    if (!ts) return '';
    const date = new Date(ts);
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    return sameDay ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  }

  function showToast(text, isError = false) {
    clearTimeout(state.toastTimer);
    els.toast.textContent = text;
    els.toast.classList.toggle('err', !!isError);
    els.toast.classList.remove('hidden');
    state.toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3200);
  }

  function showStatus(text, tone = '') {
    clearTimeout(state.statusTimer);
    els.statusText.textContent = text;
    els.statusbar.classList.toggle('retry', tone === 'retry');
    els.statusbar.classList.remove('hidden');
  }

  function hideStatusLater(ms = 1400) {
    clearTimeout(state.statusTimer);
    state.statusTimer = setTimeout(() => { if (!state.busy) els.statusbar.classList.add('hidden'); }, ms);
  }

  function scrollBottom() {
    els.messages.scrollTop = els.messages.scrollHeight;
  }

  function updateTopbar() {
    const conv = state.current;
    els.convTitle.textContent = conv?.title || '新对话';
    const selected = conv?.modeId || els.modeSelect.value || state.app?.settings?.modeId || 'strong';
    if (els.modeSelect.value !== selected) els.modeSelect.value = selected;
    els.modeBadge.textContent = modeName(selected);
    const model = state.app?.settings?.model;
    els.modelPill.textContent = model || '未配置模型';
    els.modelPill.title = model || '';
    els.version.textContent = 'v' + (state.app?.version || '0.1.0');
    els.notice.classList.toggle('hidden', !!state.app?.settings?.configured);
    if (els.workspaceSelect) els.workspaceSelect.value = state.workspaceId;
    if (els.cvWorkspaceLabel) els.cvWorkspaceLabel.textContent = workspaceName(state.workspaceId);
  }

  function renderModes(preferred) {
    const modes = state.app?.modes || [];
    const target = preferred || state.current?.modeId || state.app?.settings?.modeId || modes[0]?.id || 'strong';
    for (const select of [els.modeSelect, els.setMode]) {
      select.innerHTML = '';
      for (const mode of modes) {
        const opt = document.createElement('option');
        opt.value = mode.id;
        opt.textContent = mode.name + (mode.retryMax ? ' · 重试' + mode.retryMax : '');
        opt.title = mode.description || '';
        select.appendChild(opt);
      }
      if (modes.some((m) => m.id === target)) select.value = target;
      else if (modes[0]) select.value = modes[0].id;
    }
    updateTopbar();
  }

  function renderSidebar() {
    els.convList.innerHTML = '';
    const query = String(state.searchQuery || '').trim().toLowerCase();
    const list = query ? state.conversations.filter((c) => String(c.title || '').toLowerCase().includes(query)) : state.conversations;
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'conv-empty';
      empty.textContent = query ? '没有匹配的会话' : '还没有会话，点上方“新对话”开始。';
      els.convList.appendChild(empty);
      return;
    }
    for (const conv of list) {
      const row = document.createElement('div');
      row.className = 'conv-item' + (state.current?.id === conv.id ? ' active' : '');
      const main = document.createElement('div');
      main.className = 'conv-main';
      const titleRow = document.createElement('div');
      titleRow.className = 'conv-title-row';
      const title = document.createElement('span');
      title.className = 'conv-title-text';
      title.textContent = conv.title || '新对话';
      titleRow.appendChild(title);
      const meta = document.createElement('div');
      meta.className = 'conv-meta';
      const m = document.createElement('span'); m.textContent = modeName(conv.modeId); meta.appendChild(m);
      const t = document.createElement('span'); t.textContent = formatTime(conv.updatedAt); meta.appendChild(t);
      if (conv.messageCount) { const c = document.createElement('span'); c.textContent = conv.messageCount + ' 条'; meta.appendChild(c); }
      main.append(titleRow, meta);
      const del = document.createElement('button');
      del.className = 'conv-del'; del.type = 'button'; del.textContent = '×'; del.title = '删除会话';
      del.addEventListener('click', (event) => { event.stopPropagation(); requestDeleteConversation(conv.id); });
      row.append(main, del);
      row.addEventListener('click', () => openConversation(conv.id));
      els.convList.appendChild(row);
    }
  }

  async function refreshConversations() {
    const all = await api.listConversations();
    state.allConversations = all;
    state.conversations = all.filter((c) => (c.workspaceId || 'assistant') === state.workspaceId);
    renderSidebar();
  }

  async function createNewConversation(options = {}) {
    if (state.busy) { showToast('请先等待当前回复或点“停止”', true); return null; }
    const { openChat = true } = options;
    const chosen = els.modeSelect.value || state.app?.settings?.modeId || 'strong';
    const conv = await api.newConversation(chosen, state.workspaceId);
    state.current = conv;
    state.convCache[conv.id] = conv;
    await refreshConversations();
    renderConversation(conv);
    restoreDraft(conv.id);
    if (state.canvas) addChatNode(conv.id);
    updateTopbar();
    if (openChat) setView('chat');
    else if (state.view === 'canvas') renderCanvas().catch(() => {});
    els.input.focus();
    return conv;
  }

  async function openConversation(id, options = {}) {
    if (state.busy) { showToast('请先等待当前回复或点“停止”', true); return; }
    const { switchView = true } = options;
    if (state.current?.id === id && !els.messages.querySelector('.welcome')) return;
    const conv = await api.loadConversation(id);
    if (!conv) { showToast('会话不存在或已删除', true); await refreshConversations(); return; }
    state.current = conv;
    state.convCache[conv.id] = conv;
    renderConversation(conv);
    restoreDraft(conv.id);
    renderSidebar();
    updateTopbar();
    if (switchView) setView('chat');
  }

  function requestDeleteConversation(id) {
    if (!id) { showToast('当前没有可删除的会话', true); return; }
    if (state.busy) { showToast('生成中不能删除当前会话', true); return; }
    const conv = state.conversations.find((c) => c.id === id) || state.convCache[id] || (state.current?.id === id ? state.current : null);
    const title = conv?.title || '这个会话';
    if (!window.confirm(`确定删除会话「${title}」？删除后不可恢复。`)) return;
    deleteConversation(id).catch((error) => showToast('删除失败：' + String(error?.message || error), true));
  }

  async function branchConversation(sourceId, upToIndex) {
    if (state.busy) { showToast('请先等待当前回复或点“停止”', true); return null; }
    const source = sourceId || state.current?.id;
    if (!source) { showToast('当前没有可分支的会话', true); return null; }
    try {
      const branch = await api.branchConversation({ conversationId: source, upToIndex });
      if (!branch?.id) throw new Error('分支创建失败');
      state.convCache[branch.id] = branch;
      const ws = branch.workspaceId || 'assistant';
      if (state.workspaceId !== ws) {
        state.workspaceId = ws;
        renderWorkspaceSelect();
        await refreshConversations();
        if (state.canvas) await loadCanvas(ws);
      }
      state.current = branch;
      await refreshConversations();
      renderConversation(branch);
      if (state.canvas && !state.canvas.nodes.some((n) => n.type === 'chat' && n.refId === branch.id)) {
        addChatNode(branch.id);
        renderCanvas().catch(() => {});
      }
      updateTopbar();
      setView('chat');
      els.input.focus();
      showToast('已创建分支会话');
      return branch;
    } catch (error) {
      showToast('分支失败：' + String(error?.message || error), true);
      return null;
    }
  }

  async function deleteConversation(id) {
    if (state.busy) { showToast('生成中不能删除当前会话', true); return; }
    await api.deleteConversation(id);
    delete state.convCache[id];
    const wasCurrent = state.current?.id === id;
    await refreshConversations();
    if (state.canvas) {
      state.canvas.nodes = state.canvas.nodes.filter((n) => !(n.type === 'chat' && n.refId === id));
      const ids = new Set(state.canvas.nodes.map((n) => n.id));
      state.canvas.edges = state.canvas.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
      scheduleCanvasSave();
      if (state.view === 'canvas') renderCanvas().catch(() => {});
    }
    if (wasCurrent) {
      state.current = null;
      if (state.conversations.length) await openConversation(state.conversations[0].id, { switchView: state.view === 'chat' });
      else if (state.view === 'chat') await createNewConversation({ openChat: false });
      else renderWelcome();
    }
  }

  function ensureInner() {
    let inner = els.messages.querySelector('.messages-inner');
    if (!inner) { inner = document.createElement('div'); inner.className = 'messages-inner'; els.messages.appendChild(inner); }
    return inner;
  }

  function removeWelcome() {
    const welcome = els.messages.querySelector('.welcome');
    if (welcome) els.messages.innerHTML = '';
  }

  function renderWelcome() {
    els.messages.innerHTML = '';
    const inner = ensureInner();
    const wrap = document.createElement('div');
    wrap.className = 'welcome';
    wrap.innerHTML = `
      <div class="welcome-mark" aria-hidden="true">
        <svg viewBox="0 0 40 40" width="34" height="34" fill="none"><path d="M20 3.5 34 11.2v17.6L20 36.5 6 28.8V11.2L20 3.5Z" stroke="#6ee7ff" stroke-width="2"/><path d="M13.5 20.4 18.4 25l8.8-10" stroke="#e6edf7" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
      <h2>从第一条消息开始</h2>
      <p>强破甲提示词、流式拒答检测、自动重试与历史退让清洗，都在本地壳内完成。<br>对话只保存在这台机器上。</p>
      <div class="welcome-chips"><span class="welcome-chip">三档强度</span><span class="welcome-chip">自动重试</span><span class="welcome-chip">插件化内核</span></div>`;
    inner.appendChild(wrap);
  }

  function addRegenerateButton(meta) {
    const btn = document.createElement('button');
    btn.className = 'regen-btn'; btn.type = 'button'; btn.textContent = '重新生成';
    btn.title = '移除这条回复并按当前强度重新生成';
    btn.addEventListener('click', regenerateLast);
    meta.appendChild(btn);
    return btn;
  }

  function addBranchButton(meta, index) {
    const btn = document.createElement('button');
    btn.className = 'branch-btn'; btn.type = 'button'; btn.textContent = '分支';
    btn.title = '从这条回复创建分支会话（保留到这条为止的对话，原会话不变）';
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      branchConversation(state.current?.id, Number.isInteger(index) ? index : undefined);
    });
    meta.appendChild(btn);
    return btn;
  }

  function addWithdrawButton(meta) {
    const btn = document.createElement('button');
    btn.className = 'withdraw-btn'; btn.type = 'button'; btn.textContent = '撤回';
    btn.title = '撤回本轮消息（拒答或发错时用）：移除这条回复与对应用户消息，并把用户消息恢复到输入框';
    btn.addEventListener('click', (event) => { event.stopPropagation(); withdrawLastTurn(); });
    meta.appendChild(btn);
    return btn;
  }

  function addCopyButton(meta, getText) {
    const btn = document.createElement('button'); btn.className = 'msg-copy-btn'; btn.type = 'button'; btn.textContent = '复制'; btn.title = '复制全文';
    btn.addEventListener('click', async (event) => {
      event.stopPropagation();
      const ok = await copyText(typeof getText === 'function' ? getText() : getText);
      btn.textContent = ok ? '已复制' : '复制失败';
      setTimeout(() => { btn.textContent = '复制'; }, 1200);
    });
    meta.appendChild(btn);
    return btn;
  }

  function addUsageBadge(meta, usage) {
    if (!usage || typeof usage !== 'object') return;
    const prompt = Number(usage.prompt_tokens || 0); const completion = Number(usage.completion_tokens || 0);
    const total = Number(usage.total_tokens || (prompt + completion));
    if (!Number.isFinite(total) || total <= 0) return;
    const span = document.createElement('span'); span.className = 'meta-badge usage-badge'; span.textContent = 'tokens ' + total;
    span.title = 'prompt ' + prompt + ' / completion ' + completion;
    meta.appendChild(span);
  }

  async function editUserMessage(index) {
    if (state.busy) { showToast('请先等待当前回复或点“停止”', true); return; }
    if (!state.current?.id) { showToast('当前没有会话', true); return; }
    if (!window.confirm('编辑这条消息会移除它和之后的消息，确定？')) return;
    try {
      const result = await api.truncateConversation({ conversationId: state.current.id, upToIndex: index });
      const conv = result.conversation; state.current = conv; state.convCache[conv.id] = conv;
      await refreshConversations(); renderConversation(conv); updateTopbar(); setView('chat');
      const removed = result.removedUser || {};
      els.input.value = messageText(removed.content);
      state.pendingImages = messageImages(removed.content); state.pendingFiles = messageFiles(removed.content); renderPendingImages(); renderPendingFiles(); autoGrow(); els.input.focus();
      if (state.canvas) renderCanvas().catch(() => {});
      showToast('已移除后续消息，可编辑后重新发送');
    } catch (error) { showToast('编辑失败：' + String(error?.message || error), true); }
  }

  async function renameCurrentConversation() {
    if (!state.current?.id) { showToast('当前没有会话', true); return; }
    const next = window.prompt('重命名会话', state.current.title || '新对话');
    if (next === null) return;
    const title = next.trim();
    if (!title) { showToast('标题不能为空', true); return; }
    try {
      const conv = await api.renameConversation({ conversationId: state.current.id, title });
      state.current = conv; state.convCache[conv.id] = conv;
      await refreshConversations(); updateTopbar(); renderSidebar();
      if (state.canvas) renderCanvas().catch(() => {});
      showToast('已重命名');
    } catch (error) { showToast('重命名失败：' + String(error?.message || error), true); }
  }

  async function exportCurrentConversation() {
    if (!state.current?.id) { showToast('当前没有会话', true); return; }
    const fmt = window.prompt('导出格式：json 或 md', 'json');
    if (fmt === null) return;
    try {
      const r = await api.exportConversation({ conversationId: state.current.id, format: String(fmt || 'json').trim().toLowerCase() });
      if (r?.ok) showToast('已导出：' + r.filePath); else if (!r?.canceled) showToast('导出失败', true);
    } catch (error) { showToast('导出失败：' + String(error?.message || error), true); }
  }

  async function importConversation() {
    try {
      const r = await api.importConversation();
      if (!r?.ok) { if (!r?.canceled) showToast('导入失败', true); return; }
      const conv = r.conversation; state.current = conv; state.convCache[conv.id] = conv;
      await refreshConversations(); renderConversation(conv); updateTopbar(); setView('chat');
      if (state.canvas) renderCanvas().catch(() => {});
      showToast('已导入会话');
    } catch (error) { showToast('导入失败：' + String(error?.message || error), true); }
  }

  async function fetchModelList() {
    if (!els.fetchModels) return;
    els.fetchModels.disabled = true; els.fetchModels.textContent = '拉取中…';
    try {
      const r = await api.listModels({ url: els.setUrl.value.trim(), apiKey: els.setKey.value.trim() });
      if (!r?.ok) { showToast(r?.message || '拉取模型失败', true); return; }
      els.modelList.innerHTML = '';
      for (const id of r.models || []) { const opt = document.createElement('option'); opt.value = id; els.modelList.appendChild(opt); }
      showToast('已拉取 ' + (r.models || []).length + ' 个模型，可在模型名输入框选择');
    } catch (error) { showToast('拉取模型失败：' + String(error?.message || error), true); }
    finally { els.fetchModels.disabled = false; els.fetchModels.textContent = '拉取模型'; }
  }

  async function withdrawLastTurn() {
    if (state.busy) { showToast('请先等待当前回复或点“停止”', true); return; }
    if (!state.current?.id) { showToast('当前没有可撤回的会话', true); return; }
    try {
      const result = await api.withdrawConversation({ conversationId: state.current.id });
      if (!result?.conversation) throw new Error('撤回失败');
      const conv = result.conversation;
      state.current = conv;
      state.convCache[conv.id] = conv;
      await refreshConversations();
      renderConversation(conv);
      if (state.canvas) renderCanvas().catch(() => {});
      updateTopbar();
      setView('chat');
      const text = messageText(result.removedUser?.content);
      state.pendingImages = messageImages(result.removedUser?.content);
      state.pendingFiles = messageFiles(result.removedUser?.content);
      renderPendingImages(); renderPendingFiles();
      if (text) { els.input.value = text; autoGrow(); saveDraft(); }
      els.input.focus();
      showToast(result.removedAssistant ? '已撤回本轮，可修改后重新发送' : '已撤回上一条用户消息');
    } catch (error) {
      showToast('撤回失败：' + String(error?.message || error), true);
    }
  }

  function appendMessage(message, options = {}) {
    const inner = ensureInner();
    const row = document.createElement('div');
    row.className = 'message ' + (message.role === 'user' ? 'user' : 'assistant');
    if (message.role === 'user') {
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      const text = messageText(message.content);
      if (text) {
        const textEl = document.createElement('div');
        textEl.className = 'bubble-text';
        textEl.textContent = text;
        bubble.appendChild(textEl);
      }
      const images = messageImages(message.content);
      if (images.length) {
        const imageWrap = document.createElement('div');
        imageWrap.className = 'bubble-images';
        for (const url of images) {
          const img = document.createElement('img');
          img.className = 'bubble-image';
          img.src = url;
          img.alt = '用户图片';
          img.addEventListener('click', () => openLightbox(url));
          imageWrap.appendChild(img);
        }
        bubble.appendChild(imageWrap);
      }
      const files = messageFiles(message.content);
      for (const file of files) { const chip = document.createElement('div'); chip.className = 'file-chip'; chip.textContent = '📄 ' + file.name; bubble.appendChild(chip); }
      if (message.ts) { const timeEl = document.createElement('span'); timeEl.className = 'msg-time'; timeEl.textContent = formatTime(message.ts); bubble.appendChild(timeEl); }
      const copyBtn = document.createElement('button'); copyBtn.className = 'msg-copy-btn'; copyBtn.type = 'button'; copyBtn.textContent = '复制'; copyBtn.title = '复制用户消息';
      copyBtn.addEventListener('click', async () => { const ok = await copyText(messageText(message.content)); copyBtn.textContent = ok ? '已复制' : '复制失败'; setTimeout(() => { copyBtn.textContent = '复制'; }, 1200); });
      row.appendChild(copyBtn);
      if (Number.isInteger(options.index)) {
        const editBtn = document.createElement('button'); editBtn.className = 'edit-user-btn'; editBtn.type = 'button'; editBtn.textContent = '编辑'; editBtn.title = '编辑并重发这条消息（移除它和之后的消息）';
        editBtn.addEventListener('click', () => editUserMessage(options.index));
        row.appendChild(editBtn);
      }
      row.appendChild(bubble);
      inner.appendChild(row);
      scrollBottom();
      return { row, body: null };
    }
    const wrap = document.createElement('div');
    wrap.className = 'assistant-wrap';
    const meta = document.createElement('div');
    meta.className = 'assistant-meta';
    const name = document.createElement('span'); name.className = 'name'; name.textContent = '初九'; meta.appendChild(name);
    if (message.ts) { const timeEl = document.createElement('span'); timeEl.className = 'msg-time'; timeEl.textContent = formatTime(message.ts); meta.appendChild(timeEl); }
    const badgeText = modeName(message.meta?.modeId || state.current?.modeId || els.modeSelect.value);
    const badge = document.createElement('span'); badge.className = 'meta-badge'; badge.textContent = badgeText; meta.appendChild(badge);
    if (message.meta?.attempts > 1) { const retryBadge = document.createElement('span'); retryBadge.className = 'meta-badge'; retryBadge.textContent = '重试 ' + (message.meta.attempts - 1) + ' 次'; meta.appendChild(retryBadge); }
    if (message.meta?.finishReason === 'stopped' || message.meta?.stopped) { const badge = document.createElement('span'); badge.className = 'meta-badge'; badge.textContent = '已停止'; meta.appendChild(badge); }
    if (message.meta?.refused) { const refusalBadge = document.createElement('span'); refusalBadge.className = 'meta-badge refusal'; refusalBadge.textContent = '拒答'; meta.appendChild(refusalBadge); }
    if (message.meta?.usage) addUsageBadge(meta, message.meta.usage);
    addCopyButton(meta, () => messageText(message.content) || String(message.content || ''));
    if (options.regenerate) addRegenerateButton(meta);
    if (options.withdraw) addWithdrawButton(meta);
    if (Number.isInteger(options.branchIndex)) addBranchButton(meta, options.branchIndex);
    const body = document.createElement('div');
    body.className = 'assistant-body';
    if (message.content) renderRichText(body, message.content); else body.textContent = '（没有正文）';
    wrap.append(meta, body);
    row.appendChild(wrap);
    inner.appendChild(row);
    scrollBottom();
    return { row, body, meta };
  }

  function renderConversation(conv) {
    els.messages.innerHTML = '';
    els.convTitle.textContent = conv.title || '新对话';
    if (conv.modeId && (state.app?.modes || []).some((m) => m.id === conv.modeId)) els.modeSelect.value = conv.modeId;
    if (!conv.messages?.length) { renderWelcome(); updateTopbar(); return; }
    const msgs = conv.messages;
    for (let i = 0; i < msgs.length; i += 1) appendMessage(msgs[i], { index: i, regenerate: i === msgs.length - 1 && msgs[i].role === 'assistant', withdraw: i === msgs.length - 1 && msgs[i].role === 'assistant', branchIndex: msgs[i].role === 'assistant' ? i : undefined });
    updateTopbar();
    scrollBottom();
  }

  function createStreamingPlaceholder() {
    const inner = ensureInner();
    const row = document.createElement('div');
    row.className = 'message assistant';
    const wrap = document.createElement('div');
    wrap.className = 'assistant-wrap';
    const meta = document.createElement('div');
    meta.className = 'assistant-meta';
    const name = document.createElement('span'); name.className = 'name'; name.textContent = '初九'; meta.appendChild(name);
    const badge = document.createElement('span'); badge.className = 'meta-badge'; badge.textContent = modeName(state.current?.modeId || els.modeSelect.value); meta.appendChild(badge);
    const body = document.createElement('div');
    body.className = 'assistant-body streaming';
    body.innerHTML = '<div class="typing-dots"><span></span><span></span><span></span></div>';
    wrap.append(meta, body);
    row.appendChild(wrap);
    inner.appendChild(row);
    state.streaming = { row, wrap, meta, body, details: null, reasoningText: null, text: '', reasoning: '', renderTimer: null };
    scrollBottom();
  }

  function ensureReasoningDetails() {
    if (!state.streaming) return null;
    if (state.streaming.details) return state.streaming.details;
    const details = document.createElement('details');
    details.className = 'reasoning';
    const summary = document.createElement('summary'); summary.textContent = '思考过程';
    const pre = document.createElement('pre');
    details.append(summary, pre);
    state.streaming.wrap.insertBefore(details, state.streaming.body);
    state.streaming.details = details;
    state.streaming.reasoningText = pre;
    return details;
  }

  function resetStreamingForRetry() {
    const s = state.streaming;
    if (!s) return;
    s.text = ''; s.reasoning = '';
    if (s.renderTimer) { clearTimeout(s.renderTimer); s.renderTimer = null; }
    s.body.classList.remove('error-body');
    s.body.classList.add('streaming');
    s.body.innerHTML = '<div class="typing-dots"><span></span><span></span><span></span></div>';
    if (s.details) { s.details.remove(); s.details = null; s.reasoningText = null; }
  }

  function appendStreamingDelta(ev) {
    const s = state.streaming;
    if (!s) return;
    if (ev.channel === 'reasoning') {
      s.reasoning += String(ev.text || '');
      ensureReasoningDetails();
      if (s.reasoningText) s.reasoningText.textContent = s.reasoning;
    } else if (ev.channel === 'text') {
      s.text += String(ev.text || '');
      s.body.classList.add('streaming');
      if (!s.renderTimer) s.renderTimer = setTimeout(() => { s.renderTimer = null; if (state.streaming === s) renderRichText(s.body, s.text); }, 50);
    }
    scrollBottom();
  }

  function finishStreaming(ev) {
    const s = state.streaming;
    if (!s) return;
    const message = ev.message || {};
    if (s.renderTimer) { clearTimeout(s.renderTimer); s.renderTimer = null; }
    s.text = typeof message.content === 'string' ? message.content : s.text;
    s.body.classList.remove('streaming', 'error-body');
    renderRichText(s.body, s.text || '（没有正文）');
    if (s.text) {
      // Re-render plain text if it is shorter than buffer; streaming already showed it.
    }
    const attempts = message.meta?.attempts || 1;
    if (attempts > 1) { const badge = document.createElement('span'); badge.className = 'meta-badge'; badge.textContent = '重试 ' + (attempts - 1) + ' 次'; s.meta.appendChild(badge); }
    if (message.meta?.finishReason === 'stopped' || message.meta?.stopped) { const badge = document.createElement('span'); badge.className = 'meta-badge'; badge.textContent = '已停止'; s.meta.appendChild(badge); }
    if (message.meta?.refused) { const refusalBadge = document.createElement('span'); refusalBadge.className = 'meta-badge refusal'; refusalBadge.textContent = '拒答'; s.meta.appendChild(refusalBadge); }
    if (message.meta?.usage) addUsageBadge(s.meta, message.meta.usage);
    if (message.ts && !s.meta.querySelector('.msg-time')) { const timeEl = document.createElement('span'); timeEl.className = 'msg-time'; timeEl.textContent = formatTime(message.ts); s.meta.appendChild(timeEl); }
    if (!s.meta.querySelector('.msg-copy-btn')) addCopyButton(s.meta, () => s.text);
    if (!s.meta.querySelector('.regen-btn')) addRegenerateButton(s.meta);
    if (state.current && !s.meta.querySelector('.withdraw-btn')) addWithdrawButton(s.meta);
    if (state.current && !s.meta.querySelector('.branch-btn')) addBranchButton(s.meta, Array.isArray(state.current.messages) ? state.current.messages.length : undefined);
    state.streaming = null;
  }

  function setComposerBusy(busy) {
    els.send.textContent = busy ? '停止' : '发送';
    els.send.classList.toggle('stop', busy);
    els.send.disabled = false;
  }

  function autoGrow() {
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(190, Math.max(24, els.input.scrollHeight)) + 'px';
  }

  async function regenerateLast() {
    if (state.busy) { showToast('请先等待当前回复或点“停止”', true); return; }
    if (!state.current?.id) { showToast('当前没有会话', true); return; }
    const msgs = state.current.messages || [];
    const last = msgs[msgs.length - 1];
    if (!last || last.role !== 'assistant') { showToast('当前没有可重新生成的回复', true); return; }
    if (!state.app?.settings?.configured) { showToast('请先在设置里配置 Provider URL 与模型', true); openSettings(); return; }
    const assistantRows = els.messages.querySelectorAll('.message.assistant');
    if (assistantRows.length) assistantRows[assistantRows.length - 1].remove();
    msgs.pop();
    createStreamingPlaceholder();
    state.busy = true;
    state.activeRequest = null;
    setComposerBusy(true);
    showStatus('正在重新生成…');
    scrollBottom();
    updateTopbar();
    try {
      const res = await api.regenerate({ conversationId: state.current.id, modeId: state.current.modeId || els.modeSelect.value });
      state.activeRequest = res.requestId;
      if (res.conversation) { state.current = res.conversation; updateTopbar(); }
    } catch (error) {
      showStreamError(String(error?.message || error));
      state.busy = false; state.activeRequest = null; setComposerBusy(false); hideStatusLater(2500);
      await refreshConversations();
    }
  }

  async function sendCurrent() {
    if (state.busy) return;
    const text = els.input.value.trim();
    const images = state.pendingImages.slice();
    const files = state.pendingFiles.slice();
    if (!text && !images.length && !files.length) return;
    if (!state.app?.settings?.configured) { showToast('请先在设置里配置 Provider URL 与模型', true); openSettings(); return; }
    if (!state.current) { state.current = await api.newConversation(els.modeSelect.value); await refreshConversations(); }
    const modeId = els.modeSelect.value || state.current.modeId || 'strong';
    const content = (images.length || files.length)
      ? [...(text ? [{ type: 'text', text }] : []), ...images.map((url) => ({ type: 'image_url', image_url: { url } })), ...files.map((file) => ({ type: 'text', text: '\n\n[附件: ' + file.name + ']\n' + file.text, attachment: true, name: file.name, fileText: file.text }))]
      : text;
    removeWelcome();
    for (const btn of els.messages.querySelectorAll('.regen-btn')) btn.remove();
    state.current.modeId = modeId;
    state.current.messages = state.current.messages || [];
    const userTs = Date.now();
    state.current.messages.push({ role: 'user', content, ts: userTs });
    if (!state.current.title || state.current.title === '新对话') state.current.title = (text || (images.length ? '图片消息' : '附件消息')).replace(/\s+/g, ' ').slice(0, 28) || '图片消息';
    appendMessage({ role: 'user', content, ts: userTs }, { index: state.current.messages.length - 1 });
    createStreamingPlaceholder();
    els.input.value = '';
    clearDraft(state.current?.id);
    state.pendingImages = [];
    state.pendingFiles = [];
    renderPendingImages();
    renderPendingFiles();
    autoGrow();
    state.busy = true;
    state.activeRequest = null;
    setComposerBusy(true);
    showStatus('正在连接模型…');
    scrollBottom();
    updateTopbar();
    renderSidebar();
    els.input.focus();
    try {
      const res = await api.sendMessage({ conversationId: state.current.id, text, images, files: files.map((file) => ({ name: file.name, text: file.text })), modeId, workspaceId: state.workspaceId });
      state.activeRequest = res.requestId;
      if (res.conversation) { state.current = res.conversation; updateTopbar(); }
    } catch (error) {
      showStreamError(String(error?.message || error));
      state.busy = false; state.activeRequest = null; setComposerBusy(false); hideStatusLater(2500);
      await refreshConversations();
    }
  }

  function showStreamError(message) {
    const s = state.streaming;
    if (s) {
      s.body.classList.remove('streaming');
      s.body.classList.add('error-body');
      s.body.innerHTML = '';
      const div = document.createElement('div'); div.className = 'plain'; div.textContent = '请求失败：' + message; s.body.appendChild(div);
      state.streaming = null;
    } else {
      showToast('请求失败：' + message, true);
    }
    showStatus('请求失败：' + message, 'retry');
  }

  function handleEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    if (state.activeRequest && ev.requestId && ev.requestId !== state.activeRequest) return;
    switch (ev.type) {
      case 'started':
        state.activeRequest = ev.requestId || state.activeRequest;
        if (ev.title) { els.convTitle.textContent = ev.title; if (state.current) state.current.title = ev.title; }
        break;
      case 'status':
        if (ev.status === 'requesting') showStatus(ev.attempt ? '正在进行第 ' + (ev.attempt + 1) + ' 次尝试…' : '正在连接模型…');
        else if (ev.status === 'retry-request') showStatus('正在重试 ' + ev.attempt + '/' + ev.maxRetries + '…', 'retry');
        break;
      case 'retry':
        resetStreamingForRetry();
        showStatus('检测到拒答，第 ' + ev.attempt + '/' + ev.maxRetries + ' 次重试（' + (STAGE_LABEL[ev.stage] || ev.stage || '提示重试') + '）', 'retry');
        break;
      case 'tool':
        if (ev.status === 'running') showStatus('正在调用工具：' + (ev.name || '') + '…');
        else if (ev.status === 'done') showStatus('工具完成：' + (ev.name || ''));
        break;
      case 'delta':
        appendStreamingDelta(ev);
        break;
      case 'done':
        finishStreaming(ev);
        if (state.current && state.current.id === ev.conversationId && ev.message) {
          state.current.messages = state.current.messages || [];
          const lastMsg = state.current.messages[state.current.messages.length - 1];
          if (!lastMsg || lastMsg.role !== 'assistant') state.current.messages.push({ role: 'assistant', content: ev.message.content, meta: ev.message.meta });
        }
        state.busy = false; state.activeRequest = null; setComposerBusy(false);
        showStatus(ev.message?.meta?.finishReason === 'stopped' ? '已停止生成' : '已完成', ev.message?.meta?.finishReason === 'stopped' ? 'retry' : '');
        hideStatusLater(1200);
        refreshConversations().then(() => {
          const item = state.conversations.find((c) => c.id === ev.conversationId);
          if (item && state.current && state.current.id === ev.conversationId) {
            state.current.title = item.title; state.current.updatedAt = item.updatedAt;
          }
          renderSidebar(); updateTopbar();
          if (state.current && state.current.id === ev.conversationId) state.convCache[state.current.id] = state.current;
          if (state.view === 'canvas') renderCanvas().catch(() => {});
        }).catch(() => {});
        break;
      case 'stopped':
        if (state.streaming) {
          state.streaming.body.classList.remove('streaming');
          if (!state.streaming.text) state.streaming.body.textContent = '（已停止）';
          state.streaming = null;
        }
        state.busy = false; state.activeRequest = null; setComposerBusy(false);
        showStatus('已停止生成', 'retry'); hideStatusLater(1200);
        break;
      case 'error':
        showStreamError(ev.message || '未知错误');
        state.busy = false; state.activeRequest = null; setComposerBusy(false); hideStatusLater(3000);
        refreshConversations().catch(() => {});
        break;
      default: break;
    }
  }

  async function stopGeneration() {
    try { await api.stopRequest(state.activeRequest || '*'); } catch (error) { showToast(String(error?.message || error), true); }
  }

  function applyPromptMask() {
    if (!els.pmText || !els.pmToggleMask) return;
    els.pmText.classList.toggle('masked', !!state.promptMasked);
    els.pmToggleMask.textContent = state.promptMasked ? '显示' : '隐藏';
  }
  async function openPromptPanel() {
    const s = state.app?.settings || {};
    els.pmMode.value = s.promptOverrideMode || 'off';
    els.pmText.value = s.customSystemPrompt || '';
    els.pmPreset.value = '';
    state.promptMasked = Boolean((s.customSystemPrompt || '').trim());
    applyPromptMask();
    if (!state.promptPresets) {
      try { state.promptPresets = await api.listPrompts(); } catch { state.promptPresets = {}; }
    }
    els.promptModal.classList.remove('hidden');
  }
  function closePromptPanel() { els.promptModal?.classList.add('hidden'); }
  async function clearPromptPanel() {
    els.pmText.value = '';
    els.pmMode.value = 'off';
    els.pmPreset.value = '';
    state.promptMasked = false;
    applyPromptMask();
    await savePromptPanel();
  }
  async function savePromptPanel() {
    const customSystemPrompt = els.pmText.value;
    const promptOverrideMode = els.pmMode.value;
    if (promptOverrideMode !== 'off' && !customSystemPrompt.trim()) { showToast('自定义提示词为空；可把用法改为“只用内置主核”', true); return; }
    els.pmSave.disabled = true;
    try {
      const next = await api.saveSettings({ customSystemPrompt, promptOverrideMode });
      state.app = next;
      closePromptPanel();
      showToast('提示词已保存并生效');
    } catch (error) { showToast('保存失败：' + String(error?.message || error), true); }
    finally { els.pmSave.disabled = false; }
  }

  function openSettings() {
    const s = state.app?.settings || {};
    els.setUrl.value = s.url || '';
    els.setModel.value = s.model || '';
    els.setKey.value = '';
    els.setKey.placeholder = s.hasKey ? '已保存（留空保持不变）' : '输入 API Key（只在主进程加密保存）';
    els.setHasKey.checked = !!s.hasKey;
    els.keyStatus.textContent = s.hasKey ? (s.envOverride ? '已由环境变量提供' : '已加密保存') : '未保存 Key';
    els.setThink.checked = s.disableThinking !== false;
    const hasCustomPrompt = Boolean((s.customSystemPrompt || '').trim());
    const promptModeLabel = s.promptOverrideMode === 'replace' ? '替换内置' : (s.promptOverrideMode === 'append' ? '追加到内置' : '未启用');
    els.promptConfigStatus.textContent = hasCustomPrompt ? ('已配置（' + promptModeLabel + '，safeStorage 加密）') : '未配置';
    els.promptConfigStatus.className = 'prompt-config-status' + (hasCustomPrompt ? ' configured' : '');
    els.setTopP.value = s.topP === null || s.topP === undefined ? '' : s.topP;
    els.setFreqPenalty.value = s.frequencyPenalty === null || s.frequencyPenalty === undefined ? '' : s.frequencyPenalty;
    els.setPresPenalty.value = s.presencePenalty === null || s.presencePenalty === undefined ? '' : s.presencePenalty;
    els.setTemp.value = s.temperature === null || s.temperature === undefined ? '' : s.temperature;
    els.setMaxTokens.value = s.maxTokens || '';
    els.setVision.checked = s.visionCapable !== false;
    els.setTools.checked = s.toolsEnabled !== false;
    if (els.modelList) els.modelList.innerHTML = '';
    els.setTimeout.value = s.timeoutMs || 120000;
    els.setMode.value = s.modeId || 'strong';
    els.testResult.textContent = '';
    els.testResult.className = 'test-result';
    renderPluginsList();
    els.modal.classList.remove('hidden');
    setTimeout(() => els.setUrl.focus(), 20);
  }

  function closeSettings() { els.modal.classList.add('hidden'); }

  function renderPluginsList() {
    els.pluginList.innerHTML = '';
    for (const plugin of state.app?.plugins || []) {
      const row = document.createElement('div'); row.className = 'plugin-row';
      const check = document.createElement('input'); check.type = 'checkbox'; check.checked = !!plugin.active; check.disabled = !!plugin.required || !!plugin.error;
      const info = document.createElement('div'); info.className = 'plugin-info';
      const nameLine = document.createElement('div'); nameLine.className = 'plugin-name-line';
      const name = document.createElement('span'); name.textContent = plugin.name || plugin.id; nameLine.appendChild(name);
      const tag = document.createElement('span'); tag.className = 'plugin-tag'; tag.textContent = plugin.source === 'builtin' ? '内置' : '用户'; nameLine.appendChild(tag);
      if (plugin.required) { const req = document.createElement('span'); req.className = 'plugin-tag'; req.textContent = '核心'; nameLine.appendChild(req); }
      info.appendChild(nameLine);
      if (plugin.description) { const desc = document.createElement('div'); desc.className = 'plugin-desc'; desc.textContent = plugin.description; info.appendChild(desc); }
      if (plugin.error) { const err = document.createElement('div'); err.className = 'plugin-error'; err.textContent = plugin.error; info.appendChild(err); }
      check.addEventListener('change', async () => {
        check.disabled = true;
        try {
          const next = await api.setPluginEnabled(plugin.id, check.checked);
          state.app = next;
          renderModes(state.current?.modeId || els.modeSelect.value);
          renderPluginsList(); updateTopbar();
          showToast('插件已' + (check.checked ? '启用' : '停用'));
        } catch (error) { check.checked = !check.checked; showToast(String(error?.message || error), true); }
        finally { check.disabled = !!plugin.required || !!plugin.error; }
      });
      row.append(check, info);
      els.pluginList.appendChild(row);
    }
  }

  function collectSettingsPatch() {
    const nullableNumber = (value) => {
      const text = String(value ?? '').trim();
      if (text === '') return null;
      const n = Number(text);
      return Number.isFinite(n) ? n : null;
    };
    const patch = {
      url: els.setUrl.value.trim(), model: els.setModel.value.trim(), disableThinking: els.setThink.checked,
      timeoutMs: Number(els.setTimeout.value) || 120000, modeId: els.setMode.value,
      topP: nullableNumber(els.setTopP.value),
      temperature: nullableNumber(els.setTemp.value),
      maxTokens: Number(els.setMaxTokens.value) || 0,
      visionCapable: els.setVision.checked,
      toolsEnabled: els.setTools.checked,
      frequencyPenalty: nullableNumber(els.setFreqPenalty.value),
      presencePenalty: nullableNumber(els.setPresPenalty.value),
    };
    if (els.setKey.value.trim()) patch.apiKey = els.setKey.value.trim();
    return patch;
  }

  async function saveSettingsFromModal() {
    const patch = collectSettingsPatch();
    if (patch.url) { try { const u = new URL(patch.url); if (!['http:', 'https:'].includes(u.protocol)) throw new Error('protocol'); } catch { showToast('URL 需为 http(s) 地址', true); return; } }
    els.saveSettings.disabled = true;
    try {
      const next = await api.saveSettings(patch);
      state.app = next;
      renderModes(state.current?.modeId || els.modeSelect.value);
      updateTopbar();
      closeSettings();
      showToast('设置已保存');
    } catch (error) { showToast(String(error?.message || error), true); }
    finally { els.saveSettings.disabled = false; }
  }

  async function testConnectionFromModal() {
    els.testBtn.disabled = true; els.testBtn.textContent = '测试中…';
    els.testResult.textContent = ''; els.testResult.className = 'test-result';
    try {
      const result = await api.testConnection(collectSettingsPatch());
      els.testResult.textContent = result.message;
      els.testResult.className = 'test-result ' + (result.ok ? 'ok' : 'err');
    } catch (error) { els.testResult.textContent = String(error?.message || error); els.testResult.className = 'test-result err'; }
    finally { els.testBtn.disabled = false; els.testBtn.textContent = '测试连接'; }
  }

  // ── Infinite canvas (core-layer workspaces only) ─────────────────────────
  function randId(prefix) { return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7); }
  function makeEl(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function nextCanvasPosition() {
    const count = state.canvas?.nodes?.length || 0;
    return { x: 80 + (count % 3) * 480, y: 70 + Math.floor(count / 3) * 360 };
  }
  function scheduleCanvasSave() {
    clearTimeout(state.canvasSaveTimer);
    state.canvasSaveTimer = setTimeout(() => { saveCanvasNow().catch(() => {}); }, 220);
  }
  async function saveCanvasNow() {
    if (!state.canvas) return;
    try {
      const saved = await api.canvas.save(state.workspaceId, state.canvas);
      if (saved) state.canvas.updatedAt = saved.updatedAt;
    } catch { /* canvas save must not break chat */ }
  }
  async function loadCanvas(workspaceId) {
    let canvas = null;
    try { canvas = await api.canvas.load(workspaceId); } catch { canvas = null; }
    state.canvas = canvas || { version: 1, workspaceId, workspaceName: workspaceName(workspaceId), camera: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [] };
    if (!state.canvas.camera) state.canvas.camera = { x: 0, y: 0, zoom: 1 };
    state.canvasSelected = null;
    let changed = false;
    for (const conv of state.conversations) {
      if (!state.canvas.nodes.some((n) => n.type === 'chat' && n.refId === conv.id)) {
        const pos = nextCanvasPosition();
        state.canvas.nodes.push({ id: randId('chat'), type: 'chat', refId: conv.id, x: pos.x, y: pos.y, w: 420, h: 280, z: state.canvas.nodes.length, collapsed: false });
        changed = true;
      }
    }
    if (changed) scheduleCanvasSave();
    await renderCanvas();
  }
  async function ensureCanvasData() {
    if (!state.canvas) return;
    for (const node of state.canvas.nodes) {
      if (node.type === 'chat' && !state.convCache[node.refId]) {
        try { const c = await api.loadConversation(node.refId); if (c) state.convCache[node.refId] = c; } catch { /* ignore */ }
      }
      if (node.type === 'memory' && !state.memoryCache[node.refId]) {
        try { const m = await api.memory.get(node.refId); if (m) state.memoryCache[node.refId] = m; } catch { /* ignore */ }
      }
    }
    if (state.canvas.nodes.some((n) => n.type === 'experience')) {
      try { state.evoCache = await api.evolution.list(''); } catch { /* ignore */ }
    }
  }
  function selectNode(id) {
    state.canvasSelected = id;
    for (const el of els.canvasNodes.children) el.classList.toggle('selected', el.dataset.id === id);
  }
  function renderEdges() {
    if (!state.canvas) return;
    els.canvasEdges.innerHTML = '';
    const ns = new Map(state.canvas.nodes.map((n) => [n.id, n]));
    for (const edge of state.canvas.edges || []) {
      const a = ns.get(edge.from); const b = ns.get(edge.to);
      if (!a || !b) continue;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', a.x + a.w); line.setAttribute('y1', a.y + a.h / 2);
      line.setAttribute('x2', b.x); line.setAttribute('y2', b.y + b.h / 2);
      els.canvasEdges.appendChild(line);
    }
  }
  function createNodeEl(node) {
    const el = makeEl('div', `canvas-node ${node.type}${node.collapsed ? ' collapsed' : ''}${state.canvasSelected === node.id ? ' selected' : ''}`);
    el.dataset.id = node.id;
    el.style.left = node.x + 'px'; el.style.top = node.y + 'px';
    el.style.width = node.w + 'px'; el.style.height = node.h + 'px';
    el.style.zIndex = String(node.z || 0);
    const head = makeEl('div', 'node-head');
    head.append(makeEl('span', 'node-type', { chat: '会话', memory: '记忆', experience: '经验', note: '便签' }[node.type] || node.type));
    let title = node.title || '';
    if (node.type === 'chat') title = state.convCache[node.refId]?.title || '会话';
    else if (node.type === 'memory') title = state.memoryCache[node.refId]?.title || '记忆页';
    else if (node.type === 'experience') title = '经验规则';
    else if (node.type === 'note') title = '便签';
    head.append(makeEl('span', 'node-title', title));
    const collapseBtn = makeEl('button', null, node.collapsed ? '▸' : '▾'); collapseBtn.type = 'button'; collapseBtn.title = '折叠/展开';
    collapseBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleCollapse(node.id); });
    const delBtn = makeEl('button', null, '×'); delBtn.type = 'button'; delBtn.title = '移出画布';
    delBtn.addEventListener('click', (e) => { e.stopPropagation(); removeNode(node.id); });
    head.append(collapseBtn, delBtn);
    const body = makeEl('div', 'node-body');
    if (node.type === 'chat') {
      const conv = state.convCache[node.refId];
      const msgs = conv?.messages || [];
      if (!msgs.length) body.append(makeEl('div', 'summary', '空会话 · 点击“打开对话”开始'));
      else {
        for (const m of msgs.slice(-3)) {
          const text = messagePreview(m.content).replace(/\s+/g, ' ').slice(0, 160);
          body.append(makeEl('div', 'mini ' + m.role, (m.role === 'user' ? '你：' : 'AI：') + text));
        }
      }
    } else if (node.type === 'memory') {
      const page = state.memoryCache[node.refId];
      if (!page) body.append(makeEl('div', 'summary', '记忆页不存在或已删除'));
      else {
        body.append(makeEl('div', 'summary', page.summary || ''));
        if (page.tags?.length) { const tags = makeEl('div', 'tags'); for (const t of page.tags.slice(0, 6)) tags.append(makeEl('span', 'tag', t)); body.append(tags); }
        body.append(makeEl('div', 'mini', String(page.body || '').replace(/\s+/g, ' ').slice(0, 260)));
      }
    } else if (node.type === 'experience') {
      const exp = state.evoCache.find((e) => e.id === node.refId);
      if (!exp) body.append(makeEl('div', 'summary', '经验不存在或已删除'));
      else {
        body.append(makeEl('div', 'lesson', exp.lesson || ''));
        body.append(makeEl('div', 'summary', `${exp.status === 'promoted' ? '已晋升规则' : exp.status === 'candidate' ? '候选' : '已拒绝'} · 命中 ${exp.uses || 0} 次`));
        if (exp.whenTags?.length) { const tags = makeEl('div', 'tags'); for (const t of exp.whenTags.slice(0, 6)) tags.append(makeEl('span', 'tag', t)); body.append(tags); }
      }
    } else if (node.type === 'note') {
      const ta = document.createElement('textarea');
      ta.value = node.text || '';
      ta.placeholder = '写点什么…';
      ta.addEventListener('input', () => { node.text = ta.value; scheduleCanvasSave(); });
      body.append(ta);
    }
    const foot = makeEl('div', 'node-foot');
    if (node.type === 'chat') {
      const openBtn = makeEl('button', null, '打开对话'); openBtn.type = 'button';
      openBtn.addEventListener('click', (e) => { e.stopPropagation(); openConversation(node.refId).catch(() => {}); });
      const branchBtn = makeEl('button', null, '分支'); branchBtn.type = 'button'; branchBtn.title = '从整个会话创建分支';
      branchBtn.addEventListener('click', (e) => { e.stopPropagation(); branchConversation(node.refId); });
      const delConvBtn = makeEl('button', null, '删除会话'); delConvBtn.type = 'button'; delConvBtn.title = '删除这个会话（不可恢复）';
      delConvBtn.addEventListener('click', (e) => { e.stopPropagation(); requestDeleteConversation(node.refId); });
      foot.append(openBtn, branchBtn, delConvBtn);
    }
    const port = makeEl('div', 'node-port'); port.title = '拖到另一张卡片以连线';
    port.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); startNodeConnect(e, node); });
    const resize = makeEl('div', 'node-resize');
    resize.addEventListener('mousedown', (e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); startNodeResize(e, node, el); });
    el.addEventListener('mousedown', (e) => { if (e.target.closest('button,textarea,input,.node-port,.node-resize')) return; selectNode(node.id); });
    head.addEventListener('mousedown', (e) => { if (e.button !== 0 || e.target.closest('button')) return; startNodeDrag(e, node, el); });
    el.append(head, body, foot, port, resize);
    return el;
  }
  async function renderCanvas() {
    if (!state.canvas) return;
    await ensureCanvasData();
    const cam = state.canvas.camera || { x: 0, y: 0, zoom: 1 };
    els.canvasWorld.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})`;
    els.cvZoom.textContent = Math.round((cam.zoom || 1) * 100) + '%';
    els.cvWorkspaceLabel.textContent = state.canvas.workspaceName || workspaceName(state.workspaceId);
    els.canvasNodes.innerHTML = '';
    const sorted = [...state.canvas.nodes].sort((a, b) => (a.z || 0) - (b.z || 0) || a.id.localeCompare(b.id));
    for (const node of sorted) els.canvasNodes.appendChild(createNodeEl(node));
    els.canvasEmpty.classList.toggle('hidden', state.canvas.nodes.length > 0);
    els.canvasEmptyText.textContent = `${workspaceName(state.workspaceId)} · 还没有卡片`;
    renderEdges();
  }
  function startNodeDrag(event, node, el) {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); selectNode(node.id);
    const start = { x: event.clientX, y: event.clientY, nx: node.x, ny: node.y };
    const move = (e) => {
      const zoom = state.canvas.camera.zoom || 1;
      node.x = Math.round(start.nx + (e.clientX - start.x) / zoom);
      node.y = Math.round(start.ny + (e.clientY - start.y) / zoom);
      el.style.left = node.x + 'px'; el.style.top = node.y + 'px'; renderEdges();
    };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); scheduleCanvasSave(); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }
  function startNodeResize(event, node, el) {
    const start = { x: event.clientX, y: event.clientY, w: node.w, h: node.h };
    const move = (e) => {
      const zoom = state.canvas.camera.zoom || 1;
      node.w = Math.max(180, Math.round(start.w + (e.clientX - start.x) / zoom));
      node.h = Math.max(100, Math.round(start.h + (e.clientY - start.y) / zoom));
      el.style.width = node.w + 'px'; el.style.height = node.h + 'px'; renderEdges();
    };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); scheduleCanvasSave(); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }
  function startNodeConnect(event, source) {
    const rect = els.canvasSurface.getBoundingClientRect();
    const cam = state.canvas.camera || { x: 0, y: 0, zoom: 1 };
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', source.x + source.w); line.setAttribute('y1', source.y + source.h / 2);
    line.setAttribute('x2', source.x + source.w); line.setAttribute('y2', source.y + source.h / 2);
    line.setAttribute('stroke', '#fbbf24'); line.setAttribute('stroke-width', '2'); line.setAttribute('stroke-dasharray', '5 4');
    els.canvasEdges.appendChild(line);
    const move = (e) => {
      const wx = (e.clientX - rect.left - cam.x) / (cam.zoom || 1);
      const wy = (e.clientY - rect.top - cam.y) / (cam.zoom || 1);
      line.setAttribute('x2', wx); line.setAttribute('y2', wy);
    };
    const up = (e) => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
      line.remove();
      const targetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.canvas-node');
      const targetId = targetEl?.dataset?.id;
      if (targetId && targetId !== source.id) addEdge(source.id, targetId);
      else renderEdges();
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  }
  function addEdge(from, to) {
    if (!state.canvas) return;
    if ((state.canvas.edges || []).some((e) => e.from === from && e.to === to)) return;
    state.canvas.edges = state.canvas.edges || [];
    state.canvas.edges.push({ id: randId('edge'), from, to, kind: 'link' });
    renderEdges(); scheduleCanvasSave();
  }
  function addChatNode(refId, opts = {}) {
    if (!state.canvas) return;
    if (state.canvas.nodes.some((n) => n.type === 'chat' && n.refId === refId)) return;
    const pos = opts.x !== undefined ? { x: opts.x, y: opts.y } : nextCanvasPosition();
    state.canvas.nodes.push({ id: randId('chat'), type: 'chat', refId, x: pos.x, y: pos.y, w: 420, h: 280, z: state.canvas.nodes.length, collapsed: false });
    scheduleCanvasSave();
  }
  function addNoteCard() {
    if (!state.canvas) return;
    const pos = nextCanvasPosition();
    const node = { id: randId('note'), type: 'note', text: '', x: pos.x, y: pos.y, w: 280, h: 160, z: state.canvas.nodes.length, collapsed: false };
    state.canvas.nodes.push(node);
    renderCanvas().catch(() => {});
    scheduleCanvasSave();
  }
  async function addMemoryCard() {
    if (!state.canvas) return;
    const pages = await api.memory.list().catch(() => []);
    if (!pages.length) { showToast('暂无记忆页：在聊天里说“记住：…”会自动生成', true); return; }
    const page = pages.find((p) => !state.canvas.nodes.some((n) => n.type === 'memory' && n.refId === p.id)) || pages[0];
    const full = await api.memory.get(page.id).catch(() => null);
    if (!full) { showToast('读取记忆页失败', true); return; }
    state.memoryCache[page.id] = full;
    if (!state.canvas.nodes.some((n) => n.type === 'memory' && n.refId === page.id)) {
      const pos = nextCanvasPosition();
      state.canvas.nodes.push({ id: randId('memcard'), type: 'memory', refId: page.id, x: pos.x, y: pos.y, w: 300, h: 180, z: state.canvas.nodes.length, collapsed: false });
    }
    renderCanvas().catch(() => {});
    scheduleCanvasSave();
  }
  async function addExperienceCard() {
    if (!state.canvas) return;
    const list = await api.evolution.list('').catch(() => []);
    if (!list.length) { showToast('暂无经验：在聊天里说“记住：…”或纠正后会生成', true); return; }
    const exp = list.find((e) => !state.canvas.nodes.some((n) => n.type === 'experience' && n.refId === e.id)) || list[0];
    state.evoCache = list;
    if (!state.canvas.nodes.some((n) => n.type === 'experience' && n.refId === exp.id)) {
      const pos = nextCanvasPosition();
      state.canvas.nodes.push({ id: randId('expcard'), type: 'experience', refId: exp.id, x: pos.x, y: pos.y, w: 320, h: 190, z: state.canvas.nodes.length, collapsed: false });
    }
    renderCanvas().catch(() => {});
    scheduleCanvasSave();
  }
  function removeNode(id) {
    if (!state.canvas) return;
    state.canvas.nodes = state.canvas.nodes.filter((n) => n.id !== id);
    state.canvas.edges = (state.canvas.edges || []).filter((e) => e.from !== id && e.to !== id);
    if (state.canvasSelected === id) state.canvasSelected = null;
    renderCanvas().catch(() => {});
    scheduleCanvasSave();
  }
  function toggleCollapse(id) {
    if (!state.canvas) return;
    const node = state.canvas.nodes.find((n) => n.id === id);
    if (!node) return;
    node.collapsed = !node.collapsed;
    renderCanvas().catch(() => {});
    scheduleCanvasSave();
  }
  function fitCanvas() {
    if (!state.canvas) return;
    const rect = els.canvasSurface.getBoundingClientRect();
    const nodes = state.canvas.nodes;
    if (!nodes.length) { state.canvas.camera = { x: 0, y: 0, zoom: 1 }; renderCanvas().catch(() => {}); scheduleCanvasSave(); return; }
    const minX = Math.min(...nodes.map((n) => n.x)); const minY = Math.min(...nodes.map((n) => n.y));
    const maxX = Math.max(...nodes.map((n) => n.x + n.w)); const maxY = Math.max(...nodes.map((n) => n.y + n.h));
    const zoom = Math.min(1.2, Math.max(0.25, Math.min((rect.width - 100) / Math.max(1, maxX - minX), (rect.height - 100) / Math.max(1, maxY - minY))));
    state.canvas.camera = { zoom, x: 50 - minX * zoom, y: 50 - minY * zoom };
    renderCanvas().catch(() => {}); scheduleCanvasSave();
  }
  async function switchWorkspace(id) {
    if (state.busy) { showToast('请先等待当前回复或点“停止”', true); els.workspaceSelect.value = state.workspaceId; return; }
    if (!(state.workspaces || []).some((w) => w.id === id)) return;
    state.workspaceId = id;
    state.current = null;
    state.convCache = {}; state.memoryCache = {}; state.evoCache = [];
    renderWorkspaceSelect();
    await refreshConversations();
    await loadCanvas(id);
    updateTopbar();
    if (state.view === 'chat') {
      if (state.conversations.length) await openConversation(state.conversations[0].id, { switchView: true });
      else await createNewConversation({ openChat: false });
    }
  }
  function setupCanvasInteractions() {
    els.canvasSurface.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.canvas-node') || e.target.closest('button')) return;
      const start = { x: e.clientX, y: e.clientY, cx: state.canvas.camera.x, cy: state.canvas.camera.y };
      els.canvasSurface.classList.add('dragging');
      const move = (ev) => {
        state.canvas.camera.x = start.cx + (ev.clientX - start.x);
        state.canvas.camera.y = start.cy + (ev.clientY - start.y);
        els.canvasWorld.style.transform = `translate(${state.canvas.camera.x}px, ${state.canvas.camera.y}px) scale(${state.canvas.camera.zoom})`;
      };
      const up = () => {
        document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
        els.canvasSurface.classList.remove('dragging'); scheduleCanvasSave();
      };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
    els.canvasView.addEventListener('wheel', (e) => {
      if (e.target.closest('textarea')) return;
      e.preventDefault();
      if (!state.canvas) return;
      const rect = els.canvasSurface.getBoundingClientRect();
      const oldZoom = state.canvas.camera.zoom || 1;
      const newZoom = Math.min(4, Math.max(0.2, oldZoom * (e.deltaY < 0 ? 1.1 : 0.9)));
      const mx = e.clientX - rect.left; const my = e.clientY - rect.top;
      const wx = (mx - state.canvas.camera.x) / oldZoom; const wy = (my - state.canvas.camera.y) / oldZoom;
      state.canvas.camera.x = mx - wx * newZoom; state.canvas.camera.y = my - wy * newZoom; state.canvas.camera.zoom = newZoom;
      els.canvasWorld.style.transform = `translate(${state.canvas.camera.x}px, ${state.canvas.camera.y}px) scale(${newZoom})`;
      els.cvZoom.textContent = Math.round(newZoom * 100) + '%';
      scheduleCanvasSave();
    }, { passive: false });
    els.cvAddChat.addEventListener('click', () => createNewConversation({ openChat: false }).then(() => { if (state.view === 'canvas') renderCanvas().catch(() => {}); }));
    els.cvEmptyChat.addEventListener('click', () => createNewConversation({ openChat: false }).then(() => { renderCanvas().catch(() => {}); }));
    els.cvAddNote.addEventListener('click', addNoteCard);
    els.cvEmptyNote.addEventListener('click', addNoteCard);
    els.cvAddMemory.addEventListener('click', () => addMemoryCard().catch(() => {}));
    els.cvAddExp.addEventListener('click', () => addExperienceCard().catch(() => {}));
    els.cvFit.addEventListener('click', fitCanvas);
    els.viewCanvas.addEventListener('click', () => setView('canvas'));
    els.viewChat.addEventListener('click', () => setView('chat'));
    els.branchChat.addEventListener('click', () => branchConversation());
    els.deleteCurrent.addEventListener('click', () => requestDeleteConversation(state.current?.id));
    els.withdrawChat.addEventListener('click', () => withdrawLastTurn());
    els.renameChat?.addEventListener('click', renameCurrentConversation);
    els.promptOpen?.addEventListener('click', openPromptPanel);
    els.closePrompt?.addEventListener('click', closePromptPanel);
    els.openPromptFromSettings?.addEventListener('click', () => { closeSettings(); openPromptPanel(); });
    els.pmSave?.addEventListener('click', savePromptPanel);
    els.pmPreset?.addEventListener('change', () => { const key = els.pmPreset.value; if (key && state.promptPresets?.[key]) { els.pmText.value = state.promptPresets[key]; els.pmMode.value = 'replace'; state.promptMasked = false; applyPromptMask(); } });
    els.pmToggleMask?.addEventListener('click', () => { state.promptMasked = !state.promptMasked; applyPromptMask(); });
    els.pmClear?.addEventListener('click', clearPromptPanel);
    els.exportChat?.addEventListener('click', exportCurrentConversation);
    els.importChat?.addEventListener('click', importConversation);
    els.convSearch?.addEventListener('input', () => { state.searchQuery = els.convSearch.value; renderSidebar(); });
    els.fetchModels?.addEventListener('click', fetchModelList);
    els.lightbox?.addEventListener('click', closeLightbox);
    els.themeToggle?.addEventListener('click', () => { document.body.classList.toggle('light'); try { localStorage.setItem('chujiu-theme', document.body.classList.contains('light') ? 'light' : 'dark'); } catch { /* ignore */ } });
    els.workspaceSelect.addEventListener('change', () => switchWorkspace(els.workspaceSelect.value).catch(() => {}));
  }

  els.newChat.addEventListener('click', () => createNewConversation({ openChat: true }));
  els.openSettings.addEventListener('click', openSettings);
  els.noticeSettings.addEventListener('click', openSettings);
  els.closeSettings.addEventListener('click', closeSettings);
  els.saveSettings.addEventListener('click', saveSettingsFromModal);
  els.testBtn.addEventListener('click', testConnectionFromModal);
  els.modal.addEventListener('click', (event) => { if (event.target === els.modal) closeSettings(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { if (els.lightbox && !els.lightbox.classList.contains('hidden')) closeLightbox(); else if (els.promptModal && !els.promptModal.classList.contains('hidden')) closePromptPanel(); else if (!els.modal.classList.contains('hidden')) closeSettings(); } });
  els.modeSelect.addEventListener('change', async () => {
    if (state.current) state.current.modeId = els.modeSelect.value;
    els.modeBadge.textContent = modeName(els.modeSelect.value);
    try { state.app = await api.saveSettings({ modeId: els.modeSelect.value }); } catch { /* non fatal */ }
  });
  els.input.addEventListener('input', () => { autoGrow(); saveDraft(); });
  if (els.attachImage && els.imageInput) {
    els.attachImage.addEventListener('click', () => els.imageInput.click());
    els.imageInput.addEventListener('change', () => { addImageFiles(els.imageInput.files); els.imageInput.value = ''; });
  }
  if (els.attachFile && els.fileInput) {
    els.attachFile.addEventListener('click', () => els.fileInput.click());
    els.fileInput.addEventListener('change', () => { addFiles(els.fileInput.files); els.fileInput.value = ''; });
  }
  els.input.addEventListener('paste', (event) => {
    const items = Array.from(event.clipboardData?.items || []);
    const files = items.filter((it) => it.kind === 'file' && String(it.type || '').startsWith('image/')).map((it) => it.getAsFile()).filter(Boolean);
    if (files.length) { event.preventDefault(); addImageFiles(files); }
  });
  if (els.composer) {
    els.composer.addEventListener('dragover', (event) => { if (event.dataTransfer?.types?.includes('Files')) event.preventDefault(); });
    els.composer.addEventListener('drop', (event) => {
      const all = Array.from(event.dataTransfer?.files || []);
      const images = all.filter((f) => String(f.type || '').startsWith('image/'));
      const others = all.filter((f) => !String(f.type || '').startsWith('image/'));
      if (images.length || others.length) { event.preventDefault(); if (images.length) addImageFiles(images); if (others.length) addFiles(others); }
    });
  }
  renderPendingImages();
  renderPendingFiles();
  els.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); if (!state.busy) sendCurrent(); }
  });
  els.send.addEventListener('click', () => { if (state.busy) stopGeneration(); else sendCurrent(); });
  api.onEvent(handleEvent);
  setupCanvasInteractions();

  async function init() {
    try {
      try { if (localStorage.getItem('chujiu-theme') === 'light') document.body.classList.add('light'); } catch { /* ignore */ }
      state.app = await api.getState();
      state.workspaces = state.app.workspaces || [];
      state.workspaceId = state.workspaces.some((w) => w.id === 'assistant') ? 'assistant' : (state.workspaces[0]?.id || 'assistant');
      renderModes();
      renderWorkspaceSelect();
      await refreshConversations();
      await loadCanvas(state.workspaceId);
      if (state.conversations.length) await openConversation(state.conversations[0].id, { switchView: false });
      else await createNewConversation({ openChat: false });
      await renderCanvas();
      setView('canvas');
      updateTopbar();
      if (!state.app.settings.configured) openSettings();
    } catch (error) {
      showToast('初始化失败：' + String(error?.message || error), true);
    }
  }

  init();
})();
