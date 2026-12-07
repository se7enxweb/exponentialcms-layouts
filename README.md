# @exponentialcms/layouts

[![CI](https://github.com/se7enxweb/exponentialcms-layouts/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-layouts/actions/workflows/ci.yml) [![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue)](LICENSING.md)

Exponential Layouts, the page builder of [Exponential](https://github.com/se7enxweb/exponential), for front ends
written in React, Vue, Svelte or Astro: a typed layout, zone and block model read through the GraphQL API, a block
component registry with a fallback, zone linking as the kernel defines it, and cache tags and headers for the page.
With `./edit` it adds a click-to-edit overlay for editors that writes **drafts**, updates the page over `postMessage`
**without a reload**, and publishes only with a separate **Publish** button. For developers of headless front ends of
an Exponential site, and of editing tools around it.

## Install

> Not on npm yet: until the first release, install from GitHub with
> `npm i github:se7enxweb/exponentialcms-layouts` (and the peers the same way).

```bash
npm i @exponentialcms/layouts @exponentialcms/client @exponentialcms/query
npm i @exponentialcms/write   # live edit (./edit) only
```

| Peer dependency | Version | Needed for |
| --- | --- | --- |
| `@exponentialcms/client` | `^1.0.0` | always |
| `@exponentialcms/query` | `^1.0.0` | always (checks the item selection) |
| `@exponentialcms/write` | `^1.0.0` (optional) | live edit: the writer of the edit session |
| `react` | `>=18` (optional) | `./react` |
| `vue` | `^3.4.0` (optional) | `./vue` |

`./svelte` and `./astro` need no compiler from this package: copy the components of [examples/](examples/).

The server is Exponential 6.0.15 or later (main) with the GraphQL API switched on in the siteaccess
(`./console exp:graphql:enable --siteaccess=site --apply`) and the explayouts extension active (it is by default). Its
schema extension `expGraphQLLayoutsExtension` (`graphql.ini [GraphQLSettings] SchemaExtensionList[]`, on by default)
adds the root query `layout` and `Location.layout`. Live edit also needs the mutations (`MutationsEnabled=enabled`,
the default) and an editor with `content/edit`.

## Quick start

```ts
import { createClient } from '@exponentialcms/client';
import { createBlockRegistry, fetchLayout, layoutResponseHeaders, renderTree } from '@exponentialcms/layouts';

const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });
const { layout, cacheTags } = await fetchLayout(client, { urlAlias: 'fit-healthy' }, { items: 'name url ... on ng_article { title }' });

// a registry maps block definitions (or definition:viewType) to whatever renders them; here plain functions
type Render = (parameters: Readonly<Record<string, string | null>>) => string;
const registry = createBlockRegistry<Render>({ blocks: { title: (p) => `<h1>${p['title'] ?? ''}</h1>` }, fallback: () => '' });

if (layout) {
  const tree = renderTree(layout, registry);
  for (const zone of tree.zones) for (const node of zone.blocks) console.log(zone.zone.identifier, node.component(node.block.parameters));
}
const headers = layoutResponseHeaders(cacheTags, { cdn: 'cloudflare' });
```

React:

```tsx
import { createBlockRegistry, fetchLayout } from '@exponentialcms/layouts';
import { Layout, UnknownBlock, type BlockProps } from '@exponentialcms/layouts/react';

function Title({ block }: BlockProps) {
  return <h1>{block.parameters['title']}</h1>;
}
const registry = createBlockRegistry({ blocks: { title: Title, 'list:grid': Grid }, fallback: UnknownBlock });

export async function Page() {
  const { layout } = await fetchLayout(client, { urlAlias: 'fit-healthy' });
  return layout ? <Layout layout={layout} registry={registry} /> : null;
}
```

Vue:

```ts
import { defineComponent, h, type Component, type PropType } from 'vue';
import { createBlockRegistry, type LayoutBlock } from '@exponentialcms/layouts';
import { ExpLayout, UnknownBlock } from '@exponentialcms/layouts/vue';

const Title = defineComponent({
  props: { block: { type: Object as PropType<LayoutBlock>, required: true } },
  setup: (props) => () => h('h1', props.block.parameters['title'] ?? ''),
});
const registry = createBlockRegistry<Component>({ blocks: { title: Title }, fallback: UnknownBlock });
const vnode = h(ExpLayout, { layout, registry });
```

Svelte 4, or Svelte 5 in its non-runes mode (copy `examples/svelte/*.svelte`; the package needs no Svelte compiler):

```svelte
<script lang="ts">
  import { liveLayoutStore } from '@exponentialcms/layouts/svelte';
  import Layout from './Layout.svelte';
  export let layout;
  const live = liveLayoutStore(layout);
</script>
<Layout layout={$live} {registry} />
```

Astro (copy `examples/astro/*.astro`; it also sets the cache headers):

```astro
---
const { layout, cacheTags } = await fetchLayout(client, { urlAlias: Astro.params.path ?? '' });
---
{layout && <Layout layout={layout} registry={registry} cacheTags={cacheTags} />}
```

Live edit (the editor window shows the page in a frame):

```ts
// editor window
import { createWriter } from '@exponentialcms/write';
import { fetchLayout } from '@exponentialcms/layouts';
import { createEditorBridge, createEditSession } from '@exponentialcms/layouts/edit';

const { layout } = await fetchLayout(editorClient, { urlAlias: 'fit-healthy' }, { items: 'name ... on ng_article { title intro { text } }' });
const session = createEditSession({ writer: createWriter(editorClient), reader: editorClient });
const frame = document.querySelector('iframe')!;
// edits are accepted only of fields of the layout the editor read itself
const bridge = createEditorBridge({ window, frame: () => frame.contentWindow, pageOrigin: 'https://www.example.com', session, layout: layout! });
frame.addEventListener('load', () => bridge.hello());
publishButton.addEventListener('click', () => void bridge.publish());
```

```ts
// the page, in edit mode
import { createLiveLayout } from '@exponentialcms/layouts';
import { createPageBridge, defineLiveEditElement, type LiveEditElement } from '@exponentialcms/layouts/edit';

const live = createLiveLayout(layout);           // render with useLiveLayout(live) and edit={true}
defineLiveEditElement(window);
const overlay = document.createElement('exp-live-edit') as LiveEditElement;
overlay.channel = createPageBridge({ window, parent: window.parent, editorOrigin: 'https://editor.example.com', live });
document.body.append(overlay);
```

The whole how-to: [docs/guide.md](docs/guide.md).

## API reference

Every export of every entry point, with its signature and a type-checked example:
**[docs/api-reference.md](docs/api-reference.md)** (generated from the TSDoc of `src/` by `npm run docs:api`). The
main exports:

| Export | What it does |
| --- | --- |
| `layoutQuery(by, { items, depth })` | the layout query; the lookup only as a variable, the item selection checked |
| `fetchLayout(client, by, options)` | reads a layout: `{ layout, cacheTags }` (typed model) |
| `toLayout(raw)` | the typed model from an API answer (parameters as an object, blocks in order) |
| `zoneOf`, `childrenByPlaceholder`, `walkBlocks` | find zones, a container's children by placeholder, every block |
| `createBlockRegistry({ blocks, fallback })` | components by `definition` or `definition:viewType`, with a fallback |
| `isLinkedZone`, `zoneOwner`, `linkedLayoutIds` | zone linking: both halves, blocks of a linked zone belong to the shared layout |
| `layoutCacheTags(layout, serverTags, linked)`, `linkChainLayoutIds` | the answer's tags plus `exp-layout-<id>` of the layout and every layout its link chains reach |
| `layoutResponseHeaders(tags, { preview, cdn })` | `Cache-Control` and the CDN tag header; `private, no-store` for a preview |
| `renderTree(layout, registry, { edit })` | the framework-neutral render tree with owners and edit attributes |
| `fieldAttributes(item, field, { edit })`, `fieldFormatOf`, `fieldText` | make a field editable in the overlay (with its format); read a field as text |
| `applyContentPatch`, `createLiveLayout` | apply live edits; the store the page re-renders from (a Svelte store too) |
| `./react`: `Layout`, `Zone`, `UnknownBlock`, `useLiveLayout` | React components and the live hook |
| `./vue`: `ExpLayout`, `ExpZone`, `UnknownBlock`, `useLiveLayout` | Vue components and the live ref |
| `./svelte`: `svelteLayoutTree`, `liveLayoutStore` | the tree for `examples/svelte/Layout.svelte`, the store |
| `./astro`: `astroLayoutData`, `attributeString`, `escapeHtml` | the tree, tags and headers for `examples/astro/Layout.astro` |
| `./edit`: `createEditSession`, `PublishError`, `ConcurrentEditError` | collects field edits, writes drafts (`updateContent(publish: false)`), publishes, refuses over a concurrent publish |
| `./edit`: `editableFields(layout, fields)` | the (content, field) pairs and formats the editor accepts |
| `./edit`: `createEditorBridge`, `createPageBridge`, `createLocalChannel` | the two ends of `postMessage`, or one window |
| `./edit`: `defineLiveEditElement(window)` | the `<exp-live-edit>` overlay with Publish and Discard |
| `./edit`: `parsePageMessage`, `parseEditorMessage`, `checkOrigin`, `PROTOCOL` | the strict protocol |
| `./edit`: `detectKernelPieces`, `KernelPieceMissingError`, `KERNEL_PIECES` | the guards of what the kernel does not offer yet |

## What works today, and what waits for the kernel

Works: rendering every published layout, linked zones, containers and manual collections; inline editing of the text
fields of a block's items as drafts; the live preview without a reload; Publish. Waits for the kernel (each guarded,
see [docs/design.md](docs/design.md#missing-kernel-pieces)): editing block parameters and view types, layout drafts
and their publishing, a server-side preview of a layout draft, dynamic collections, layout cache tags and events.

## Configuration

| Option | Of | Type | Default | What it does |
| --- | --- | --- | --- | --- |
| `items` | `layoutQuery`, `fetchLayout` | `string` | `'name url'` | the GraphQL selection of each item of a block's collection (`id` is always added); code you write, never visitor input |
| `depth` | `layoutQuery`, `fetchLayout` | `number` (0 to 8) | `3` | how deep containers nest |
| `operationName` | `layoutQuery`, `fetchLayout` | `string` | `'ExponentialLayout'` | the name of the operation |
| `followLinks` | `fetchLayout` | `boolean` | `true` | read the layouts linked zones reach, so the cache tags name every one of them |
| `signal` | `fetchLayout` | `AbortSignal` | none | cancels the requests |
| `preview` | `layoutResponseHeaders` | `boolean` | `false` | `Cache-Control: private, no-store` and no tag header |
| `cdn` | `layoutResponseHeaders` | `CdnName` | `'exponential'` | the CDN whose tag header to write |
| `prefix` | `layoutResponseHeaders` | `string` | `''` | a prefix for every tag, to share one CDN between sites |
| `sMaxAge` | `layoutResponseHeaders` | `number` | `300` | seconds a shared cache may keep the page |
| `edit` | `renderTree`, the components | `boolean` | `false` | write the `data-exp-*` attributes of the overlay |
| `writer` | `createEditSession` | `DraftWriter` | required | writes drafts and publishes (`createWriter(client)` of `@exponentialcms/write`) |
| `reader` | `createEditSession` | client | none | turns on the check for concurrent editors before Publish |
| `language` | `createEditSession` | `string` | the content's main language | the language of the drafts |
| `debounceMs` | `createEditSession` | `number` | `800` | the pause after the last keystroke before a draft is written |
| `maxContents` | `createEditSession` | `number` | `50` | the most contents one session edits |
| `pieces` | `createEditSession` | `KernelPieces` | none | the kernel pieces the site offers (`detectKernelPieces()`) |
| `pageOrigin` / `editorOrigin` | the bridges | `string` | required | the exact origin of the other window (https, or http on localhost) |
| `layout` / `fields` | `createEditorBridge` | `Layout` / `Record<string, FieldFormat>` | none | the only fields the editor accepts edits of |
| `pagePublish` | `createEditorBridge` | `{ confirm }` | off | lets the page's Publish button publish, confirmed each time |
| `maxMessagesPerSecond` | `createEditorBridge` | `number` | `60` | messages from the page over this are dropped |

## Errors

| Error | Thrown by | When |
| --- | --- | --- |
| `TypeError` | `layoutQuery`, `fetchLayout` | a lookup that is not exactly one of `id`, `identifier`, `urlAlias`; a bad `depth` or operation name; an item selection `checkSelection` refuses |
| `TypeError` | `createBlockRegistry`, `layoutResponseHeaders`, `attributeString` | a registry key that is not `definition` or `definition:viewType`; a bad `sMaxAge`; an attribute name that is not one |
| `TypeError` | `checkOrigin`, the bridges | an origin that is not exactly `scheme://host[:port]`, https (or http on localhost); never `*` |
| `TypeError`, `RangeError` | `EditSession.setField` | an id, field, value or format that is not one; more contents than `maxContents` |
| `ExponentialError` and its subclasses (of `@exponentialcms/client`) | `fetchLayout`, `detectKernelPieces`, the session | the request failed (network, timeout, HTTP status, GraphQL errors); `detectKernelPieces` answers an empty set instead |
| `KernelPieceMissingError` | `./edit` | a feature needs a kernel piece the site does not offer (`piece`, `signature`) |
| `ConcurrentEditError` | `EditSession.publish`, `EditorBridge.publish` | someone published one of the contents after the session started editing it; nothing was published (`contentIds`) |
| `PublishError` | `EditSession.publish`, `EditorBridge.publish` | publishing stopped part way (`results`: what was published; the rest stay drafts) |

The editor bridge answers a refused page message with an `error` message to the page instead of throwing:
`NOT_EDITABLE`, `FORMAT_MISMATCH`, `RATE_LIMITED`, `PUBLISH_FROM_PAGE_OFF`, `CONFLICT`, `PUBLISH_PARTLY_FAILED`,
`WRITE_FAILED`. Malformed messages and messages from another origin or window are dropped without an answer.

## Runtime compatibility

| Runtime | Supported | Tested in CI |
| --- | --- | --- |
| Node.js | 20, 22, 24 | yes (unit tests, docs; runtime cases on 22) |
| Bun | 1.x | yes (runtime cases, Bun 1.4) |
| Deno | 2.x | yes (runtime cases, Deno 2.9) |
| Cloudflare Workers (workerd) | current | yes (runtime cases in workerd through Miniflare) |
| Browsers | current Chrome, Firefox, Safari, Edge | not tested in CI (the overlay and the bridges use standard DOM APIs, custom elements and `postMessage`; their unit tests run on a DOM in Node.js) |
| React | 18, 19 | yes, 19 (server rendering in the unit tests) |
| Vue | 3.4 and later | yes, 3.5 (server rendering in the unit tests) |
| Svelte, Astro | Svelte 4 and 5 (non-runes), Astro 4 and later | the helpers yes; the example components in `examples/` are not compiled in CI |
| TypeScript | 5.x (built with 5.9) | yes |
| Module formats | ESM and CommonJS, both typed | yes (publint, arethetypeswrong) |
| Exponential | 6.0.15 or later (main) | not tested in CI against a site (the model follows the kernel's layout schema) |

The runtime cases ([test/runtime/cases.mjs](test/runtime/cases.mjs)) read a layout through `@exponentialcms/client`
over real HTTP and cover the model, the render tree, zone linking, cache tags and headers, live patches and the live
edit protocol and session, in each runtime.

## Security

- **Reading is anonymous or with a public read key.** A layout is public; its items are what the request's user may
  read. A personal API key (`expk_...`) never goes into a browser bundle.
- **Live edit writes with an editor's rights.** The writer of the edit session runs as the signed-in editor: in a
  browser, give it a bearer token of that user or a client that talks to your own server route forwarding the user's
  session, never an API key. Render the edit view only behind your preview route, for editors.
- **Drafts, then a separate Publish.** Editing writes drafts only (`updateContent(publish: false)`); only the editor's
  Publish button publishes. A Publish asked by the page is off unless the editor allows it and confirms each time.
  Before Publish the session checks that nobody published the content in between (with a `reader`), and refuses with
  `ConcurrentEditError`.
- **`postMessage` with exact origins.** Messages go only to the exact origin given (never `*`); a message is accepted
  only from that origin **and** that window, on the session's channel, and only with exactly the protocol's shape (an
  unknown key drops it, so no token can ride along). No message carries a token, key or password; the overlay holds
  no credentials.
- **The editor does not trust the page**: it accepts edits only of (content, field) pairs of the layout it read
  itself, in their format, at a bounded rate. See [docs/design.md](docs/design.md#26-trust-boundary).
- GraphQL values go only as variables; item selections are checked (`checkSelection`). Every renderer writes text,
  never HTML; the overlay reads `textContent` and pastes plain text only.
- Preview and edit pages are `private, no-store` with no CDN tag header, so a draft never lands in a shared cache.

## Related packages

- [@exponentialcms/client](https://github.com/se7enxweb/exponentialcms-client): the GraphQL client every read goes through
- [@exponentialcms/query](https://github.com/se7enxweb/exponentialcms-query): typed content queries; checks the item selection
- [@exponentialcms/write](https://github.com/se7enxweb/exponentialcms-write): the writer of live edit (drafts, publish)
- [@exponentialcms/realtime](https://github.com/se7enxweb/exponentialcms-realtime): live updates and cache invalidation
- [@exponentialcms/react](https://github.com/se7enxweb/exponentialcms-react), [@exponentialcms/vue](https://github.com/se7enxweb/exponentialcms-vue),
  [@exponentialcms/sveltekit](https://github.com/se7enxweb/exponentialcms-sveltekit), [@exponentialcms/astro](https://github.com/se7enxweb/exponentialcms-astro): the framework integrations

## Documentation

| | |
| --- | --- |
| [Guide](docs/guide.md) | reading layouts, block components per framework, linked zones, caching, live edit |
| [Design](docs/design.md) | what the server offers, the live edit protocol and trust boundary, the kernel pieces live edit can use |
| [API reference](docs/api-reference.md) | every export, generated from the source |
| [Examples](examples/) | Svelte and Astro components |
| [CHANGELOG](CHANGELOG.md) | what changed |

Exponential itself: [doc.exponential.earth](https://doc.exponential.earth/) and
[github.com/se7enxweb/exponential](https://github.com/se7enxweb/exponential).

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). The checks before a pull request:

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build && npm run docs:check
```

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).

The peer packages this one works with (`@exponentialcms/client`, `@exponentialcms/query`, `@exponentialcms/write`,
and React or Vue) come under their own licenses, which apply to them as you install them; the `@exponentialcms`
packages are moving to the same three-way license.
