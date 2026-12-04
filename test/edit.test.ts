import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWriter } from '@exponentialcms/write';
import { createLiveLayout, fetchLayout, fieldText, zoneOf, type Layout } from '../src/index.js';
import {
  ConcurrentEditError,
  createEditorBridge,
  createEditSession,
  createLocalChannel,
  createPageBridge,
  detectKernelPieces,
  editableFields,
  envelope,
  KernelPieceMissingError,
  parseEditorMessage,
  parsePageMessage,
  PublishError,
  requireKernelPiece,
  type DraftWriter,
  type EditorMessage,
  type ListenTarget,
  type PostTarget,
} from '../src/edit/index.js';
import { BASE, EDITOR_ORIGIN, clientOf, flush, manualTimers, mock, windows, WRITE_KEY } from './helpers.js';

async function setup(): Promise<{ server: ReturnType<typeof mock>; client: ReturnType<typeof clientOf>; writer: DraftWriter; layout: Layout; read: (id: number) => Promise<string | null> }> {
  const server = mock();
  const client = clientOf(server, WRITE_KEY);
  const writer: DraftWriter = createWriter(client);
  const { layout } = await fetchLayout(clientOf(server), { urlAlias: '' }, { items: 'name ... on article { title short_title intro { text } }' });
  assert.ok(layout);
  const read = async (id: number): Promise<string | null> => (await clientOf(server).request<{ content: { title: string | null } | null }>('query($id: Int!) { content(id: $id) { ... on article { title } } }', { id })).content?.title ?? null;
  return { server, client, writer, layout, read };
}

test('the writer of @exponentialcms/write is a DraftWriter; DOM windows fit the bridge types', () => {
  const writer: DraftWriter = createWriter({ request: async () => ({}) as never });
  assert.equal(typeof writer.updateContent, 'function');
  const typed = (w: Window): [ListenTarget, PostTarget] => [w, w];
  assert.equal(typeof typed, 'function');
});

test('session: edits of one content go into one draft with every value; the published version is untouched until Publish', async () => {
  const { writer, read } = await setup();
  const timers = manualTimers();
  const saved: number[] = [];
  const session = createEditSession({ writer, timers, onSaved: (d) => saved.push(d.version) });
  const patch = session.setField(51, 'title', 'First');
  assert.deepEqual(patch, { contentId: 51, fields: { title: 'First' } });
  assert.equal(session.dirty(), true);
  assert.equal(timers.pending(), 1);
  timers.run();
  await flush(20);
  assert.equal(session.drafts().length, 1);
  session.setField(51, 'short_title', 'Short');
  const [second] = await session.save();
  assert.equal(second?.status, 'DRAFT');
  assert.deepEqual(saved.length, 2);
  assert.deepEqual(session.staleDrafts().map((d) => d.version), [saved[0]]);
  assert.equal(await read(51), 'Hello world', 'still the published title');
  assert.deepEqual(session.patches(), [{ contentId: 51, fields: { title: 'First', short_title: 'Short' } }]);
  const published = await session.publish();
  assert.deepEqual(published.map((p) => [p.contentId, p.status]), [[51, 'PUBLISHED']]);
  assert.equal(await read(51), 'First', 'the newest draft held both edits');
  assert.deepEqual(session.drafts(), []);
  assert.deepEqual(session.patches(), []);
});

test('session: an edit during a save is written by the next save, one save at a time per content', async () => {
  const calls: string[] = [];
  let release: (() => void) | undefined;
  const writer: DraftWriter = {
    updateContent: async (input) => {
      calls.push(input.fields.map((f) => `${f.identifier}=${f.value}`).join(','));
      if (calls.length === 1) await new Promise<void>((resolve) => (release = resolve));
      return { status: 'DRAFT', contentId: input.id, version: calls.length + 1 };
    },
    publishDraft: async (input) => ({ status: 'PUBLISHED', contentId: input.id, version: input.version }),
  };
  const session = createEditSession({ writer, timers: manualTimers() });
  session.setField(7, 'title', 'a');
  const first = session.save();
  await flush();
  session.setField(7, 'title', 'ab');
  const second = session.save();
  await flush();
  assert.equal(calls.length, 1, 'the second save waits for the first');
  release?.();
  await Promise.all([first, second]);
  assert.deepEqual(calls, ['title=a', 'title=ab']);
  assert.deepEqual(session.drafts(), [{ contentId: 7, version: 3, status: 'DRAFT' }]);
});

