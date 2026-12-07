// Runtime cases of @exponentialcms/layouts: run by exponentialcms-ci's runtime matrix in Node.js, Bun, Deno and
// workerd against its echo server. They use the built package and nothing but each runtime's own fetch, timers,
// Web Crypto, structuredClone and microtasks: reading a layout through @exponentialcms/client over real HTTP, the
// model, the render tree, zone linking, cache tags and headers, live patches, and the live edit protocol, bridges and
// session.
/* global queueMicrotask, structuredClone, setTimeout, AbortSignal */
import { createClient } from '@exponentialcms/client';
import {
  applyContentPatch,
  createBlockRegistry,
  createLiveLayout,
  fetchLayout,
  fieldAttributes,
  fieldText,
  layoutCacheTags,
  layoutResponseHeaders,
  linkChainLayoutIds,
  renderTree,
  toLayout,
  zoneOwner,
} from '../../dist/esm/index.js';
import { attributeString, astroLayoutData, escapeHtml } from '../../dist/esm/astro.js';
import { liveLayoutStore } from '../../dist/esm/svelte.js';
import {
  checkOrigin,
  createEditorBridge,
  createEditSession,
  createLocalChannel,
  createPageBridge,
  editableFields,
  envelope,
  newChannel,
  parseEditorMessage,
  parsePageMessage,
  PROTOCOL,
} from '../../dist/esm/edit/index.js';

const PAGE = 'https://www.example.com';
const EDITOR = 'https://editor.example.com';

/** Layout 29 (front page): its header zone links to layout 2, whose header links on to layout 5. */
const RAW = {
  29: {
    id: 29, identifier: 'home', name: 'Home', type: 'layout_1', shared: false, modified: '2026-12-01T10:00:00+00:00',
    zones: [
      { identifier: 'header', linkedLayoutId: 2, linkedZone: 'header', blocks: [{ id: 3, definition: 'title', parameters: [{ name: 'title', value: 'Shared header' }] }] },
      {
        identifier: 'main', linkedLayoutId: null, linkedZone: null,
        blocks: [
          { id: 10, definition: 'title', viewType: 'big', position: 0, parameters: [{ name: 'title', value: '<Welcome>' }, { name: 'empty', value: '' }] },
          {
            id: 11, definition: 'two_columns', position: 1, children: [
              { id: 12, definition: 'list', viewType: 'grid', placeholder: 'left', collectionType: 'manual', items: [{ id: 51, name: 'Article', title: 'First', intro: { text: 'Intro one' } }, { name: 'no id' }] },
              { id: 13, definition: 'html', placeholder: 'right', parameters: [{ name: 'content', value: '<b>hi</b>' }] },
            ],
          },
        ],
      },
    ],
  },
  2: { id: 2, identifier: 'header_footer', shared: true, zones: [{ identifier: 'header', linkedLayoutId: 5, linkedZone: 'header' }] },
  5: { id: 5, identifier: 'brand', shared: true, zones: [{ identifier: 'header', linkedLayoutId: null, linkedZone: null }] },
};

const registry = () => createBlockRegistry({ blocks: { title: 'Title', 'list:grid': 'Grid', two_columns: 'Columns' }, fallback: 'Unknown' });

/**
 * A client of the echo server whose answers carry the layouts above: every request goes over real HTTP (the echo
 * answers what it received and its cache tags), then the layout the query asked for is put into the data.
 */
function layoutClient(base) {
  const client = createClient({ url: base, siteaccess: 'site', retry: false });
  const seen = [];
  return {
    seen,
    async execute(query, variables, options) {
      const result = await client.execute(query, variables, options);
      const echo = result.data.echo;
      seen.push({ query: echo.query, variables: echo.variables });
      const id = echo.variables.id ?? (echo.variables.urlAlias === '' || echo.variables.identifier === 'home' ? 29 : null);
      return { ...result, data: { layout: id && RAW[id] ? structuredClone(RAW[id]) : null } };
    },
  };
}

