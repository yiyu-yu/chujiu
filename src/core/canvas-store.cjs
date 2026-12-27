'use strict';

// Chujiu infinite canvas store. Only the five core-layer workspaces get a canvas.
// Each workspace has one JSON canvas under <CHUJIU_HOME>/canvases/<workspaceId>.json.

const fs = require('node:fs');
const path = require('node:path');

const CORE_WORKSPACES = Object.freeze([
  Object.freeze({ id: 'assistant', name: '个人助理' }),
  Object.freeze({ id: 'code-dev', name: '程序开发' }),
  Object.freeze({ id: 'command-legacy', name: '命令' }),
  Object.freeze({ id: 'dsh-tool', name: 'DSH改造' }),
  Object.freeze({ id: 'gui-tool', name: 'GUI改造' }),
]);
const CORE_IDS = new Set(CORE_WORKSPACES.map((w) => w.id));
const NODE_TYPES = new Set(['chat', 'memory', 'experience', 'note']);
const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;

function nowIso() { return new Date().toISOString(); }
function clampNum(value, fallback, min = -1e7, max = 1e7) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function normalizeNode(input) {
  if (!input || typeof input !== 'object') return null;
  const id = String(input.id || '');
  if (!ID_RE.test(id)) return null;
  const type = NODE_TYPES.has(input.type) ? input.type : 'note';
  const node = {
    id,
    type,
    x: clampNum(input.x, 0),
    y: clampNum(input.y, 0),
    w: clampNum(input.w, type === 'chat' ? 420 : 280, 120, 4000),
    h: clampNum(input.h, type === 'chat' ? 280 : 160, 60, 4000),
    z: clampNum(input.z, 0, -1e6, 1e6),
    collapsed: !!input.collapsed,
  };
  if (type === 'chat' || type === 'memory' || type === 'experience') {
    node.refId = String(input.refId || '');
    if (!node.refId) return null;
  }
  if (type === 'note') node.text = String(input.text || '').slice(0, 20000);
  if (input.title) node.title = String(input.title).slice(0, 200);
  return node;
}

function normalizeEdge(input) {
  if (!input || typeof input !== 'object') return null;
  const id = String(input.id || '');
  const from = String(input.from || '');
  const to = String(input.to || '');
  if (!ID_RE.test(id) || !ID_RE.test(from) || !ID_RE.test(to) || from === to) return null;
  return { id, from, to, kind: String(input.kind || 'link').slice(0, 30) };
}

function normalizeCanvas(workspaceId, input) {
  const meta = CORE_WORKSPACES.find((w) => w.id === workspaceId) || CORE_WORKSPACES[0];
  const src = input && typeof input === 'object' ? input : {};
  const nodes = Array.isArray(src.nodes) ? src.nodes.map(normalizeNode).filter(Boolean).slice(0, 500) : [];
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = Array.isArray(src.edges) ? src.edges.map(normalizeEdge).filter((e) => e && nodeIds.has(e.from) && nodeIds.has(e.to)).slice(0, 1000) : [];
  const cam = src.camera && typeof src.camera === 'object' ? src.camera : {};
  return {
    version: 1,
    workspaceId: meta.id,
    workspaceName: meta.name,
    camera: {
      x: clampNum(cam.x, 0),
      y: clampNum(cam.y, 0),
      zoom: clampNum(cam.zoom, 1, 0.2, 4),
    },
    nodes,
    edges,
    updatedAt: nowIso(),
  };
}

class CanvasStore {
  constructor({ dir } = {}) {
    if (!dir) throw new Error('CanvasStore 需要 dir');
    this.dir = path.resolve(dir);
    fs.mkdirSync(this.dir, { recursive: true });
  }

  _file(workspaceId) {
    const id = String(workspaceId || '');
    if (!CORE_IDS.has(id)) throw new Error('只有核心层场景拥有无限画布：' + id);
    return path.join(this.dir, id + '.json');
  }

  workspaces() { return CORE_WORKSPACES.map((w) => ({ ...w })); }

  load(workspaceId) {
    const file = this._file(workspaceId);
    if (!fs.existsSync(file)) return normalizeCanvas(workspaceId, {});
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      return normalizeCanvas(workspaceId, parsed);
    } catch {
      return normalizeCanvas(workspaceId, {});
    }
  }

  save(workspaceId, canvas) {
    const file = this._file(workspaceId);
    const normalized = normalizeCanvas(workspaceId, canvas);
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(normalized, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, file);
    return normalized;
  }
}

module.exports = { CanvasStore, CORE_WORKSPACES, normalizeCanvas };