test('session: a failed save keeps the edits for the next one and reports the error', async () => {
  let fail = true;
  const errors: unknown[] = [];
  const writer: DraftWriter = {
    updateContent: async (input) => {
      if (fail) throw new Error('FORBIDDEN');
      return { status: 'DRAFT', contentId: input.id, version: 2 };
    },
    publishDraft: async () => ({ status: 'PUBLISHED', contentId: 1, version: 2 }),
  };
  const session = createEditSession({ writer, timers: manualTimers(), onError: (e) => errors.push(e) });
  session.setField(1, 'title', 'x');
  await assert.rejects(session.save(), /FORBIDDEN/);
  assert.equal(errors.length, 1);
  assert.equal(session.dirty(), true);
  fail = false;
  assert.equal((await session.save())[0]?.version, 2);
});

test('session: discard forgets edits and keeps the drafts as stale; input is checked; guarded features name their kernel piece', async () => {
  const writer: DraftWriter = {
    updateContent: async (input) => ({ status: 'DRAFT', contentId: input.id, version: 5 }),
    publishDraft: async () => ({ status: 'PUBLISHED', contentId: 1, version: 5 }),
  };
  const session = createEditSession({ writer, timers: manualTimers() });
  session.setField(1, 'title', 'x', 'TEXT');
  await session.save();
  session.discard();
  assert.deepEqual(session.drafts(), []);
  assert.deepEqual(session.staleDrafts(), [{ contentId: 1, version: 5, status: 'DRAFT' }]);
  assert.deepEqual(await session.publish(), []);
  assert.throws(() => session.setField(0, 'title', 'x'), TypeError);
  assert.throws(() => session.setField(1, 'bad field', 'x'), TypeError);
  assert.throws(() => session.setField(1, 'title', 'x'.repeat(70_000)), TypeError);
  assert.throws(() => session.setField(1, 'title', 'x', 'HTML' as 'RAW'), TypeError);
  await assert.rejects(session.setBlockParameter(29, 10, 'title', 'x'), (e: unknown) => e instanceof KernelPieceMissingError && e.piece === 'createLayoutDraft');
  await assert.rejects(session.publishLayout(29), (e: unknown) => e instanceof KernelPieceMissingError && e.piece === 'publishLayout' && /not available until the kernel offers publishLayout/.test(e.message));
  await assert.rejects(session.discardDrafts(), (e: unknown) => e instanceof KernelPieceMissingError && e.piece === 'discardDraft');
  const withSome = createEditSession({ writer, pieces: new Set(['createLayoutDraft']) });
  await assert.rejects(withSome.setBlockParameter(29, 10, 'title', 'x'), (e: unknown) => e instanceof KernelPieceMissingError && e.piece === 'updateLayoutBlock');
  assert.doesNotThrow(() => requireKernelPiece(new Set(['blockUuid']), 'blockUuid', 'x'));
});

test('detectKernelPieces: none on today\'s schema; empty when introspection is refused', async () => {
  const server = mock();
  assert.deepEqual([...(await detectKernelPieces(clientOf(server, WRITE_KEY)))], []);
  assert.deepEqual([...(await detectKernelPieces(clientOf(server)))], []);
});

