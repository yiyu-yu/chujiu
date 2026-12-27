'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { CanvasStore, CORE_WORKSPACES } = require('../src/core/canvas-store.cjs');

test('CanvasStore: only five core workspaces have independent infinite canvases', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chujiu-canvas-'));
  try {
    const store = new CanvasStore({ dir });
    assert.deepEqual(store.workspaces().map((w) => w.id), ['assistant', 'code-dev', 'command-legacy', 'dsh-tool', 'gui-tool']);
    assert.equal(CORE_WORKSPACES.length, 5);
    assert.throws(() => store.load('novel'), /只有核心层场景/);
    assert.throws(() => store.save('pc-cleanup', {}), /只有核心层场景/);

    const assistant = store.load('assistant');
    assert.equal(assistant.workspaceId, 'assistant');
    assert.equal(assistant.nodes.length, 0);
    const saved = store.save('assistant', {
      camera: { x: -120, y: 80, zoom: 1.8 },
      nodes: [
        { id: 'chat-1', type: 'chat', refId: 'conv-1', x: 9000, y: -3000, w: 420, h: 280, z: 1 },
        { id: 'note-1', type: 'note', text: '便签内容', x: 120, y: 150, w: 280, h: 160, z: 2 },
      ],
      edges: [{ id: 'edge-1', from: 'chat-1', to: 'note-1' }, { id: 'edge-bad', from: 'chat-1', to: 'ghost' }],
    });
    assert.equal(saved.nodes.length, 2);
    assert.equal(saved.nodes[0].x, 9000);
    assert.equal(saved.edges.length, 1);
    assert.equal(saved.edges[0].id, 'edge-1');

    const reloaded = store.load('assistant');
    assert.equal(reloaded.camera.zoom, 1.8);
    assert.equal(reloaded.nodes.length, 2);
    assert.equal(reloaded.nodes[1].text, '便签内容');

    const codeCanvas = store.load('code-dev');
    assert.equal(codeCanvas.workspaceId, 'code-dev');
    assert.equal(codeCanvas.nodes.length, 0, 'workspace canvases are isolated');

    // extreme coordinates are allowed (infinite canvas, no bounds clamping to a page)
    const far = store.save('code-dev', { nodes: [{ id: 'note-far', type: 'note', x: 999999, y: -999999, w: 400, h: 200, text: 'far' }] });
    assert.equal(far.nodes[0].x, 999999);
    assert.equal(far.nodes[0].y, -999999);
    assert.ok(fs.existsSync(path.join(dir, 'assistant.json')));
    assert.ok(fs.existsSync(path.join(dir, 'code-dev.json')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
