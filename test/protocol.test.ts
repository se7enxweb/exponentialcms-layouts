import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkOrigin, envelope, MAX_FIELDS, MAX_STRING, newChannel, parseEditorMessage, parsePageMessage, PROTOCOL } from '../src/edit/index.js';

const channel = 'abcdefgh12345678';

test('page messages: every type parses; envelope adds protocol and channel', () => {
  const messages = [
    { type: 'ready' },
    { type: 'ready', layoutId: 29 },
    { type: 'select', target: {} },
    { type: 'select', target: { contentId: 51, field: 'title', blockId: 11, layoutId: 29, shared: false } },
    { type: 'field-input', contentId: 51, field: 'title', value: '' },
    { type: 'field-input', contentId: 51, field: 'intro', value: 'x', format: 'TEXT' },
    { type: 'field-revert', contentId: 51, field: 'title' },
    { type: 'publish-request' },
    { type: 'discard-request' },
  ];
  for (const body of messages) assert.deepEqual(parsePageMessage(envelope(channel, body)), { protocol: PROTOCOL, channel, ...body }, JSON.stringify(body));
});

test('editor messages: every type parses', () => {
  const messages = [
    { type: 'hello' },
    { type: 'patch', contentId: 51, fields: { title: 'x', short_title: '' } },
    { type: 'saved', draft: { contentId: 51, version: 2, status: 'DRAFT' } },
    { type: 'published', results: [{ contentId: 51, version: 2, status: 'PUBLISHED' }] },
    { type: 'discarded' },
    { type: 'error', code: 'WRITE_FAILED', message: 'No.' },
  ];
  for (const body of messages) assert.notEqual(parseEditorMessage(envelope(channel, body)), null, JSON.stringify(body));
});

test('a message with an extra key is dropped, so no token can ride along', () => {
  assert.equal(parsePageMessage(envelope(channel, { type: 'publish-request', token: 'exp1.secret' })), null);
  assert.equal(parseEditorMessage(envelope(channel, { type: 'hello', previewToken: 'exp1.secret' })), null);
  assert.equal(parsePageMessage(envelope(channel, { type: 'select', target: { contentId: 1, apiKey: 'expk_x' } })), null);
  assert.equal(parseEditorMessage(envelope(channel, { type: 'saved', draft: { contentId: 1, version: 1, status: 'DRAFT', token: 't' } })), null);
});

test('malformed messages are dropped: protocol, channel, type, ids, field names, sizes, statuses, shapes', () => {
  const bad: unknown[] = [
    null,
    'hello',
    [],
    { protocol: 'other/1', channel, type: 'hello' },
    { protocol: PROTOCOL, channel: 'short', type: 'hello' },
    { protocol: PROTOCOL, channel: 'bad channel!!', type: 'hello' },
    { protocol: PROTOCOL, channel, type: 'unknown' },
    { protocol: PROTOCOL, channel, type: 'toString' },
    { protocol: PROTOCOL, channel, type: '__proto__' },
    { protocol: PROTOCOL, channel },
  ];
  for (const data of bad) {
    assert.equal(parseEditorMessage(data), null, JSON.stringify(data));
    assert.equal(parsePageMessage(data), null, JSON.stringify(data));
  }
  const page = (body: object): unknown => parsePageMessage(envelope(channel, body));
  assert.equal(page({ type: 'field-input', contentId: 0, field: 'title', value: 'x' }), null);
  assert.equal(page({ type: 'field-input', contentId: 1.5, field: 'title', value: 'x' }), null);
  assert.equal(page({ type: 'field-input', contentId: '51', field: 'title', value: 'x' }), null);
  assert.equal(page({ type: 'field-input', contentId: 51, field: '1title', value: 'x' }), null);
  assert.equal(page({ type: 'field-input', contentId: 51, field: 'title', value: 5 }), null);
  assert.equal(page({ type: 'field-input', contentId: 51, field: 'title', value: 'x'.repeat(MAX_STRING + 1) }), null);
  assert.equal(page({ type: 'field-input', contentId: 51, field: 'title' }), null);
  assert.equal(page({ type: 'ready', layoutId: -1 }), null);
  assert.equal(page({ type: 'field-input', contentId: 51, field: 'title', value: 'x', format: 'HTML' }), null);
  assert.equal(page({ type: 'field-input', contentId: 51, field: 'title', value: 'x', format: 'raw' }), null);
  assert.equal(page({ type: 'field-revert', contentId: 51 }), null);
  const editor = (body: object): unknown => parseEditorMessage(envelope(channel, body));
  assert.equal(editor({ type: 'patch', contentId: 51, fields: {} }), null);
  assert.equal(editor({ type: 'patch', contentId: 51, fields: { title: 1 } }), null);
  assert.equal(editor({ type: 'patch', contentId: 51, fields: Object.fromEntries(Array.from({ length: MAX_FIELDS + 1 }, (_, i) => [`f${i}`, 'x'])) }), null);
  assert.equal(editor({ type: 'patch', contentId: 51, fields: JSON.parse('{"__proto__":"x"}') as object }), null);
  assert.equal(editor({ type: 'saved', draft: { contentId: 51, version: 2, status: 'MAYBE' } }), null);
  assert.equal(editor({ type: 'error', code: 'lower', message: 'x' }), null);
  assert.equal(editor({ type: 'published', results: 'all' }), null);
  class Odd {
    protocol = PROTOCOL;
    channel = channel;
    type = 'hello';
  }
  assert.equal(parseEditorMessage(new Odd()), null, 'only plain objects');
});

test('checkOrigin: exact https origins, http only on localhost; never *, null, paths or credentials', () => {
  assert.equal(checkOrigin('https://www.example.com'), 'https://www.example.com');
  assert.equal(checkOrigin('https://www.example.com:8443'), 'https://www.example.com:8443');
  assert.equal(checkOrigin('http://localhost:4321'), 'http://localhost:4321');
  assert.equal(checkOrigin('http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
  for (const bad of ['*', 'null', '', 'https://www.example.com/', 'https://www.example.com/path', 'https://user:pw@www.example.com', 'http://www.example.com', 'javascript:alert(1)', 'file:///etc', 'https://WWW.example.com']) {
    assert.throws(() => checkOrigin(bad), TypeError, bad);
  }
});

test('newChannel: random, valid as a channel', () => {
  const a = newChannel();
  const b = newChannel();
  assert.notEqual(a, b);
  assert.notEqual(parseEditorMessage(envelope(a, { type: 'hello' })), null);
});
