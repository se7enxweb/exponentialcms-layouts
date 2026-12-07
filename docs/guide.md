# Guide: Exponential Layouts in a front end, and live edit

This guide shows how to render the layouts of Exponential's page builder in React, Vue, Svelte and Astro, how to keep
pages fresh, and how to set up live edit. The research behind it, and what the kernel does not offer yet, is in
[design.md](design.md).

## 1. Setup

```sh
npm install @exponentialcms/layouts @exponentialcms/client @exponentialcms/query
npm install @exponentialcms/write   # live edit only
```

The site needs explayouts active (it is by default); its GraphQL schema then has the root query `layout` and the field
`layout` of `Location`. Anonymous reads work: a layout is public, its items are shown as the user may read them.

## 2. Reading a layout

```ts
import { createClient } from '@exponentialcms/client';
import { fetchLayout } from '@exponentialcms/layouts';

const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });

const { layout, cacheTags } = await fetchLayout(client, { urlAlias: 'fit-healthy' }, {
  items: 'name url ... on ng_article { title short_title image { url(alias: "small") } }',
  depth: 3,
});
```

- `{ urlAlias }` runs the site's own rules (the layout the page gets there; `''` is the front page); `{ id }` and
  `{ identifier }` read one layout directly. The answer is `null` when no rule matches.
- `items` is the selection of the content of a block's collection; `id` is always added. It is checked with
  `checkSelection`, and it is code you write, never visitor input. The lookup value always goes as a variable.
- `depth` is how deep containers nest (`two_columns` > `column` > ...), 3 by default.
- `layoutQuery()` gives the same `{ query, variables }` when you run the request yourself (a persisted query, your own
  cache); `toLayout()` turns the answer into the model.

### The model

```ts
import { childrenByPlaceholder, zoneOf } from '@exponentialcms/layouts';

layout.zones                          // in the layout's order: header, main, footer ...
zoneOf(layout, 'main')?.blocks        // top-level blocks in their position
block.definition, block.viewType      // 'list', 'grid'
block.parameters['title']             // parameters as stored (strings)
block.collectionType                  // 'manual' | 'dynamic' | null
block.items                           // the content of a manual collection
childrenByPlaceholder(block)          // { left: [...], right: [...] } of a container
```

A **dynamic** collection gives no items through the API today (its query runs when the site renders the page); render
it with your own list query, or wait for the kernel piece `blockResults`.

## 3. Block components

A registry maps block definitions (or `definition:viewType`) to components, with a fallback for every block your front
end does not know yet, so a new block in the page builder never breaks a page:

```ts
import { createBlockRegistry } from '@exponentialcms/layouts';
import { UnknownBlock } from '@exponentialcms/layouts/react';

const registry = createBlockRegistry({
  blocks: { title: Title, list: List, 'list:grid': Grid, two_columns: TwoColumns },
  fallback: UnknownBlock,          // nothing on a public page, a note in edit mode
});
```

### React

```tsx
import { Layout, Zone, UnknownBlock, type BlockProps } from '@exponentialcms/layouts/react';
import { fieldAttributes, fieldText, type Layout as LayoutModel } from '@exponentialcms/layouts';

function List({ block, edit }: BlockProps) {
  return (
    <ul>
      {block.items.map((item) => (
        <li key={item.id}><a href={String(item['url'])} {...fieldAttributes(item, 'title', { edit })}>{fieldText(item, 'title')}</a></li>
      ))}
    </ul>
  );
}

function TwoColumns({ renderChildren }: BlockProps) {
  return <div className="row"><div>{renderChildren('left')}</div><div>{renderChildren('right')}</div></div>;
}

export function Page({ layout }: { layout: LayoutModel }) {
  return (
    <>
      <header><Zone layout={layout} registry={registry} identifier="header" /></header>
      <Layout layout={layout} registry={registry} zones={['main']} />
    </>
  );
}
```

