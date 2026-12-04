import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { defineComponent, effectScope, h, type Component } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createBlockRegistry, createLiveLayout, fetchLayout, fieldAttributes, fieldText, toLayout, type Layout } from '../src/index.js';
import { Layout as ReactLayout, UnknownBlock, useLiveLayout, Zone, type BlockProps } from '../src/react.js';
import { ExpLayout, ExpZone, UnknownBlock as VueUnknown, useLiveLayout as useVueLive, type VueBlockProps } from '../src/vue.js';
import { liveLayoutStore, svelteLayoutTree } from '../src/svelte.js';
import { astroLayoutData, attributeString, escapeHtml } from '../src/astro.js';
import { createPageBridge, envelope } from '../src/edit/index.js';
import { clientOf, EDITOR_ORIGIN, mock, windows } from './helpers.js';

async function home(): Promise<Layout> {
  const { layout } = await fetchLayout(clientOf(mock()), { urlAlias: '' }, { items: 'name ... on article { title }' });
  assert.ok(layout);
  return layout;
}

const evil = toLayout({
  id: 9,
  identifier: 'evil',
  zones: [{ identifier: 'main', blocks: [{ id: 1, definition: 'title', parameters: [{ name: 'title', value: '<img src=x onerror=alert(1)>' }] }] }],
});

// React

function ReactTitle({ block }: BlockProps): ReturnType<typeof createElement> {
  return createElement('h1', null, block.parameters['title'] ?? '');
}
function ReactList({ block, edit }: BlockProps): ReturnType<typeof createElement> {
  return createElement('ul', null, ...block.items.map((item) => createElement('li', { key: item.id, ...fieldAttributes(item, 'title', { edit }) }, fieldText(item, 'title'))));
}
function ReactColumns({ renderChildren }: BlockProps): ReturnType<typeof createElement> {
  return createElement(Fragment, null, createElement('aside', null, renderChildren('left')), createElement('main', null, renderChildren('right')));
}
const reactRegistry = createBlockRegistry({ blocks: { title: ReactTitle, list: ReactList, two_columns: ReactColumns }, fallback: UnknownBlock });

test('React: the layout, its zones and blocks, containers by placeholder, no edit attributes on a public page', async () => {
  const html = renderToStaticMarkup(createElement(ReactLayout, { layout: await home(), registry: reactRegistry }));
  assert.match(html, /^<div class="exp-layout"><div class="exp-zone exp-zone-header"><div class="exp-block exp-block-html">/);
  assert.match(html, /<h1>Welcome to the harbour<\/h1>/);
  assert.match(html, /<ul><li>Hello world<\/li><li>Second story<\/li><\/ul>/);
  assert.match(html, /<aside><div class="exp-block exp-block-text"><\/div><\/aside><main><div class="exp-block exp-block-single"><\/div><\/main>/);
  assert.ok(!html.includes('data-exp-'));
});

test('React: edit mode writes the overlay attributes; an unknown block says so in edit mode only; zones filter', async () => {
  const layout = await home();
  const html = renderToStaticMarkup(createElement(ReactLayout, { layout, registry: reactRegistry, edit: true, zones: ['main', 'nope'] }));
  assert.match(html, /^<div class="exp-layout" data-exp-layout="29"><div class="exp-zone exp-zone-main" data-exp-zone="main" data-exp-owner="29">/);
  assert.match(html, /<li data-exp-content="51" data-exp-field="title" data-exp-inline="text" data-exp-format="raw">Hello world<\/li>/);
  assert.match(html, /No component for the block &quot;text&quot;/);
  assert.ok(!html.includes('exp-zone-header'));
  const header = renderToStaticMarkup(createElement(Zone, { layout, registry: reactRegistry, edit: true, identifier: 'header' }));
  assert.match(header, /data-exp-shared="true"/);
  assert.equal(renderToStaticMarkup(createElement(Zone, { layout, registry: reactRegistry, identifier: 'nope' })), '');
});

test('React: parameters are text, never HTML', () => {
  const html = renderToStaticMarkup(createElement(ReactLayout, { layout: evil, registry: reactRegistry }));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('<img'));
});

test('React: useLiveLayout renders the layout of the store with its patches', async () => {
  const live = createLiveLayout(await home());
  live.apply({ contentId: 51, fields: { title: 'Patched <b>' } });
  function Page(): ReturnType<typeof createElement> {
    return createElement(ReactLayout, { layout: useLiveLayout(live), registry: reactRegistry, zones: ['main'] });
  }
  const html = renderToStaticMarkup(createElement(Page));
  assert.match(html, /<li>Patched &lt;b&gt;<\/li>/);
});

test('React: while a field is edited in place, its patches wait for the end of the edit; other items update at once', async () => {
  const live = createLiveLayout(await home());
  const { editor, page } = windows();
  const bridge = createPageBridge({ window: page, parent: editor, editorOrigin: EDITOR_ORIGIN, live });
  page.receive(envelope('goodchannel12345', { type: 'hello' }), EDITOR_ORIGIN, editor);
  function Page(): ReturnType<typeof createElement> {
    return createElement(ReactLayout, { layout: useLiveLayout(live), registry: reactRegistry, zones: ['main'], edit: true });
  }
  bridge.editing({ contentId: 51, field: 'title' });
  page.receive(envelope('goodchannel12345', { type: 'patch', contentId: 51, fields: { title: 'Typing' } }), EDITOR_ORIGIN, editor);
  page.receive(envelope('goodchannel12345', { type: 'patch', contentId: 52, fields: { title: 'Elsewhere' } }), EDITOR_ORIGIN, editor);
  const during = renderToStaticMarkup(createElement(Page));
  assert.match(during, />Hello world<\/li>/, 'the element under the caret is not rendered again');
  assert.match(during, />Elsewhere<\/li>/);
  bridge.editing(null);
  const after = renderToStaticMarkup(createElement(Page));
  assert.match(after, />Typing<\/li>/);
  bridge.close();
});