test('postMessage: hello, ready, an edit becomes a patch the page renders at once, then a draft, then Publish', async () => {
  const { writer, layout, read } = await setup();
  const { editor, page } = windows();
  const timers = manualTimers();
  const session = createEditSession({ writer, timers });
  const editorMessages: EditorMessage[] = [];
  const ready: (number | undefined)[] = [];
  const bridge = createEditorBridge({ window: editor, frame: () => page, pageOrigin: BASE, session, layout, pagePublish: { confirm: () => true }, onReady: (id) => ready.push(id) });
  const live = createLiveLayout(layout);
  const pageBridge = createPageBridge({ window: page, parent: editor, editorOrigin: EDITOR_ORIGIN, live });
  pageBridge.listen((m) => editorMessages.push(m));
  assert.equal(pageBridge.send({ type: 'publish-request' }), false, 'nothing is sent before hello');

  bridge.hello();
  await flush();
  assert.equal(pageBridge.connected(), true);
  assert.deepEqual(ready, [29]);

  assert.equal(pageBridge.send({ type: 'field-input', contentId: 51, field: 'title', value: 'Live title' }), true);
  await flush();
  assert.equal(zoneOf(live.get(), 'main')?.blocks[1]?.items[0]?.['title'], 'Live title', 'the page shows the edit without a reload');
  timers.run();
  await flush(30);
  const saved = editorMessages.find((m) => m.type === 'saved');
  assert.ok(saved && saved.type === 'saved' && saved.draft.status === 'DRAFT');
  assert.equal(await read(51), 'Hello world');

  pageBridge.send({ type: 'publish-request' });
  await flush(30);
  const published = editorMessages.find((m) => m.type === 'published');
  assert.ok(published && published.type === 'published');
  assert.deepEqual(published.results.map((r) => r.status), ['PUBLISHED']);
  assert.equal(await read(51), 'Live title');

  for (const p of [...editor.posted, ...page.posted]) {
    assert.notEqual(p.targetOrigin, '*');
    assert.ok(p.targetOrigin === BASE || p.targetOrigin === EDITOR_ORIGIN);
    assert.ok(parseEditorMessage(p.data) ?? parsePageMessage(p.data), 'every message is a valid protocol message');
    assert.ok(!/token|apikey|expk_|password|cookie/i.test(JSON.stringify(p.data)), 'no secrets in messages');
  }
  bridge.close();
  pageBridge.close();
});

test('postMessage: a page that loads again gets the session\'s patches again', async () => {
  const { writer, layout } = await setup();
  const { editor, page } = windows();
  const session = createEditSession({ writer, timers: manualTimers() });
  session.setField(52, 'title', 'Kept');
  const bridge = createEditorBridge({ window: editor, frame: () => page, pageOrigin: BASE, session, layout });
  const live = createLiveLayout(layout);
  createPageBridge({ window: page, parent: editor, editorOrigin: EDITOR_ORIGIN, live });
  bridge.hello();
  await flush();
  assert.equal(zoneOf(live.get(), 'main')?.blocks[1]?.items[1]?.['title'], 'Kept');
});

test('postMessage: the editor ignores other origins, other windows, other channels and forged shapes', async () => {
  const { writer } = await setup();
  const { editor, page } = windows();
  const session = createEditSession({ writer, timers: manualTimers() });
  const selected: unknown[] = [];
  const bridge = createEditorBridge({ window: editor, frame: () => page, pageOrigin: BASE, session, layout: (await setup()).layout, onSelect: (t) => selected.push(t) });
  const input = { type: 'field-input', contentId: 51, field: 'title', value: 'x' };
  editor.receive(envelope(bridge.channel, input), 'https://evil.example.org', page);
  editor.receive(envelope(bridge.channel, input), BASE, {});
  editor.receive(envelope('otherchannel1234', input), BASE, page);
  editor.receive({ ...envelope(bridge.channel, input), token: 'x' }, BASE, page);
  editor.receive(envelope(bridge.channel, { type: 'publish-request' }), 'null', page);
  await flush();
  assert.deepEqual(session.patches(), []);
  assert.equal(page.posted.length, 0, 'nothing answered');
  editor.receive(envelope(bridge.channel, { type: 'select', target: { blockId: 1, shared: true, layoutId: 2 } }), BASE, page);
  editor.receive(envelope(bridge.channel, input), BASE, page);
  assert.deepEqual(selected, [{ blockId: 1, shared: true, layoutId: 2 }]);
  assert.equal(session.patches().length, 1);
});