`<Layout>` writes `div.exp-layout > div.exp-zone > div.exp-block` with the classes `exp-zone-<identifier>` and
`exp-block-<definition>` for your styles.

### Vue

```ts
import { defineComponent, h } from 'vue';
import { ExpLayout, ExpZone, UnknownBlock } from '@exponentialcms/layouts/vue';

const Title = defineComponent({
  props: { block: { type: Object, required: true } },
  setup: (props) => () => h('h1', props.block.parameters.title ?? ''),
});
```

A block component gets the props it declares of `block`, `edit`, `shared` and `renderChildren`; undeclared ones are not
passed, so they never become HTML attributes.

### Svelte

The package ships no `.svelte` file, so it needs no Svelte compiler. Copy `examples/svelte/Layout.svelte` and
`Block.svelte` (Svelte 4, or Svelte 5 in its non-runes mode: `export let`, `$:`, `<svelte:component>`): they walk
`svelteLayoutTree()`. A block component gets `block`, `edit`, `shared`, `placeholders`, and the children in its
default slot. `liveLayoutStore(layout)` is a Svelte store (`$live`).

### Astro

Copy `examples/astro/Layout.astro` and `Block.astro`. `astroLayoutData(layout, registry, cacheTags, { cdn })` gives the
tree, the page's cache tags and its response headers; the example sets them on `Astro.response.headers`. Block
components can be Astro, React, Vue or Svelte components. `attributeString()` and `escapeHtml()` help when you write
HTML by hand.

## 4. Shared layouts and linked zones

A zone linked to a zone of a shared layout (a header, a footer) shows that zone's blocks; the server resolves the link,
through a chain of links if a linked zone links on (a cycle or a missing target stops at the last zone reached). The
SDK follows the kernel's rules:

- a zone is linked only when both `linkedLayoutId` and `linkedZone` are set (`isLinkedZone()`); the API gives each half
  as stored, so one half alone is possible and is no link;
- the blocks of a linked zone belong to the layout they come from (`zoneOwner()` names the first hop), so in edit
  mode they are marked `data-exp-shared="true"`, never edited in place, and the editor gets `select` with
  `shared: true` (offer "edit the header layout" there);
- `linkedLayoutIds(layout)` lists the first hops; `linkChainLayoutIds(layout, linkedLayouts)` every layout the chains
  reach (`fetchLayout()` gives `linkedLayouts`).

## 5. Caching and revalidation

```ts
import { layoutResponseHeaders } from '@exponentialcms/layouts';

const headers = layoutResponseHeaders(cacheTags, { cdn: 'cloudflare', sMaxAge: 300, preview: isPreview });
```

- `cacheTags` from `fetchLayout()` are the purge tags of the items (`c`, `l`, `p`, `pl` ...) plus `exp-layout-<id>`
  of the layout and of every layout its link chains reach. To find those, `fetchLayout()` reads the zones of each
  layout of a chain (one small query each, at most 16); `followLinks: false` skips that and tags only the first hops.
- Content changes are purged as with every SDK package: a webhook receiver (`createWebhookReceiver` of the client) and
  `tagsForEvent()` give the tags to purge.
- The kernel names no layout tag and sends no event when a layout is published (kernel piece `layoutCacheTags`). Until
  it does, keep `sMaxAge` short for pages with layouts, or purge `exp-layout-<id>` from your own deploy hook.
- A preview or edit page: `preview: true` gives `Cache-Control: private, no-store` and no tag header.

## 6. Live edit

### How it fits together

The editor window (your editing app, origin E) shows the page (origin P) in an iframe. The page renders in edit mode
with the overlay; the editor holds the session that writes, and the layout it read itself.

