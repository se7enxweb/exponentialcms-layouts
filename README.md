# @exponentialcms/layouts

[![CI](https://github.com/se7enxweb/exponentialcms-layouts/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-layouts/actions/workflows/ci.yml)

Exponential Layouts, the page builder of [Exponential](https://github.com/se7enxweb/exponential), in React, Vue, Svelte
and Astro: a typed layout, zone and block model, a block component registry with a fallback, zone linking as the
kernel defines it, and cache tags. With `./edit`: a click-to-edit overlay that writes **drafts**, updates the page over
`postMessage` **without a reload**, and publishes only with a separate **Publish** button.

> Status: 1.0.0, not published yet. Peers: `@exponentialcms/client`, `@exponentialcms/query`; optional
> `@exponentialcms/write` (live edit), `react` (`./react`), `vue` (`./vue`).

```sh
npm install @exponentialcms/layouts @exponentialcms/client @exponentialcms/query
```

## Quick start

```ts
import { createClient } from '@exponentialcms/client';
import { createBlockRegistry, fetchLayout } from '@exponentialcms/layouts';

const client = createClient({ url: 'https://www.example.com' });
const { layout, cacheTags } = await fetchLayout(client, { urlAlias: 'fit-healthy' }, { items: 'name url ... on ng_article { title }' });
```

React:

```tsx
import { Layout, UnknownBlock, type BlockProps } from '@exponentialcms/layouts/react';

function Title({ block }: BlockProps) { return <h1>{block.parameters['title']}</h1>; }
const registry = createBlockRegistry({ blocks: { title: Title, 'list:grid': Grid }, fallback: UnknownBlock });

<Layout layout={layout} registry={registry} />;
```

Vue:

```ts
import { ExpLayout, UnknownBlock } from '@exponentialcms/layouts/vue';

const registry = createBlockRegistry({ blocks: { title: Title }, fallback: UnknownBlock });
h(ExpLayout, { layout, registry });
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
// edits are accepted only of fields of the layout the editor read itself
const bridge = createEditorBridge({ window, frame: () => frame.contentWindow, pageOrigin: 'https://www.example.com', session, layout: layout! });
frame.addEventListener('load', () => bridge.hello());
publishButton.addEventListener('click', () => void bridge.publish());

// the page, in edit mode
import { createLiveLayout } from '@exponentialcms/layouts';
import { createPageBridge, defineLiveEditElement, type LiveEditElement } from '@exponentialcms/layouts/edit';

const live = createLiveLayout(layout);           // render with useLiveLayout(live) and edit={true}
defineLiveEditElement(window);
const overlay = document.createElement('exp-live-edit') as LiveEditElement;
overlay.channel = createPageBridge({ window, parent: window.parent, editorOrigin: 'https://editor.example.com', live });
document.body.append(overlay);
```

## API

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

## Security

- GraphQL values only as variables; item selections are checked (`checkSelection`).
- Every renderer writes text, never HTML; the overlay reads `textContent` and pastes plain text only.
- `postMessage` goes only to the exact origin given (never `*`); a message is accepted only from that origin **and**
  that window, on the session's channel, and only if it has exactly the protocol's shape (an unknown key drops it, so
  no token can ride along). No message carries a token, key or password.
- The editor does not trust the page: it accepts edits only of (content, field) pairs of the layout it read itself,
  in the format it knows, at a bounded rate; a Publish asked by the page is off unless the editor allows it and
  confirms each time. See [docs/design.md](docs/design.md#26-trust-boundary).
- Before Publish the session checks that nobody published the content in between (with a `reader`), and refuses
  with `ConcurrentEditError`.
- The writer runs with the editor's rights; in a browser use the signed-in user's session or bearer token, never an
  API key. Preview and edit pages are `private, no-store` with no CDN tag header.

More: [docs/guide.md](docs/guide.md) (the how-to) and [docs/design.md](docs/design.md) (the research and the missing
kernel pieces).

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).

The peer packages this one works with (`@exponentialcms/client`, `@exponentialcms/query`, `@exponentialcms/write`,
and React or Vue) come under their own licenses, which apply to them as you install them; the `@exponentialcms`
packages are moving to the same three-way license.