test('postMessage: the page ignores hellos and patches from other origins or windows, and patches of another channel', async () => {
  const { layout } = await setup();
  const { editor, page } = windows();
  const live = createLiveLayout(layout);
  const bridge = createPageBridge({ window: page, parent: editor, editorOrigin: EDITOR_ORIGIN, live });
  page.receive(envelope('evilchannel12345', { type: 'hello' }), 'https://evil.example.org', editor);
  page.receive(envelope('evilchannel12345', { type: 'hello' }), EDITOR_ORIGIN, {});
  assert.equal(bridge.connected(), false);
  assert.equal(editor.posted.length, 0);
  page.receive(envelope('goodchannel12345', { type: 'hello' }), EDITOR_ORIGIN, editor);
  assert.equal(bridge.connected(), true);
  page.receive(envelope('otherchannel1234', { type: 'patch', contentId: 51, fields: { title: 'Forged' } }), EDITOR_ORIGIN, editor);
  page.receive(envelope('goodchannel12345', { type: 'patch', contentId: 51, fields: { title: 'Forged' } }), 'https://evil.example.org', editor);
  assert.equal(live.get(), layout);
  page.receive(envelope('goodchannel12345', { type: 'patch', contentId: 51, fields: { title: 'Real' } }), EDITOR_ORIGIN, editor);
  assert.equal(zoneOf(live.get(), 'main')?.blocks[1]?.items[0]?.['title'], 'Real');
  assert.deepEqual(editor.posted.map((p) => p.targetOrigin), [EDITOR_ORIGIN]);
});

test('bridges refuse an origin that is not exactly one', () => {
  const { editor, page } = windows();
  const session = createEditSession({ writer: { updateContent: async () => ({ status: 'DRAFT', contentId: 1, version: 1 }), publishDraft: async () => ({ status: 'PUBLISHED', contentId: 1, version: 1 }) } });
  assert.throws(() => createEditorBridge({ window: editor, frame: () => page, pageOrigin: '*', session }), TypeError);
  assert.throws(() => createPageBridge({ window: page, parent: editor, editorOrigin: 'https://editor.example.com/app' }), TypeError);
});

test('local channel: a page that is its own editor', async () => {
  const { writer, layout, read } = await setup();
  const session = createEditSession({ writer, timers: manualTimers() });
  const live = createLiveLayout(layout);
  const channel = createLocalChannel({ session, live });
  const messages: EditorMessage[] = [];
  channel.listen((m) => messages.push(m));
  channel.send({ type: 'field-input', contentId: 52, field: 'title', value: 'Local' });
  assert.equal(zoneOf(live.get(), 'main')?.blocks[1]?.items[1]?.['title'], 'Local');
  channel.send({ type: 'field-input', contentId: 52, field: 'bad field', value: 'x' });
  channel.send({ type: 'publish-request' });
  await flush(40);
  assert.deepEqual(messages.map((m) => m.type), ['patch', 'error', 'saved', 'published']);
  assert.equal(await read(52), 'Local');
  channel.send({ type: 'field-input', contentId: 52, field: 'title', value: 'Gone' });
  channel.send({ type: 'discard-request' });
  assert.equal(zoneOf(live.get(), 'main')?.blocks[1]?.items[1]?.['title'], 'Local', 'discard goes back to what was published');
});