/** Two windows that post to each other as browsers do: structured clones, in a microtask, only to the exact origin. */
function windows() {
  const make = (origin) => ({
    origin,
    other: null,
    listeners: new Set(),
    posted: [],
    addEventListener(_type, listener) { this.listeners.add(listener); },
    removeEventListener(_type, listener) { this.listeners.delete(listener); },
    postMessage(data, targetOrigin) {
      this.posted.push({ data, targetOrigin });
      if (targetOrigin !== this.origin) return;
      const event = { data: structuredClone(data), origin: this.other.origin, source: this.other };
      queueMicrotask(() => { for (const l of [...this.listeners]) l(event); });
    },
  });
  const editor = make(EDITOR);
  const page = make(PAGE);
  editor.other = page;
  page.other = editor;
  return { editor, page };
}

/** A writer that records its calls, as @exponentialcms/write's createWriter answers. */
function recordingWriter() {
  const calls = [];
  let version = 1;
  return {
    calls,
    async updateContent(input) {
      calls.push({ op: 'update', input: structuredClone(input) });
      version += 1;
      return { status: 'DRAFT', contentId: input.id, version };
    },
    async publishDraft(input) {
      calls.push({ op: 'publish', input: structuredClone(input) });
      return { status: 'PUBLISHED', contentId: input.id, version: input.version };
    },
  };
}

const settle = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
const waitFor = async (check, ms = 3000) => {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 5));
  }
};