// Vue

const VueTitle = defineComponent({ props: { block: { type: Object, required: true } }, setup: (p) => () => h('h1', String((p.block as VueBlockProps['block']).parameters['title'] ?? '')) });
const VueList = defineComponent({
  props: { block: { type: Object, required: true }, edit: Boolean },
  setup: (p) => () => h('ul', (p.block as VueBlockProps['block']).items.map((item) => h('li', { key: item.id, ...fieldAttributes(item, 'title', { edit: p.edit }) }, fieldText(item, 'title')))),
});
const VueColumns = defineComponent({
  props: { renderChildren: { type: Function, required: true } },
  setup: (p) => () => [h('aside', (p.renderChildren as VueBlockProps['renderChildren'])('left')), h('main', (p.renderChildren as VueBlockProps['renderChildren'])('right'))],
});
const vueRegistry = createBlockRegistry<Component>({ blocks: { title: VueTitle, list: VueList, two_columns: VueColumns }, fallback: VueUnknown });

test('Vue: the layout with its zones and blocks; edit attributes in edit mode only; text is escaped', async () => {
  const layout = await home();
  const html = await renderToString(h(ExpLayout, { layout, registry: vueRegistry }));
  assert.match(html, /^<div class="exp-layout"><div class="exp-zone exp-zone-header">/);
  assert.match(html, /<h1>Welcome to the harbour<\/h1>/);
  assert.match(html, /<li>Hello world<\/li><li>Second story<\/li>/);
  assert.match(html, /<aside><div class="exp-block exp-block-text"><!----><\/div><\/aside>/);
  assert.ok(!html.includes('data-exp-'));
  const edit = await renderToString(h(ExpLayout, { layout, registry: vueRegistry, edit: true, zones: ['main'] }));
  assert.match(edit, /<div class="exp-layout" data-exp-layout="29">/);
  assert.match(edit, /<li data-exp-content="51" data-exp-field="title" data-exp-inline="text" data-exp-format="raw">Hello world<\/li>/);
  assert.match(edit, /No component for the block &quot;text&quot;/);
  const zone = await renderToString(h(ExpZone, { layout, registry: vueRegistry, edit: true, identifier: 'footer' }));
  assert.match(zone, /data-exp-zone="footer" data-exp-owner="2" data-exp-shared="true"/);
  const bad = await renderToString(h(ExpLayout, { layout: evil, registry: vueRegistry }));
  assert.ok(bad.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('Vue: useLiveLayout follows the store and stops with its scope', async () => {
  const live = createLiveLayout(await home());
  const scope = effectScope();
  const ref = scope.run(() => useVueLive(live));
  assert.ok(ref);
  live.apply({ contentId: 52, fields: { title: 'Changed' } });
  assert.equal(ref.value.zones[1]?.blocks[1]?.items[1]?.['title'], 'Changed');
  scope.stop();
  live.apply({ contentId: 52, fields: { title: 'After' } });
  assert.equal(ref.value.zones[1]?.blocks[1]?.items[1]?.['title'], 'Changed');
});

// Svelte and Astro

test('Svelte: the render tree and the store contract', async () => {
  const layout = await home();
  const tree = svelteLayoutTree(layout, createBlockRegistry({ blocks: { title: 'Title' }, fallback: 'Unknown' }), { edit: true });
  assert.equal(tree.zone('main')?.blocks[0]?.component, 'Title');
  const store = liveLayoutStore(layout);
  assert.equal(liveLayoutStore(store), store);
  const values: number[] = [];
  const stop = store.subscribe((l) => values.push(l.id));
  stop();
  assert.deepEqual(values, [29]);
});

test('Astro: escaping, attribute strings, and the data of a public page and of a preview', async () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(attributeString({ 'data-exp-block': '1"><script>' }), ' data-exp-block="1&quot;&gt;&lt;script&gt;"');
  assert.throws(() => attributeString({ 'onclick x': '1' }), TypeError);
  const layout = await home();
  const registry = createBlockRegistry({ blocks: {}, fallback: 'Unknown' });
  const page = astroLayoutData(layout, registry, ['c51'], { cdn: 'fastly' });
  assert.deepEqual(page.cacheTags, ['c51', 'exp-layout-29', 'exp-layout-2']);
  assert.equal(page.headers['Surrogate-Key'], 'c51 exp-layout-29 exp-layout-2');
  assert.deepEqual(page.tree.attributes, {});
  const preview = astroLayoutData(layout, registry, ['c51'], { edit: true });
  assert.deepEqual(preview.cacheTags, []);
  assert.deepEqual(preview.headers, { 'Cache-Control': 'private, no-store' });
  assert.equal(preview.tree.attributes['data-exp-layout'], '29');
});
