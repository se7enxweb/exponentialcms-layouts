import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyContentPatch,
  childrenByPlaceholder,
  createBlockRegistry,
  createLiveLayout,
  fetchLayout,
  fieldAttributes,
  fieldText,
  isLinkedZone,
  layoutCacheTags,
  layoutQuery,
  layoutResponseHeaders,
  fieldFormatOf,
  linkChainLayoutIds,
  linkedLayoutIds,
  renderTree,
  toLayout,
  walkBlocks,
  zoneOf,
  zoneOwner,
  type Layout,
} from '../src/index.js';
import { createMockServer, exampleSite } from '@exponentialcms/mock';
import { clientOf, mock } from './helpers.js';

async function home(): Promise<{ layout: Layout; cacheTags: string[] }> {
  const { layout, cacheTags } = await fetchLayout(clientOf(mock()), { urlAlias: '' }, { items: 'name url ... on article { title short_title }' });
  assert.ok(layout);
  return { layout, cacheTags };
}

test('layoutQuery puts the lookup in a variable, never in the document', () => {
  const evil = 'x") { id } } mutation { deleteContent(id: 1) { status } } #';
  const { query, variables } = layoutQuery({ urlAlias: evil });
  assert.ok(!query.includes(evil));
  assert.ok(!query.includes('deleteContent'));
  assert.deepEqual(variables, { urlAlias: evil });
  assert.match(query, /^query ExponentialLayout\(\$urlAlias: String!\) \{ layout\(urlAlias: \$urlAlias\)/);
  assert.deepEqual(layoutQuery({ id: 29 }).variables, { id: 29 });
  assert.match(layoutQuery({ identifier: 'home' }).query, /\$identifier: String!/);
});

test('layoutQuery: exactly one lookup, a checked selection, a bounded depth, a GraphQL operation name', () => {
  assert.throws(() => layoutQuery({ id: 29, identifier: 'home' } as unknown as { id: number }), /exactly one/);
  assert.throws(() => layoutQuery({} as unknown as { id: number }), /exactly one/);
  assert.throws(() => layoutQuery({ id: 0 }), /positive integer/);
  assert.throws(() => layoutQuery({ identifier: '' }), /non-empty/);
  assert.throws(() => layoutQuery({ id: 1 }, { items: 'name } } mutation { x' }), TypeError);
  assert.throws(() => layoutQuery({ id: 1 }, { items: 'name # comment' }), TypeError);
  assert.throws(() => layoutQuery({ id: 1 }, { depth: 9 }), /depth/);
  assert.throws(() => layoutQuery({ id: 1 }, { operationName: 'a b' }), /operationName/);
  const flat = layoutQuery({ id: 1 }, { depth: 0 }).query;
  assert.ok(!flat.includes('children'));
  const deep = layoutQuery({ id: 1 }, { depth: 2 }).query;
  assert.equal(deep.split('children {').length - 1, 2);
});

test('fetchLayout: the typed model of the front page, zones in order, linked zones with the shared blocks', async () => {
  const { layout, cacheTags } = await home();
  assert.equal(layout.id, 29);
  assert.equal(layout.identifier, 'home');
  assert.equal(layout.shared, false);
  assert.deepEqual(layout.zones.map((z) => z.identifier), ['header', 'main', 'footer']);
  const header = zoneOf(layout, 'header');
  assert.equal(header?.linkedLayoutId, 2);
  assert.equal(header?.blocks[0]?.definition, 'html');
  const main = zoneOf(layout, 'main');
  const [title, list, columns] = main?.blocks ?? [];
  assert.equal(title?.parameters['title'], 'Welcome to the harbour');
  assert.equal(title?.collectionType, null);
  assert.equal(list?.collectionType, 'manual');
  assert.deepEqual(list?.items.map((i) => [i.id, i['title']]), [[51, 'Hello world'], [52, 'Second story']]);
  assert.ok(columns);
  const byPlaceholder = childrenByPlaceholder(columns);
  assert.deepEqual(Object.keys(byPlaceholder).sort(), ['left', 'right']);
  assert.equal(byPlaceholder['right']?.[0]?.items[0]?.['name'], 'About');
  assert.ok(cacheTags.includes('c51'));
  assert.ok(cacheTags.includes('exp-layout-29'));
  assert.ok(cacheTags.includes('exp-layout-2'));
});

test('fetchLayout: no layout for a page without a rule; a dynamic collection has no items', async () => {
  const client = clientOf(mock());
  assert.equal((await fetchLayout(client, { urlAlias: 'about' })).layout, null);
  const news = (await fetchLayout(client, { urlAlias: 'news/hello-world' })).layout;
  assert.equal(news?.identifier, 'section');
  assert.equal(zoneOf(news as Layout, 'main')?.blocks[0]?.collectionType, 'dynamic');
  assert.deepEqual(zoneOf(news as Layout, 'main')?.blocks[0]?.items, []);
});

test('toLayout: empty strings become null, one half of a link is no link, items without id and blocks sort by position', () => {
  const layout = toLayout({
    id: 1,
    identifier: 'x',
    name: '',
    zones: [
      { identifier: 'a', linkedLayoutId: 5, linkedZone: '', blocks: [
        { id: 2, definition: 'text', position: 1, parameters: [{ name: '__proto__', value: 'p' }, { name: 'content', value: 'b' }] },
        { id: 1, definition: 'title', position: 0, viewType: '', items: [{ name: 'no id' }, { id: 7, name: 'ok' }, null] },
      ] },
    ],
  });
  assert.equal(layout.name, null);
  const zone = layout.zones[0];
  assert.equal(zone?.linkedLayoutId, null);
  assert.equal(isLinkedZone(zone as NonNullable<typeof zone>), false);
  assert.deepEqual(zone?.blocks.map((b) => b.id), [1, 2]);
  assert.equal(zone?.blocks[0]?.viewType, null);
  assert.deepEqual(zone?.blocks[0]?.items, [{ id: 7, name: 'ok' }]);
  assert.equal(zone?.blocks[1]?.parameters['content'], 'b');
  assert.equal(Object.getPrototypeOf(zone?.blocks[1]?.parameters), null);
  assert.ok(Object.isFrozen(zone?.blocks[1]?.parameters));
});

test('zone linking: both halves, the owner of a linked zone is the shared layout, linked ids once', async () => {
  const { layout } = await home();
  assert.equal(isLinkedZone({ linkedLayoutId: 2, linkedZone: 'header' }), true);
  assert.equal(isLinkedZone({ linkedLayoutId: 2, linkedZone: null }), false);
  assert.equal(isLinkedZone({ linkedLayoutId: null, linkedZone: 'header' }), false);
  assert.deepEqual(zoneOwner(layout, layout.zones[0] as NonNullable<(typeof layout.zones)[0]>), { layoutId: 2, zone: 'header', shared: true });
  assert.deepEqual(zoneOwner(layout, layout.zones[1] as NonNullable<(typeof layout.zones)[0]>), { layoutId: 29, zone: 'main', shared: false });
  assert.deepEqual(linkedLayoutIds(layout), [2]);
  assert.deepEqual(layoutCacheTags(layout, ['c1', 'c1']), ['c1', 'exp-layout-29', 'exp-layout-2']);
});

test('the block registry: definition:viewType before definition before the fallback; keys are checked', () => {
  const registry = createBlockRegistry({ blocks: { list: 'list', 'list:grid': 'grid' }, fallback: 'fallback' });
  assert.equal(registry.resolve({ definition: 'list', viewType: 'grid' }), 'grid');
  assert.equal(registry.resolve({ definition: 'list', viewType: 'list' }), 'list');
  assert.equal(registry.resolve({ definition: 'list', viewType: null }), 'list');
  assert.equal(registry.resolve({ definition: 'gallery', viewType: null }), 'fallback');
  assert.equal(registry.has({ definition: 'gallery', viewType: null }), false);
  const more = registry.with('gallery', 'gallery');
  assert.equal(more.resolve({ definition: 'gallery', viewType: null }), 'gallery');
  assert.equal(registry.has({ definition: 'gallery', viewType: null }), false, 'with() leaves the registry as it was');
  assert.deepEqual(more.keys(), ['list', 'list:grid', 'gallery']);
  assert.throws(() => createBlockRegistry({ blocks: { 'a b': 1 }, fallback: 0 }), TypeError);
  assert.throws(() => registry.with('list:grid:x', 'x'), TypeError);
});

test('renderTree: components, owners, placeholders, and edit attributes only in edit mode', async () => {
  const { layout } = await home();
  const registry = createBlockRegistry({ blocks: { title: 'T', two_columns: 'C' }, fallback: '?' });
  const plain = renderTree(layout, registry);
  assert.deepEqual(plain.attributes, {});
  assert.deepEqual(plain.zone('main')?.blocks[0]?.attributes, {});
  const tree = renderTree(layout, registry, { edit: true });
  assert.deepEqual(tree.attributes, { 'data-exp-layout': '29' });
  const header = tree.zone('header');
  assert.deepEqual(header?.attributes, { 'data-exp-zone': 'header', 'data-exp-owner': '2', 'data-exp-shared': 'true' });
  assert.equal(header?.blocks[0]?.editable, false);
  assert.equal(header?.blocks[0]?.attributes['data-exp-shared'], 'true');
  const main = tree.zone('main');
  assert.deepEqual(main?.blocks.map((b) => b.component), ['T', '?', 'C']);
  assert.deepEqual(main?.blocks[0]?.attributes, { 'data-exp-block': '10', 'data-exp-definition': 'title', 'data-exp-owner': '29' });
  assert.equal(main?.blocks[2]?.placeholders['left']?.[0]?.block.id, 13);
  assert.equal(main?.blocks[2]?.children.length, 2);
  assert.equal(tree.zone('nope'), undefined);
  assert.equal([...walkBlocks(layout)].length, 7);
});

test('fieldAttributes and fieldText', () => {
  assert.deepEqual(fieldAttributes({ id: 51 }, 'title'), {});
  assert.deepEqual(fieldAttributes({ id: 51 }, 'title', { edit: true }), { 'data-exp-content': '51', 'data-exp-field': 'title', 'data-exp-inline': 'text' });
  assert.deepEqual(fieldAttributes({ id: 51, title: 'T' }, 'title', { edit: true }), { 'data-exp-content': '51', 'data-exp-field': 'title', 'data-exp-inline': 'text', 'data-exp-format': 'raw' });
  assert.equal(fieldAttributes({ id: 51, intro: { html: '<p>x</p>' } }, 'intro', { edit: true })['data-exp-format'], 'text');
  assert.equal(fieldAttributes({ id: 51 }, 'intro', { edit: true, format: 'text' })['data-exp-format'], 'text');
  assert.deepEqual(fieldAttributes({ id: 51 }, 'intro', { edit: true, inline: false }), { 'data-exp-content': '51', 'data-exp-field': 'intro' });
  assert.throws(() => fieldAttributes({ id: 1 }, '"><script>', { edit: true }), TypeError);
  assert.equal(fieldText({ id: 1, title: 'A' }, 'title'), 'A');
  assert.equal(fieldText({ id: 1, n: 3 }, 'n'), '3');
  assert.equal(fieldText({ id: 1, intro: { text: 'T', html: '<p>T</p>' } }, 'intro'), 'T');
  assert.equal(fieldText({ id: 1, other: { a: 1 } }, 'other'), '');
  assert.equal(fieldText({ id: 1 }, 'missing'), '');
});

test('applyContentPatch: every item of the content, nested too; untouched parts keep their identity; id and prototype keys are never written', async () => {
  const { layout } = await home();
  const fields = JSON.parse('{"title":"New","id":"999","__proto__":"x"}') as Record<string, string>;
  const next = applyContentPatch(layout, { contentId: 51, fields });
  assert.notEqual(next, layout);
  const item = zoneOf(next, 'main')?.blocks[1]?.items[0];
  assert.equal(item?.['title'], 'New');
  assert.equal(item?.id, 51);
  assert.equal(Object.getPrototypeOf(item), Object.prototype);
  assert.equal(zoneOf(layout, 'main')?.blocks[1]?.items[0]?.['title'], 'Hello world', 'the old layout is unchanged');
  assert.equal(zoneOf(next, 'header'), zoneOf(layout, 'header'));
  assert.equal(zoneOf(next, 'main')?.blocks[0], zoneOf(layout, 'main')?.blocks[0]);
  const nested = applyContentPatch(layout, { contentId: 53, fields: { name: 'About us' } });
  assert.equal(zoneOf(nested, 'main')?.blocks[2]?.children[1]?.items[0]?.['name'], 'About us');
  assert.equal(applyContentPatch(layout, { contentId: 4242, fields: { title: 'x' } }), layout);
});

test('createLiveLayout: subscribe calls at once (the Svelte store contract), patches are kept over a fresh answer, reset forgets them', async () => {
  const { layout } = await home();
  const live = createLiveLayout(layout);
  const seen: string[] = [];
  const stop = live.subscribe((l) => seen.push(String(zoneOf(l, 'main')?.blocks[1]?.items[0]?.['title'])));
  live.apply({ contentId: 51, fields: { title: 'One' } });
  live.apply({ contentId: 4242, fields: { title: 'none' } });
  live.set(layout);
  assert.equal(zoneOf(live.get(), 'main')?.blocks[1]?.items[0]?.['title'], 'One');
  live.reset();
  stop();
  live.apply({ contentId: 51, fields: { title: 'Two' } });
  assert.deepEqual(seen, ['Hello world', 'One', 'One', 'Hello world']);
});

test('layoutResponseHeaders: a preview is private and has no tags; a public page has s-maxage and the CDN header', () => {
  assert.deepEqual(layoutResponseHeaders(['c51', 'exp-layout-29'], { preview: true }), { 'Cache-Control': 'private, no-store' });
  assert.deepEqual(layoutResponseHeaders(['c51', 'exp-layout-29'], { cdn: 'cloudflare', sMaxAge: 60 }), { 'Cache-Control': 'public, max-age=0, s-maxage=60', 'Cache-Tag': 'c51,exp-layout-29' });
  assert.equal(layoutResponseHeaders(['c1', 'l2'])['X-Exponential-Cache-Tags'], 'c1 l2');
  assert.throws(() => layoutResponseHeaders([], { sMaxAge: -1 }), TypeError);
});

test('fieldFormatOf: raw for strings and numbers, text for rich text, nothing for other values', () => {
  assert.equal(fieldFormatOf('a'), 'raw');
  assert.equal(fieldFormatOf(3), 'raw');
  assert.equal(fieldFormatOf({ text: 'a' }), 'text');
  assert.equal(fieldFormatOf({ html: '<p>a</p>' }), 'text');
  assert.equal(fieldFormatOf({ xml: '<section/>' }), 'text');
  assert.equal(fieldFormatOf(null), undefined);
  assert.equal(fieldFormatOf([]), undefined);
  assert.equal(fieldFormatOf({ url: 'x' }), undefined);
});

test('link chains: followed through the layouts given, with a seen-list; fetchLayout reads them and tags every layout reached', async () => {
  const chained = toLayout({ id: 1, identifier: 'page', zones: [{ identifier: 'header', linkedLayoutId: 2, linkedZone: 'header' }, { identifier: 'loop', linkedLayoutId: 3, linkedZone: 'z' }] });
  const two = toLayout({ id: 2, identifier: 'a', zones: [{ identifier: 'header', linkedLayoutId: 5, linkedZone: 'brand' }] });
  const three = toLayout({ id: 3, identifier: 'b', zones: [{ identifier: 'z', linkedLayoutId: 4, linkedZone: 'z' }] });
  const four = toLayout({ id: 4, identifier: 'c', zones: [{ identifier: 'z', linkedLayoutId: 3, linkedZone: 'z' }] });
  assert.deepEqual(linkChainLayoutIds(chained), [2, 3], 'the first hop needs nothing');
  assert.deepEqual(linkChainLayoutIds(chained, [two, three, four]), [2, 5, 3, 4]);
  assert.deepEqual(layoutCacheTags(chained, [], [two, three, four]), ['exp-layout-1', 'exp-layout-2', 'exp-layout-5', 'exp-layout-3', 'exp-layout-4']);

  const site = exampleSite()
    .layout({ id: 40, identifier: 'brand', shared: true, zones: [{ identifier: 'logo', blocks: [{ id: 400, definition: 'html' }] }] })
    .layout({ id: 41, identifier: 'chain', shared: true, zones: [{ identifier: 'header', linkedLayoutId: 40, linkedZone: 'logo' }] })
    .layout({ id: 42, identifier: 'chained_page', zones: [{ identifier: 'header', linkedLayoutId: 41, linkedZone: 'header' }] });
  const server = createMockServer({ site });
  const fetched = await fetchLayout(clientOf(server), { id: 42 });
  assert.deepEqual(zoneOf(fetched.layout as Layout, 'header')?.blocks.map((b) => b.id), [400], 'the server resolved the chain');
  assert.deepEqual(fetched.linkedLayouts.map((l) => l.id), [41, 40]);
  assert.ok(fetched.cacheTags.includes('exp-layout-40'));
  const quick = await fetchLayout(clientOf(server), { id: 42 }, { followLinks: false });
  assert.deepEqual(quick.linkedLayouts, []);
  assert.ok(!quick.cacheTags.includes('exp-layout-40'));
});