test('editableFields: only fields of the layout\'s items, with their formats; names given restrict them', async () => {
  const { layout } = await setup();
  const fields = editableFields(layout);
  assert.equal(fields.get('51:title'), 'RAW');
  assert.equal(fields.get('51:intro'), 'TEXT');
  assert.equal(fields.has('51:name'), false, 'name is not a field');
  assert.equal(fields.has('51:id'), false);
  assert.equal(fields.has('999:title'), false);
  const only = editableFields(layout, { intro: 'TEXT' });
  assert.deepEqual([...only.keys()].sort(), ['51:intro', '52:intro']);
});

test('session: typing during Publish is kept for the next draft; the published draft is not listed as stale', async () => {
  let release: (() => void) | undefined;
  let version = 1;
  const written: string[] = [];
  const writer: DraftWriter = {
    updateContent: async (input) => {
      written.push(input.fields.map((f) => `${f.identifier}=${f.value}`).join(','));
      return { status: 'DRAFT', contentId: input.id, version: ++version };
    },
    publishDraft: async (input) => {
      await new Promise<void>((resolve) => (release = resolve));
      return { status: 'PUBLISHED', contentId: input.id, version: input.version };
    },
  };
  const timers = manualTimers();
  const session = createEditSession({ writer, timers });
  session.setField(7, 'title', 'a');
  const publishing = session.publish();
  await flush();
  assert.equal(session.publishing(), true);
  session.setField(7, 'title', 'ab');
  timers.run();
  await flush();
  release?.();
  const results = await publishing;
  assert.deepEqual(results, [{ contentId: 7, version: 2, status: 'PUBLISHED' }]);
  await flush(10);
  assert.deepEqual(session.patches(), [{ contentId: 7, fields: { title: 'ab' } }], 'the edit typed during Publish is kept');
  assert.deepEqual(written, ['title=a', 'title=ab'], 'and written into the next draft after the publish');
  assert.deepEqual(session.drafts(), [{ contentId: 7, version: 3, status: 'DRAFT' }]);
  assert.deepEqual(session.staleDrafts(), [], 'the published draft is not stale');
  await assert.rejects(Promise.all([session.publish(), session.publish()]), /running already/);
});

test('session: a Publish that fails part way reports what was published', async () => {
  const writer: DraftWriter = {
    updateContent: async (input) => ({ status: 'DRAFT', contentId: input.id, version: 2 }),
    publishDraft: async (input) => {
      if (input.id === 2) throw new Error('FORBIDDEN');
      return { status: 'PUBLISHED', contentId: input.id, version: input.version };
    },
  };
  const session = createEditSession({ writer, timers: manualTimers() });
  session.setField(1, 'title', 'a');
  session.setField(2, 'title', 'b');
  session.setField(3, 'title', 'c');
  const error = await session.publish().then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(error instanceof PublishError);
  assert.equal(error.contentId, 2);
  assert.deepEqual(error.results, [{ contentId: 1, version: 2, status: 'PUBLISHED' }]);
  assert.deepEqual(session.drafts().map((d) => d.contentId), [2, 3], 'the rest stay drafts for the next Publish');
});

test('session: revertField drops a field; a content without edits writes no draft and its draft is not published', async () => {
  const calls: string[] = [];
  const writer: DraftWriter = {
    updateContent: async (input) => {
      calls.push(input.fields.map((f) => f.identifier).join(','));
      return { status: 'DRAFT', contentId: input.id, version: calls.length + 1 };
    },
    publishDraft: async (input) => ({ status: 'PUBLISHED', contentId: input.id, version: input.version }),
  };
  const session = createEditSession({ writer, timers: manualTimers() });
  session.setField(1, 'title', 'x');
  session.revertField(1, 'title');
  assert.deepEqual(await session.save(), []);
  assert.deepEqual(calls, [], 'no identical draft');
  session.setField(2, 'title', 'x');
  session.setField(2, 'short_title', 'y');
  await session.save();
  session.revertField(2, 'short_title');
  await session.save();
  assert.deepEqual(calls, ['title,short_title', 'title']);
  session.revertField(2, 'title');
  assert.deepEqual(session.drafts(), []);
  assert.deepEqual(session.staleDrafts().map((d) => d.version), [2, 3]);
  assert.deepEqual(await session.publish(), []);
  session.revertField(99, 'title');
});