export default [
  {
    name: 'fetchLayout over real HTTP: the lookup as a variable, link chains followed, cache tags of the answer and of every layout reached',
    async run({ base, assert }) {
      const client = layoutClient(base);
      const { layout, cacheTags, linkedLayouts } = await fetchLayout(client, { urlAlias: '' }, { items: 'name url ... on ng_article { title intro { text } }' });
      assert.equal(layout.id, 29);
      assert.deepEqual(client.seen[0].variables, { urlAlias: '' });
      assert.ok(client.seen[0].query.startsWith('query ExponentialLayout($urlAlias: String!)'), client.seen[0].query.slice(0, 80));
      assert.deepEqual(client.seen.slice(1).map((s) => s.variables), [{ id: 2 }, { id: 5 }]);
      assert.deepEqual(linkedLayouts.map((l) => l.id), [2, 5]);
      assert.deepEqual(cacheTags, ['ez-all', 'c1', 'exp-layout-29', 'exp-layout-2', 'exp-layout-5']);
    },
  },
  {
    name: 'fetchLayout: no layout answers null with the server tags; a bad lookup is refused before any request',
    async run({ base, assert }) {
      const client = layoutClient(base);
      const none = await fetchLayout(client, { identifier: 'unknown' });
      assert.equal(none.layout, null);
      assert.deepEqual(none.cacheTags, ['ez-all', 'c1']);
      await assert.rejects(() => fetchLayout(client, { id: -1 }), (e) => e instanceof TypeError);
      await assert.rejects(() => fetchLayout(client, { urlAlias: 'x' }, { items: 'name } evil { x' }), (e) => e instanceof TypeError);
      assert.equal(client.seen.length, 1);
    },
  },
  {
    name: 'fetchLayout: an AbortSignal stops the request',
    async run({ base, assert }) {
      const client = createClient({ url: base, retry: false, headers: { 'X-Echo-Delay': '3000' } });
      const started = Date.now();
      await assert.rejects(() => fetchLayout(client, { id: 29 }, { signal: AbortSignal.timeout(150) }));
      assert.ok(Date.now() - started < 2500, 'the signal did not stop the request in time');
    },
  },
  {
    name: 'the model and the render tree: parameters, placeholders, owners and edit attributes',
    async run({ assert }) {
      const layout = toLayout(structuredClone(RAW[29]));
      const main = layout.zones[1];
      assert.equal(main.blocks[0].parameters.title, '<Welcome>');
      assert.equal(main.blocks[0].parameters.empty, '', 'parameters stay as stored');
      assert.deepEqual(main.blocks[1].children[0].items.map((i) => i.id), [51]);
      const tree = renderTree(layout, registry(), { edit: true });
      assert.equal(tree.attributes['data-exp-layout'], '29');
      const header = tree.zone('header');
      assert.deepEqual(header.owner, { layoutId: 2, zone: 'header', shared: true });
      assert.equal(header.blocks[0].editable, false);
      const columns = tree.zone('main').blocks[1];
      assert.equal(columns.component, 'Columns');
      assert.deepEqual(Object.keys(columns.placeholders), ['left', 'right']);
      assert.equal(columns.placeholders.left[0].component, 'Grid');
      assert.equal(columns.placeholders.right[0].component, 'Unknown');
      assert.deepEqual(zoneOwner(layout, main), { layoutId: 29, zone: 'main', shared: false });
      assert.deepEqual(renderTree(layout, registry()).zone('main').blocks[0].attributes, {});
    },
  },
  {
    name: 'cache tags follow link chains; headers are public with the tag header, private without it for a preview',
    async run({ assert }) {
      const layout = toLayout(structuredClone(RAW[29]));
      const linked = [toLayout(structuredClone(RAW[2])), toLayout(structuredClone(RAW[5]))];
      assert.deepEqual(linkChainLayoutIds(layout, linked), [2, 5]);
      assert.deepEqual(layoutCacheTags(layout, ['c51'], linked), ['c51', 'exp-layout-29', 'exp-layout-2', 'exp-layout-5']);
      const pub = layoutResponseHeaders(['c51', 'exp-layout-29'], { sMaxAge: 60 });
      assert.equal(pub['Cache-Control'], 'public, max-age=0, s-maxage=60');
      assert.ok(Object.values(pub).some((v) => v.includes('exp-layout-29')), JSON.stringify(pub));
      assert.deepEqual(layoutResponseHeaders(['c51'], { preview: true }), { 'Cache-Control': 'private, no-store' });
      const astro = astroLayoutData(layout, registry(), ['c51'], { edit: true });
      assert.deepEqual(astro.cacheTags, []);
      assert.equal(astro.headers['Cache-Control'], 'private, no-store');
      assert.equal(escapeHtml('<a href="x">\'&'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
      assert.equal(attributeString({ 'data-exp-block': '1"2' }), ' data-exp-block="1&quot;2"');
    },
  },
  {
    name: 'live patches: every item of the content changes, untouched zones keep their identity, the store notifies',
    async run({ assert }) {
      const layout = toLayout(structuredClone(RAW[29]));
      const next = applyContentPatch(layout, { contentId: 51, fields: { title: 'Changed', intro: 'New intro', id: '9' } });
      const item = next.zones[1].blocks[1].children[0].items[0];
      assert.equal(item.title, 'Changed');
      assert.equal(fieldText(item, 'intro'), 'New intro');
      assert.equal(item.id, 51);
      assert.equal(next.zones[0], layout.zones[0]);
      assert.equal(fieldAttributes(item, 'intro', { edit: true })['data-exp-format'], 'text');
      const live = liveLayoutStore(createLiveLayout(layout));
      const seen = [];
      const stop = live.subscribe((l) => seen.push(l.zones[1].blocks[1].children[0].items[0].title));
      live.apply({ contentId: 51, fields: { title: 'Typed' } });
      live.set(toLayout(structuredClone(RAW[29])));
      stop();
      live.apply({ contentId: 51, fields: { title: 'Unseen' } });
      assert.deepEqual(seen, ['First', 'Typed', 'Typed']);
    },
  },
  {
    name: 'the protocol: strict parsing, exact origins, random channels',
    async run({ assert }) {
      assert.equal(checkOrigin(PAGE), PAGE);
      assert.equal(checkOrigin('http://localhost:5173'), 'http://localhost:5173');
      for (const bad of ['*', 'http://www.example.com', 'https://www.example.com/', 'nonsense']) {
        let threw = false;
        try { checkOrigin(bad); } catch (e) { threw = e instanceof TypeError; }
        assert.ok(threw, `accepted ${bad}`);
      }
      const a = newChannel();
      assert.match(a, /^[A-Za-z0-9_-]{22}$/);
      assert.ok(a !== newChannel(), 'two channels alike');
      const ok = envelope(a, { type: 'field-input', contentId: 51, field: 'title', value: 'x', format: 'RAW' });
      assert.equal(ok.protocol, PROTOCOL);
      assert.deepEqual(parsePageMessage(structuredClone(ok)), ok);
      assert.equal(parsePageMessage({ ...ok, token: 'secret' }), null);
      assert.equal(parsePageMessage({ ...ok, value: 'x'.repeat(70_000) }), null);
      assert.equal(parseEditorMessage(ok), null);
      assert.ok(parseEditorMessage(envelope(a, { type: 'patch', contentId: 51, fields: { title: 'x' } })));
    },
  },
  {
    name: 'live edit end to end: editor and page bridges over postMessage, drafts written after the debounce, Publish publishes the newest draft',
    async run({ assert }) {
      const layout = toLayout(structuredClone(RAW[29]));
      const writer = recordingWriter();
      const session = createEditSession({ writer, debounceMs: 20 });
      const { editor, page } = windows();
      const errors = [];
      const bridge = createEditorBridge({ window: editor, frame: () => page, pageOrigin: PAGE, session, layout, onError: (e) => errors.push(e) });
      const live = createLiveLayout(layout);
      const pageBridge = createPageBridge({ window: page, parent: editor, editorOrigin: EDITOR, live });
      const fromEditor = [];
      pageBridge.listen((m) => fromEditor.push(m.type));
      bridge.hello();
      await waitFor(() => pageBridge.connected());
      assert.deepEqual([...editableFields(layout).keys()].sort(), ['51:intro', '51:title']);
      pageBridge.send({ type: 'field-input', contentId: 51, field: 'title', value: 'Edited', format: 'RAW' });
      pageBridge.send({ type: 'field-input', contentId: 99, field: 'title', value: 'Not in the layout', format: 'RAW' });
      await waitFor(() => fromEditor.includes('saved'));
      assert.equal(live.get().zones[1].blocks[1].children[0].items[0].title, 'Edited');
      assert.ok(fromEditor.includes('error'), `messages: ${fromEditor.join(',')}`);
      assert.equal(writer.calls.length, 1);
      assert.equal(writer.calls[0].input.publish, false);
      assert.deepEqual(writer.calls[0].input.fields, [{ identifier: 'title', value: 'Edited', format: 'RAW' }]);
      const published = await bridge.publish();
      assert.deepEqual(published, [{ contentId: 51, version: 2, status: 'PUBLISHED' }]);
      await waitFor(() => fromEditor.includes('published'));
      assert.ok(editor.posted.every((p) => p.targetOrigin === EDITOR), `page posted to ${editor.posted.map((p) => p.targetOrigin)}`);
      assert.ok(page.posted.every((p) => p.targetOrigin === PAGE), `editor posted to ${page.posted.map((p) => p.targetOrigin)}`);
      bridge.close();
      pageBridge.close();
      assert.equal(page.listeners.size + editor.listeners.size, 0, 'close() stops listening');
      assert.equal(errors.length, 1);
    },
  },
  {
    name: 'a forged message from another origin or window is ignored',
    async run({ assert }) {
      const layout = toLayout(structuredClone(RAW[29]));
      const writer = recordingWriter();
      const session = createEditSession({ writer, debounceMs: 10 });
      const { editor, page } = windows();
      const bridge = createEditorBridge({ window: editor, frame: () => page, pageOrigin: PAGE, session, layout });
      bridge.hello();
      await settle();
      const channel = editor.posted[0]?.data?.channel ?? page.posted[0]?.data?.channel;
      const forged = envelope(channel ?? 'abcdefgh12345678', { type: 'field-input', contentId: 51, field: 'title', value: 'Forged', format: 'RAW' });
      for (const l of [...editor.listeners]) {
        l({ data: forged, origin: 'https://evil.example.com', source: page });
        l({ data: forged, origin: PAGE, source: {} });
      }
      await settle();
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(session.dirty(), false);
      assert.equal(writer.calls.length, 0);
      bridge.close();
    },
  },
  {
    name: 'one window: a local channel saves and publishes through the session',
    async run({ assert }) {
      const layout = toLayout(structuredClone(RAW[29]));
      const writer = recordingWriter();
      const session = createEditSession({ writer, debounceMs: 10 });
      const live = createLiveLayout(layout);
      const channel = createLocalChannel({ session, live });
      const got = [];
      channel.listen((m) => got.push(m.type));
      channel.send({ type: 'field-input', contentId: 51, field: 'intro', value: 'Shorter', format: 'TEXT' });
      await waitFor(() => got.includes('saved'));
      assert.equal(fieldText(live.get().zones[1].blocks[1].children[0].items[0], 'intro'), 'Shorter');
      channel.send({ type: 'publish-request' });
      await waitFor(() => got.includes('published'));
      assert.deepEqual(writer.calls.map((c) => c.op), ['update', 'publish']);
    },
  },
];