1. The editor says `hello` when the frame loads; the page answers `ready`.
2. The user clicks a text in the page: the overlay makes it editable in place and sends each change (`field-input`,
   with the field's format).
3. The editor checks that the field is one of its layout (and its format), records it in the session and answers
   with a `patch`; the page applies it to its live layout and re-renders, except the element the user types in, which
   gets the value when the edit ends. No reload.
4. After a pause (`debounceMs`, 800 ms) the session writes a draft (`updateContent` with `publish: false`) and the
   editor sends `saved`. The published page does not change.
5. The editor's Publish button checks that nobody published the contents in between, then publishes the newest draft
   of each content (`publishDraft`) and the editor sends `published`. With a workflow, a draft may stay `PENDING`
   until it is approved.

### The editor window

```ts
import { createClient, bearerToken } from '@exponentialcms/client';
import { createWriter } from '@exponentialcms/write';
import { fetchLayout } from '@exponentialcms/layouts';
import { ConcurrentEditError, createEditorBridge, createEditSession, PublishError } from '@exponentialcms/layouts/edit';

const client = createClient({ url: 'https://www.example.com', auth: bearerToken(userToken) });
const { layout } = await fetchLayout(client, { urlAlias: 'fit-healthy' }, { items: 'name ... on ng_article { title short_title intro { text } }' });
const session = createEditSession({ writer: createWriter(client), reader: client, language: 'eng-GB' });

const frame = document.querySelector<HTMLIFrameElement>('#page')!;
const bridge = createEditorBridge({
  window,
  frame: () => frame.contentWindow,
  pageOrigin: 'https://www.example.com',
  session,
  layout: layout!,                                  // only fields of these items, in their own formats
  // fields: { title: 'RAW', intro: 'TEXT' },       // or name the editable fields
  // pagePublish: { confirm: () => window.confirm('Publish the changes?') },   // let the overlay's button publish
  onSelect: (target) => showForm(target),           // target.shared: offer "edit the shared layout"
  onError: (error) => console.error(error),
});
frame.addEventListener('load', () => bridge.hello());
document.querySelector('#publish')!.addEventListener('click', async () => {
  try {
    await bridge.publish();
  } catch (error) {
    if (error instanceof ConcurrentEditError) alert('Someone published these pages meanwhile; reload to see their version.');
    else if (error instanceof PublishError) console.warn('published only', error.results);
  }
});
```

The writer runs with the user's rights: a bearer token of the signed-in editor, or a client that talks to your own
server route which forwards with the user's session. Never put an API key into browser code. `reader` (any client
that may read the contents) turns on the check for concurrent editors.

### The page in the frame

Render the page in edit mode only for an editor (behind your preview route), with `Cache-Control: private, no-store`:

```tsx
import { createLiveLayout } from '@exponentialcms/layouts';
import { Layout, useLiveLayout } from '@exponentialcms/layouts/react';
import { createPageBridge, defineLiveEditElement, type LiveEditElement } from '@exponentialcms/layouts/edit';

const live = createLiveLayout(layout);
const bridge = createPageBridge({ window, parent: window.parent, editorOrigin: 'https://editor.example.com', live });
defineLiveEditElement(window);
const overlay = document.createElement('exp-live-edit') as LiveEditElement;
overlay.channel = bridge;
document.body.append(overlay);

function Page() {
  return <Layout layout={useLiveLayout(live)} registry={registry} edit />;
}
```

In block components, spread `fieldAttributes(item, 'title', { edit })` on the element of each editable text field;
it writes `data-exp-format` from the value (`text` for rich text, `raw` otherwise). Use `{ inline: false }` for a
field that should only be selected (to open a form in the editor), and `data-exp-multiline="true"` on an element
where Enter adds a line instead of ending the edit. Show values with `fieldText(item, field)`: a patched rich text
field is `{ text }`.

In place, the overlay uses `contenteditable="plaintext-only"` where the browser supports it and `true` elsewhere
(`defineLiveEditElement(window, { plaintextOnly })` to choose); paste and drop insert plain text only. Escape gives
the field its text back; a field not edited before is dropped from the session, so no draft holds it.

For a page the editor opened in a tab of its own instead of a frame, use `parent: window.opener` (and in the editor,
`frame: () => openedWindow`).

