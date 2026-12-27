'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chujiu', {
  getState: () => ipcRenderer.invoke('app:state'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch || {}),
  clearApiKey: () => ipcRenderer.invoke('settings:clearKey'),
  testConnection: (patch) => ipcRenderer.invoke('settings:test', patch || {}),
  setPluginEnabled: (id, enabled) => ipcRenderer.invoke('plugins:setEnabled', { id, enabled }),
  newConversation: (modeId, workspaceId) => ipcRenderer.invoke('conversation:new', { modeId, workspaceId }),
  listConversations: () => ipcRenderer.invoke('conversation:list'),
  loadConversation: (id) => ipcRenderer.invoke('conversation:load', id),
  deleteConversation: (id) => ipcRenderer.invoke('conversation:delete', id),
  renameConversation: (payload) => ipcRenderer.invoke('conversation:rename', payload || {}),
  truncateConversation: (payload) => ipcRenderer.invoke('conversation:truncate', payload || {}),
  exportConversation: (payload) => ipcRenderer.invoke('conversation:export', payload || {}),
  importConversation: () => ipcRenderer.invoke('conversation:import'),
  listModels: (patch) => ipcRenderer.invoke('settings:listModels', patch || {}),
  listPrompts: () => ipcRenderer.invoke('prompts:list'),
  branchConversation: (payload) => ipcRenderer.invoke('conversation:branch', payload || {}),
  withdrawConversation: (payload) => ipcRenderer.invoke('conversation:withdraw', payload || {}),
  sendMessage: (payload) => ipcRenderer.invoke('chat:start', payload || {}),
  regenerate: (payload) => ipcRenderer.invoke('conversation:regenerate', payload || {}),
  stopRequest: (requestId) => ipcRenderer.invoke('chat:stop', { requestId }),
  memory: {
    list: () => ipcRenderer.invoke('memory:list'),
    get: (id) => ipcRenderer.invoke('memory:get', id),
    search: (query) => ipcRenderer.invoke('memory:search', query),
    remember: (page) => ipcRenderer.invoke('memory:remember', page || {}),
    forget: (id) => ipcRenderer.invoke('memory:forget', id),
    stats: () => ipcRenderer.invoke('memory:stats'),
  },
  evolution: {
    list: (status) => ipcRenderer.invoke('evolution:list', status || ''),
    add: (input) => ipcRenderer.invoke('evolution:add', input || {}),
    promote: (id) => ipcRenderer.invoke('evolution:promote', id),
    reject: (id) => ipcRenderer.invoke('evolution:reject', id),
    stats: () => ipcRenderer.invoke('evolution:stats'),
  },
  canvas: {
    workspaces: () => ipcRenderer.invoke('canvas:workspaces'),
    load: (workspaceId) => ipcRenderer.invoke('canvas:load', workspaceId),
    save: (workspaceId, canvas) => ipcRenderer.invoke('canvas:save', { workspaceId, canvas }),
  },
  onEvent: (callback) => {
    const listener = (_event, payload) => { try { callback(payload); } catch (error) { console.error(error); } };
    ipcRenderer.on('chat:event', listener);
    return () => ipcRenderer.removeListener('chat:event', listener);
  },
});