test('session: at most maxContents contents', () => {
  const session = createEditSession({ writer: { updateContent: async () => ({ status: 'DRAFT', contentId: 1, version: 1 }), publishDraft: async () => ({ status: 'PUBLISHED', contentId: 1, version: 1 }) }, maxContents: 2, timers: manualTimers() });
  session.setField(1, 'title', 'a');
  session.setField(2, 'title', 'a');
  session.setField(1, 'name', 'b');
  assert.throws(() => session.setField(3, 'title', 'a'), RangeError);
});

test('session: rich text goes in as TEXT into an ezxmltext field of the mock', async () => {
  const { writer, client } = await setup();
  const session = createEditSession({ writer, timers: manualTimers() });
  session.setField(51, 'intro', 'First paragraph.\n\nSecond paragraph.', 'TEXT');
  await session.publish();
  const data = await client.request<{ content: { intro: { text: string | null; html: string | null } } }>('{ content(id: 51) { ... on article { intro { text html } } } }');
  assert.match(data.content.intro.html ?? '', /<p>First paragraph\.<\/p>\s*<p>Second paragraph\.<\/p>/);
});

test('session: someone else publishing in between is refused with ConcurrentEditError, nothing published', async () => {
  const { writer, client, read } = await setup();
  const session = createEditSession({ writer, reader: client, timers: manualTimers() });
  session.setField(51, 'title', 'Mine');
  await flush(10);
  await createWriter(client).updateContent({ id: 51, fields: { short_title: 'Theirs' } });
  const error = await session.publish().then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(error instanceof ConcurrentEditError);
  assert.deepEqual(error.contentIds, [51]);
  assert.equal(await read(51), 'Hello world');
  const clean = createEditSession({ writer, reader: client, timers: manualTimers() });
  clean.setField(52, 'title', 'Fine');
  await flush(10);
  assert.deepEqual((await clean.publish()).map((r) => r.status), ['PUBLISHED']);
  clean.setField(52, 'title', 'Again');
  await flush(10);
  assert.deepEqual((await clean.publish()).map((r) => r.status), ['PUBLISHED'], 'its own publish is the new baseline');
});

test('the editor accepts only fields of its layout, in their format; the page cannot publish unless allowed and confirmed', async () => {
  const { writer, layout } = await setup();
  const { editor, page } = windows();
  const errors: string[] = [];
  const session = createEditSession({ writer, timers: manualTimers() });
  const bridge = createEditorBridge({ window: editor, frame: () => page, pageOrigin: BASE, session, layout, onError: (e) => errors.push(String(e)) });
  const send = (body: object): void => editor.receive(envelope(bridge.channel, body), BASE, page);
  send({ type: 'field-input', contentId: 99, field: 'title', value: 'x' });
  send({ type: 'field-input', contentId: 51, field: 'remoteId', value: 'x' });
  send({ type: 'field-input', contentId: 51, field: 'intro', value: 'x', format: 'RAW' });
  send({ type: 'publish-request' });
  assert.deepEqual(session.patches(), []);
  const codes = page.posted.map((p) => (parseEditorMessage(p.data) as { code?: string } | null)?.code);
  assert.deepEqual(codes, ['NOT_EDITABLE', 'NOT_EDITABLE', 'FORMAT_MISMATCH', 'PUBLISH_FROM_PAGE_OFF']);
  assert.equal(errors.length, 4);
  send({ type: 'field-input', contentId: 51, field: 'intro', value: 'Plain' });
  assert.deepEqual(session.patches(), [{ contentId: 51, fields: { intro: 'Plain' } }]);
  send({ type: 'field-revert', contentId: 51, field: 'intro' });
  assert.deepEqual(session.patches(), []);
  assert.throws(() => createEditorBridge({ window: editor, frame: () => page, pageOrigin: BASE, session }), /layout/);

  let asked = 0;
  let answer = false;
  const confirming = createEditorBridge({ window: editor, frame: () => page, pageOrigin: BASE, session, fields: { title: 'RAW' }, pagePublish: { confirm: () => (asked++, answer) } });
  session.setField(52, 'title', 'Confirmed');
  editor.receive(envelope(confirming.channel, { type: 'publish-request' }), BASE, page);
  await flush(20);
  assert.equal(asked, 1);
  assert.equal(session.drafts().length + (session.dirty() ? 1 : 0) > 0, true, 'not published without confirmation');
  answer = true;
  editor.receive(envelope(confirming.channel, { type: 'publish-request' }), BASE, page);
  await flush(40);
  assert.equal(asked, 2);
  assert.deepEqual(session.drafts(), []);
  bridge.close();
  confirming.close();
});