Vue: `useLiveLayout(live)` gives a shallow ref. Svelte: `liveLayoutStore(layout)` is the store (`$live`).

### One window

For a page that is its own editor (an editor signed in on the site itself), skip the frame; here the overlay's
Publish button publishes:

```ts
import { createLocalChannel } from '@exponentialcms/layouts/edit';
overlay.channel = createLocalChannel({ session, live });
```

### The protocol and its rules

Messages are `{ protocol: 'exponential-live-edit/1', channel, type, ... }`. Both bridges take the other side's exact
origin (`checkOrigin`: https, or http on localhost; never `*`), send only to it, and accept a message only from that
origin **and** that window (`frame.contentWindow`, `window.parent`), on the channel of the last `hello`, and only when
its shape is exact: an unknown type or key, a mistyped field or a value over 64 KiB drops it. No message has a place
for a token or key. Values are plain text; every renderer shows them as text.

The editor does not trust the page: it refuses edits of fields that are not in its layout (`NOT_EDITABLE`), a format
other than the field's (`FORMAT_MISMATCH`), more than 60 messages a second (`RATE_LIMITED`), and Publish from the page
unless `pagePublish` allows and confirms it (`PUBLISH_FROM_PAGE_OFF`). A session edits at most 50 contents.

Origins:

- a sandboxed frame without `allow-same-origin` has the origin `null` and is refused: frame the page without
  `sandbox`, or with `allow-scripts allow-same-origin`;
- a domain name with non-ASCII letters is compared in its punycode form (`https://xn--bcher-kva.example`), as the
  browser reports it; pass that form;
- a page opened with `noopener` has no `window.opener` and cannot answer.

### What the session does on today's API

Each `updateContent(publish: false)` makes a new version from the published one, so the session sends every pending
value of a content with each save; the newest draft holds every edit, and `publish()` publishes only that one. The
drafts it replaced or dropped are listed by `session.staleDrafts()`; remove them in the administration until the
kernel offers `discardDraft`. Writes of one content run one at a time; edits typed while Publish runs are kept for the
next draft. If one `publishDraft` fails, `PublishError.results` says what was published and the rest stay drafts.
Discard forgets the session's edits (the page shows the published values again).

### Not available until the kernel offers it

These throw `KernelPieceMissingError` (with `piece` and the proposed `signature`):

| Feature | Needs |
| --- | --- |
| `session.setBlockParameter()` (a block's title, text, view type) | `createLayoutDraft`, `updateLayoutBlock` |
| `session.publishLayout()` | `publishLayout` |
| `session.discardDrafts()` | `discardDraft` |
| a server-side check for concurrent editors (today: `modified` compared before Publish) | `publishCheck` |

`detectKernelPieces(client)` reads the schema (with a user or key that may introspect) and gives the pieces a site
offers; pass them as `createEditSession({ pieces })`. See [design.md](design.md#missing-kernel-pieces) for the full
list and the proposed signatures.

## 7. Troubleshooting

- **The layout is `null`.** No rule gives the page a layout; try `{ identifier }` or `{ id }`, and check the rules in
  the layout editor. Only published layouts are answered.
- **A block renders nothing.** Its definition has no component: the fallback renders nothing on a public page. Render
  with `edit` to see which definition it is, and register a component.
- **A list block is empty.** It has a dynamic collection; see section 2.
- **Nothing happens when typing in the page.** The page bridge got no `hello`: check that `pageOrigin` and
  `editorOrigin` are the exact origins (scheme, host and port, no slash), that the editor calls `bridge.hello()` on the
  frame's `load`, and that the overlay has its `channel`. The overlay says "Not connected to the editor".
- **The caret jumps while typing.** The page re-renders the edited element with the same text; keep the element's
  text a single text node (no wrapping elements inside the editable field).
- **`saved` never comes.** The writer was refused (rights, a read-only key): the editor's `onError` has the reason,
  and the page shows it in the overlay's status line.
