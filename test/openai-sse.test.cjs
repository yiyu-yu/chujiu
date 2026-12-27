'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSSEStream, streamOpenAI } = require('../src/core/openai-sse.cjs');

function streamFrom(textChunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of textChunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

test('parseSSEStream: parses split chunks, reasoning, text and finish', async () => {
  const stream = streamFrom([
    'data: {"choices":[{"delta":{"reasoning_content":"think "}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"你"}}]}\n',
    'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\r\ndata: [DONE]\n\n',
  ]);
  const events = [];
  for await (const event of parseSSEStream(stream)) events.push(event);
  assert.deepEqual(events, [
    { type: 'reasoning', text: 'think ' },
    { type: 'text', text: '你' },
    { type: 'text', text: '好' },
    { type: 'finish', reason: 'stop' },
  ]);
});

test('streamOpenAI: builds request, parses SSE, keeps key out of body', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) };
    return new Response(streamFrom(['data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const events = [];
  for await (const event of streamOpenAI({ url: 'https://example.test/v1/chat/completions', apiKey: 'sk-secret', model: 'm', system: 'SYS', messages: [{ role: 'user', content: 'hi' }], params: { disableThinking: true, maxTokens: 64, topP: 0.9, frequencyPenalty: 0.2, presencePenalty: -0.3 }, fetchImpl })) events.push(event);
  assert.equal(seen.url, 'https://example.test/v1/chat/completions');
  assert.equal(seen.init.headers.Authorization, 'Bearer sk-secret');
  assert.equal(seen.body.model, 'm');
  assert.equal(seen.body.stream, true);
  assert.deepEqual(seen.body.thinking, { type: 'disabled' });
  assert.equal(seen.body.max_tokens, 64);
  assert.equal(seen.body.top_p, 0.9);
  assert.equal(seen.body.frequency_penalty, 0.2);
  assert.equal(seen.body.presence_penalty, -0.3);
  assert.equal(seen.body.messages[0].role, 'system');
  assert.equal(seen.body.messages[0].content, 'SYS');
  assert.equal(seen.body.messages[1].content, 'hi');
  assert.equal(JSON.stringify(seen.body).includes('sk-secret'), false);
  assert.equal(events.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'OK');
});

test('streamOpenAI: JSON fallback when gateway ignores stream:true', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ choices: [{ message: { reasoning_content: 'r', content: 'JSON answer' }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  const events = [];
  for await (const event of streamOpenAI({ url: 'https://example.test/v1/chat/completions', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl })) events.push(event);
  assert.deepEqual(events.map((e) => [e.type, e.text || e.reason]), [['reasoning', 'r'], ['text', 'JSON answer'], ['finish', 'stop']]);
});

test('streamOpenAI: HTTP error includes status and detail', async () => {
  const fetchImpl = async () => new Response('bad key', { status: 401, headers: { 'content-type': 'text/plain' } });
  await assert.rejects(async () => {
    for await (const _event of streamOpenAI({ url: 'https://example.test/v1/chat/completions', apiKey: 'sk-secret', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl })) { /* noop */ }
  }, (error) => {
    assert.match(error.message, /HTTP 401/);
    assert.match(error.message, /bad key/);
    assert.equal(error.message.includes('sk-secret'), false);
    return true;
  });
});

test('streamOpenAI: preserves multimodal content array (text + image_url) and collapses text-only arrays', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = JSON.parse(init.body);
    return new Response(streamFrom(['data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const image = 'data:image/png;base64,iVBORw0KGgo=';
  for await (const _event of streamOpenAI({
    url: 'https://example.test/v1/chat/completions', model: 'm',
    messages: [
      { role: 'user', content: [{ type: 'text', text: '看图' }, { type: 'image_url', image_url: { url: image } }] },
      { role: 'assistant', content: [{ type: 'text', text: '看到了' }] },
    ],
    fetchImpl,
  })) { /* noop */ }
  assert.equal(seen.messages.length, 2);
  assert.deepEqual(seen.messages[0].content, [
    { type: 'text', text: '看图' },
    { type: 'image_url', image_url: { url: image } },
  ]);
  assert.equal(seen.messages[1].content, '看到了');
});
test('parseSSEStream: emits usage event when upstream reports token usage', async () => {
  const stream = streamFrom(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":4,"total_tokens":7}}\n\ndata: [DONE]\n\n']);
  const events = [];
  for await (const event of parseSSEStream(stream)) events.push(event);
  const usage = events.find((e) => e.type === 'usage');
  assert.deepEqual(usage.usage, { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 });
  assert.equal(events.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'ok');
});

test('streamOpenAI: retries transient network errors and 5xx before succeeding', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) throw new Error('fetch failed');
    if (calls === 2) return new Response('temporary', { status: 503, headers: { 'content-type': 'text/plain' } });
    return new Response(streamFrom(['data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const events = [];
  for await (const event of streamOpenAI({ url: 'https://example.test/v1/chat/completions', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl })) events.push(event);
  assert.equal(calls, 3);
  assert.equal(events.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'OK');
});


test('parseSSEStream: finishes on finish_reason even without [DONE] or EOF', async () => {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\n'));
      // Deliberately never close: a gateway that keeps the socket open after finish_reason.
    },
  });
  const events = [];
  for await (const event of parseSSEStream(body)) events.push(event);
  assert.equal(events.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'ok');
  assert.equal(events.at(-1).type, 'finish');
});