test('the editor drops messages over the rate, with one error a second', async () => {
  const { writer, layout } = await setup();
  const { editor, page } = windows();
  let clock = 1_000;
  const session = createEditSession({ writer, timers: manualTimers() });
  const bridge = createEditorBridge({ window: editor, frame: () => page, pageOrigin: BASE, session, layout, maxMessagesPerSecond: 3, now: () => clock });
  const selected: unknown[] = [];
  const select = (): void => editor.receive(envelope(bridge.channel, { type: 'field-input', contentId: 51, field: 'title', value: String(selected.push(1)) }), BASE, page);
  for (let i = 0; i < 6; i++) select();
  assert.deepEqual(session.patches(), [{ contentId: 51, fields: { title: '3' } }]);
  const limited = page.posted.filter((p) => (parseEditorMessage(p.data) as { code?: string } | null)?.code === 'RATE_LIMITED');
  assert.equal(limited.length, 1);
  clock += 1_000;
  select();
  assert.deepEqual(session.patches(), [{ contentId: 51, fields: { title: '7' } }]);
});

test('the page holds back patches of the field being typed in until its edit ends; restore shows the old value', async () => {
  const { layout } = await setup();
  const { editor, page } = windows();
  const live = createLiveLayout(layout);
  const bridge = createPageBridge({ window: page, parent: editor, editorOrigin: EDITOR_ORIGIN, live });
  page.receive(envelope('goodchannel12345', { type: 'hello' }), EDITOR_ORIGIN, editor);
  const title = (): string => fieldText(zoneOf(live.get(), 'main')?.blocks[1]?.items[0] ?? { id: 0 }, 'title');
  bridge.editing({ contentId: 51, field: 'title' });
  page.receive(envelope('goodchannel12345', { type: 'patch', contentId: 51, fields: { title: 'Typed', short_title: 'Other' } }), EDITOR_ORIGIN, editor);
  assert.equal(title(), 'Hello world', 'not rendered under the caret');
  assert.equal(zoneOf(live.get(), 'main')?.blocks[1]?.items[0]?.['short_title'], 'Other', 'other fields at once');
  bridge.editing(null);
  assert.equal(title(), 'Typed', 'applied when the edit ends');
  bridge.editing({ contentId: 51, field: 'title' });
  page.receive(envelope('goodchannel12345', { type: 'patch', contentId: 51, fields: { title: 'Typo' } }), EDITOR_ORIGIN, editor);
  bridge.restore(51, 'title', 'Typed');
  bridge.editing(null);
  assert.equal(title(), 'Typed', 'Escape: the held patch is dropped');
  const intro = zoneOf(live.get(), 'main')?.blocks[1]?.items[0];
  page.receive(envelope('goodchannel12345', { type: 'patch', contentId: 51, fields: { intro: 'New intro' } }), EDITOR_ORIGIN, editor);
  assert.notEqual(intro, zoneOf(live.get(), 'main')?.blocks[1]?.items[0]);
  assert.deepEqual(zoneOf(live.get(), 'main')?.blocks[1]?.items[0]?.['intro'], { text: 'New intro' }, 'rich text stays rich text');
});
