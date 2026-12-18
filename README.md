# @exponentialcms/layouts

[![CI](https://github.com/se7enxweb/exponentialcms-layouts/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-layouts/actions/workflows/ci.yml) [![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue)](LICENSING.md)

Exponential Layouts, the page builder of [Exponential](https://github.com/se7enxweb/exponential), for front ends
written in React, Vue, Svelte or Astro: a typed layout, zone and block model read through the GraphQL API, a block
component registry with a fallback, zone linking as the kernel defines it, and cache tags and headers for the page.
With `./edit` it adds a click-to-edit overlay for editors that writes **drafts**, updates the page over `postMessage`
**without a reload**, and publishes only with a separate **Publish** button. For developers of headless front ends of
an Exponential site, and of editing tools around it.

## Install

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

## Other clients

The same contract, generated for other platforms. The contract itself is described in the
[headless guides](https://github.com/se7enxweb/exponential/tree/main/doc/eng-us/headless) and on
[eZpedia](https://ezpedia.exponential.earth/en/exp/headless).

Every client, integration, library and tool with its registry, version and status, and every platform app of the Exponential app, in one list: [exponentialcms-clients](https://github.com/se7enxweb/exponentialcms-clients).

- **TypeScript**: typed client for browsers, Node.js and edge runtimes. `npm install @exponentialcms/client-typescript` from [npm](https://www.npmjs.com/package/@exponentialcms/client-typescript), source [exponentialcms-client-typescript](https://github.com/se7enxweb/exponentialcms-client-typescript).
- **Dart and Flutter**: client for Dart and Flutter apps on every Flutter platform. `dart pub add exponentialcms_client` from [pub.dev](https://pub.dev/packages/exponentialcms_client), source [exponentialcms-client-dart](https://github.com/se7enxweb/exponentialcms-client-dart).
- **PHP**: client for PHP applications. `composer require se7enxweb/exponentialcms-client-php` from [Packagist](https://packagist.org/packages/se7enxweb/exponentialcms-client-php), source [exponentialcms-client-php](https://github.com/se7enxweb/exponentialcms-client-php).
- **Python**: client for Python, also from PyQt and PyGObject applications. `pip install exponentialcms-client` from [PyPI](https://pypi.org/project/exponentialcms-client/), source [exponentialcms-client-python](https://github.com/se7enxweb/exponentialcms-client-python).
- **Swift and Objective-C**: Swift package for Linux and Apple platforms, with an Objective-C bridge and SwiftUI examples. `.package(url: "https://github.com/se7enxweb/exponentialcms-client-swift.git", from: "0.0.3")` from [Swift Package Index](https://swiftpackageindex.com/se7enxweb/exponentialcms-client-swift), source [exponentialcms-client-swift](https://github.com/se7enxweb/exponentialcms-client-swift).
- **.NET (C#)**: client for .NET 8 and .NET Standard 2.0 (.NET Framework 4.6.2+, Unity, MAUI). `dotnet add package ExponentialCMS.Client` from [NuGet](https://www.nuget.org/packages/ExponentialCMS.Client), source [exponentialcms-client-dotnet](https://github.com/se7enxweb/exponentialcms-client-dotnet).
- **PowerShell**: module on the .NET client for Windows PowerShell 5.1 and PowerShell 7. `Install-Module ExponentialCMS` from [PowerShell Gallery](https://www.powershellgallery.com/packages/ExponentialCMS), source [exponentialcms-powershell](https://github.com/se7enxweb/exponentialcms-powershell).
- **Rust**: async client on reqwest and Tokio, with an optional blocking feature ([docs.rs](https://docs.rs/exponentialcms-client/0.0.1/exponentialcms_client/)). `cargo add exponentialcms-client` from [crates.io](https://crates.io/crates/exponentialcms-client), source [exponentialcms-client-rust](https://github.com/se7enxweb/exponentialcms-client-rust).
- **Go**: client on the standard library's net/http. `go get github.com/se7enxweb/exponentialcms-client-go@v0.0.2` from [pkg.go.dev](https://pkg.go.dev/github.com/se7enxweb/exponentialcms-client-go), source [exponentialcms-client-go](https://github.com/se7enxweb/exponentialcms-client-go).
- **Zig**: native client on std.http.Client and std.json for Zig 0.17 and 0.16. `zig fetch --save git+https://github.com/se7enxweb/exponentialcms-client-zig#v0.0.2` from [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-zig/releases), source [exponentialcms-client-zig](https://github.com/se7enxweb/exponentialcms-client-zig).
- **WebAssembly (WASI)**: WASI 0.2 component built from the Rust client on wasi-http, for wasmtime, jco (Node.js and browsers), Spin and wasmCloud. `wkg oci pull ghcr.io/se7enxweb/exponentialcms-client-wasm:0.0.2` from [GitHub Container Registry](https://github.com/se7enxweb/exponentialcms-client-wasm/pkgs/container/exponentialcms-client-wasm), source [exponentialcms-client-wasm](https://github.com/se7enxweb/exponentialcms-client-wasm).
- **Kotlin and Java**: client for Android (API 24+) and the JVM (11+). `implementation("earth.exponential:exponentialcms-client:0.0.3")` from [Maven Central](https://central.sonatype.com/artifact/earth.exponential/exponentialcms-client), source [exponentialcms-client-kotlin](https://github.com/se7enxweb/exponentialcms-client-kotlin).
- **Java**: pure Java client for Java 11+ on java.net.http and Jackson, synchronous and CompletableFuture, with a JPMS module. `implementation("earth.exponential:exponentialcms-client-java:0.0.2")` from [Maven Central](https://central.sonatype.com/artifact/earth.exponential/exponentialcms-client-java), source [exponentialcms-client-java](https://github.com/se7enxweb/exponentialcms-client-java).
- **Ruby**: client for Ruby 3.1+ on Faraday 2. `gem install exponentialcms-client` from [RubyGems](https://rubygems.org/gems/exponentialcms-client), source [exponentialcms-client-ruby](https://github.com/se7enxweb/exponentialcms-client-ruby).
- **CFML**: components for Lucee 5.4 and 6, Adobe ColdFusion 2021 to 2025 and BoxLang on cfhttp, also a ColdBox and CommandBox module. Source on GitHub; the ForgeBox release is pending, source [exponentialcms-client-cfml](https://github.com/se7enxweb/exponentialcms-client-cfml).
- **Elixir and Erlang**: client on Req and Finch with Telemetry events, and the module exponentialcms for Erlang and rebar3. `{:exponentialcms_client, "~> 0.0.2"}` from [Hex](https://hex.pm/packages/exponentialcms_client), source [exponentialcms-client-elixir](https://github.com/se7enxweb/exponentialcms-client-elixir).
- **Lua**: client for Lua 5.1 to 5.4 and LuaJIT, on OpenResty (lua-resty-http), LuaSocket and Neovim. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-lua/releases), source [exponentialcms-client-lua](https://github.com/se7enxweb/exponentialcms-client-lua).
- **Perl**: CPAN distribution for Perl 5.16 and later, on HTTP::Tiny, LWP or Mojo::UserAgent. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-perl/releases), source [exponentialcms-client-perl](https://github.com/se7enxweb/exponentialcms-client-perl).
- **Tcl**: package for Tcl 8.6 and 9, on the http and tls packages. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-tcl/releases), source [exponentialcms-client-tcl](https://github.com/se7enxweb/exponentialcms-client-tcl).
- **R**: R package on httr2, with content lists as data frames (tibbles when installed). From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-r/releases), source [exponentialcms-client-r](https://github.com/se7enxweb/exponentialcms-client-r).
- **Julia**: Julia package ExponentialCMS on HTTP.jl and JSON3, with typed results. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-julia/releases), source [exponentialcms-client-julia](https://github.com/se7enxweb/exponentialcms-client-julia).
- **D**: DUB package on Phobos (std.net.curl, std.json) for DMD and LDC on Linux, macOS and Windows. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-d/releases), source [exponentialcms-client-d](https://github.com/se7enxweb/exponentialcms-client-d).
- **Pascal**: client for Free Pascal 3.2+ and Delphi, with a Lazarus package; fphttpclient and fpjson. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-pascal/releases), source [exponentialcms-client-pascal](https://github.com/se7enxweb/exponentialcms-client-pascal).
- **Nim**: client on std/httpclient and std/json for Nim 2.2 and 2.0. `requires "https://github.com/se7enxweb/exponentialcms-client-nim#v0.0.1"` from [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-nim/releases), source [exponentialcms-client-nim](https://github.com/se7enxweb/exponentialcms-client-nim).
- **Crystal**: shard on HTTP::Client and JSON::Serializable for Crystal 1.10+, no dependencies. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-crystal/releases), source [exponentialcms-client-crystal](https://github.com/se7enxweb/exponentialcms-client-crystal).
- **Ada**: Alire crate for Ada 2012 and later on the Ada Web Server client (HTTP and HTTPS) and GNATCOLL.JSON. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-ada/releases), source [exponentialcms-client-ada](https://github.com/se7enxweb/exponentialcms-client-ada).
- **C++/Qt**: library for KDE and other Qt 5 and Qt 6 applications, built with CMake. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-qt/releases), source [exponentialcms-client-qt](https://github.com/se7enxweb/exponentialcms-client-qt).
- **Vala/GObject**: library for GNOME applications, built with Meson. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-vala/releases), source [exponentialcms-client-vala](https://github.com/se7enxweb/exponentialcms-client-vala).
- **Haiku**: native C++ on the Network Kit, with a HaikuPorts recipe. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-haiku/releases), source [exponentialcms-client-haiku](https://github.com/se7enxweb/exponentialcms-client-haiku).
- **Amiga**: C89 library for AmigaOS 3.x with HTTPS through AmiSSL, also AmigaOS 4.x and MorphOS, as LHA archives. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-amiga/releases), source [exponentialcms-client-amiga](https://github.com/se7enxweb/exponentialcms-client-amiga).
- **C++/WinRT**: header-only client for Windows 10 1809+ desktop and packaged apps, with a vcpkg port. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-cppwinrt/releases), source [exponentialcms-client-cppwinrt](https://github.com/se7enxweb/exponentialcms-client-cppwinrt).
- **C++**: standard C++17 library on libcurl and nlohmann/json for Linux, macOS and Windows, with a CMake package, pkg-config, a vcpkg port and a Conan recipe. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-cpp/releases), source [exponentialcms-client-cpp](https://github.com/se7enxweb/exponentialcms-client-cpp).
- **C for Windows**: WinHTTP client from Windows 7 SP1 to 11, with a legacy build for Windows 2000 to Vista. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-win32/releases), source [exponentialcms-client-win32](https://github.com/se7enxweb/exponentialcms-client-win32).
- **C for DOS**: client for 32-bit DOS with DJGPP and Watt-32, TLS through Mbed TLS. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-dos/releases), source [exponentialcms-client-dos](https://github.com/se7enxweb/exponentialcms-client-dos).
- **C for POSIX and embedded systems**: libexponentialcms for Linux, the BSDs, macOS and illumos (libcurl or Mbed TLS) and for ESP-IDF, Zephyr and FreeRTOS with lwIP, with expcat and the curses reader expread; the canonical copy of the shared C core. From [GitHub releases](https://exponential.gateway.scarf.sh/exponentialcms-client-c/releases), source [exponentialcms-client-c](https://github.com/se7enxweb/exponentialcms-client-c).
- **COBOL**: batch programs on fixed-length records generated from the contract: GnuCOBOL 3.x on libexponentialcms (Linux, the BSDs, macOS, Windows) and a z/OS Enterprise COBOL set on the Client Web Enablement Toolkit (HWTHTTP, HWTJSON). From [GitHub releases](https://github.com/se7enxweb/exponentialcms-client-cobol/releases), source [exponentialcms-client-cobol](https://github.com/se7enxweb/exponentialcms-client-cobol).
- **OCaml**: client on cohttp-lwt-unix and Yojson, records and variants for every schema, results with the API's problem details. Source on GitHub; the opam release is pending, source [exponentialcms-client-ocaml](https://github.com/se7enxweb/exponentialcms-client-ocaml).
- **Haskell**: client on http-client and http-client-tls with aeson records, errors as values with the API's problem details, and a replaceable transport for tests. Source on GitHub; the Hackage release is pending, source [exponentialcms-client-haskell](https://github.com/se7enxweb/exponentialcms-client-haskell).
- **F#**: records, Async and Task functions with Result errors, on top of the .NET client ExponentialCMS.Client. Source on GitHub; the NuGet release is pending, source [exponentialcms-client-fsharp](https://github.com/se7enxweb/exponentialcms-client-fsharp).
- **Scala**: client for Scala 3 and 2.13 on sttp client 4 and circe, for any sttp backend (JDK HTTP client, Futures, cats-effect, ZIO). `libraryDependencies += "earth.exponential" %% "exponentialcms-client-scala" % "0.0.1"` from [Maven Central](https://central.sonatype.com/artifact/earth.exponential/exponentialcms-client-scala_3), source [exponentialcms-client-scala](https://github.com/se7enxweb/exponentialcms-client-scala).
- **Clojure**: data-oriented client on hato (the JDK's HttpClient) and jsonista, with the contract as data, for Clojure 1.11+ on JDK 11+. Source on GitHub; the Clojars release is pending, source [exponentialcms-client-clojure](https://github.com/se7enxweb/exponentialcms-client-clojure).
- **Flutter example**: a reader app built on the Dart client, source [exponentialcms-example-flutter](https://github.com/se7enxweb/exponentialcms-example-flutter).
- **Swift server example**: a Vapor web server that renders a site and serves JSON for apps, built on the Swift client, source [exponential-swift-server](https://github.com/se7enxweb/exponential-swift-server).

### Framework integrations

- **React**: React bindings for the Exponential CMS: provider, query hook, rich text and image components. `npm install @exponentialcms/react` from [npm](https://www.npmjs.com/package/@exponentialcms/react), source [exponentialcms-react](https://github.com/se7enxweb/exponentialcms-react).
- **Next.js**: Next.js App Router integration for the Exponential CMS: revalidation by cache tags and draft previews. `npm install @exponentialcms/next` from [npm](https://www.npmjs.com/package/@exponentialcms/next), source [exponentialcms-next](https://github.com/se7enxweb/exponentialcms-next).
- **React Router and Remix**: React Router 7 (framework mode) and Remix integration for the Exponential CMS: queries in loaders with the purge tags of the page, header merging for routes, the webhook action and the draft preview loaders. `npm install @exponentialcms/react-router` from [npm](https://www.npmjs.com/package/@exponentialcms/react-router), source [exponentialcms-react-router](https://github.com/se7enxweb/exponentialcms-react-router).
- **Vue**: Vue 3 integration for the Exponential CMS: a plugin that provides the client, a query composable that follows reactive variables and drops stale answers, and rich text and image components built with render functions. `npm install @exponentialcms/vue` from [npm](https://www.npmjs.com/package/@exponentialcms/vue), source [exponentialcms-vue](https://github.com/se7enxweb/exponentialcms-vue).
- **Nuxt**: Nuxt integration for the Exponential CMS: query composable on useAsyncData and a tag index for the Nitro cache. `npm install @exponentialcms/nuxt` from [npm](https://www.npmjs.com/package/@exponentialcms/nuxt), source [exponentialcms-nuxt](https://github.com/se7enxweb/exponentialcms-nuxt).
- **Angular**: Angular integration for the Exponential CMS: the client as a provider, queries that hydrate through TransferState, the page's purge tags. `npm install @exponentialcms/angular` from [npm](https://www.npmjs.com/package/@exponentialcms/angular), source [exponentialcms-angular](https://github.com/se7enxweb/exponentialcms-angular).
- **SvelteKit**: SvelteKit integration for the Exponential CMS: queries in load functions with the page's purge tags, the webhook route and draft previews. `npm install @exponentialcms/sveltekit` from [npm](https://www.npmjs.com/package/@exponentialcms/sveltekit), source [exponentialcms-sveltekit](https://github.com/se7enxweb/exponentialcms-sveltekit).
- **Astro**: Astro integration for the Exponential CMS: content loader, webhook endpoint and cache tag header. `npm install @exponentialcms/astro` from [npm](https://www.npmjs.com/package/@exponentialcms/astro), source [exponentialcms-astro](https://github.com/se7enxweb/exponentialcms-astro).
- **SolidJS and SolidStart**: SolidJS and SolidStart integration for the Exponential CMS: a query resource that aborts stale requests and exposes cache tags, webhook and preview routes, cache-tag headers for server functions, and safe rich text and image helpers. `npm install @exponentialcms/solid` from [npm](https://www.npmjs.com/package/@exponentialcms/solid), source [exponentialcms-solid](https://github.com/se7enxweb/exponentialcms-solid).
- **Qwik City**: Qwik City integration for the Exponential CMS: queries in routeLoader$ with the purge tags of the page, the webhook end point as onPost and the draft preview routes as onGet. `npm install @exponentialcms/qwik` from [npm](https://www.npmjs.com/package/@exponentialcms/qwik), source [exponentialcms-qwik](https://github.com/se7enxweb/exponentialcms-qwik).
- **Lit**: Lit integration for the Exponential CMS: a reactive controller for queries that aborts on disconnect and drops stale answers, and rich text and image templates. `npm install @exponentialcms/lit` from [npm](https://www.npmjs.com/package/@exponentialcms/lit), source [exponentialcms-lit](https://github.com/se7enxweb/exponentialcms-lit).
- **Ember**: Ember integration for the Exponential CMS: plain-function template helpers for rich text and images, a deduplicating, tag-invalidated store for route model hooks, and live invalidation over subscriptions. `npm install @exponentialcms/ember` from [npm](https://www.npmjs.com/package/@exponentialcms/ember), source [exponentialcms-ember](https://github.com/se7enxweb/exponentialcms-ember).
- **Gatsby**: Gatsby 5 source plugin for the Exponential CMS: ExponentialContent nodes from a cursor walk that deletes nothing when it fails, explicit base types, and incremental builds through the plugin cache. `npm install @exponentialcms/gatsby` from [npm](https://www.npmjs.com/package/@exponentialcms/gatsby), source [exponentialcms-gatsby](https://github.com/se7enxweb/exponentialcms-gatsby).
- **Eleventy**: Eleventy 3 integration for the Exponential CMS: rich text and image filters, an async shortcode, global data, and collections for _data files built on a cursor walk that fails the build instead of publishing a partial site. `npm install @exponentialcms/eleventy` from [npm](https://www.npmjs.com/package/@exponentialcms/eleventy), source [exponentialcms-eleventy](https://github.com/se7enxweb/exponentialcms-eleventy).
- **Docusaurus**: Docusaurus 3 integration for the Exponential CMS: a plugin that loads content into global data, and an exporter that writes Markdown docs with escaped frontmatter and MDX-safe bodies, removing only files it wrote, after a complete walk. `npm install @exponentialcms/docusaurus` from [npm](https://www.npmjs.com/package/@exponentialcms/docusaurus), source [exponentialcms-docusaurus](https://github.com/se7enxweb/exponentialcms-docusaurus).
- **VitePress**: VitePress integration for the Exponential CMS: data loaders for *.data.ts files and dynamic route paths with rich text as Markdown that VitePress's Vue compiler cannot misread, built on a cursor walk that fails the build when incomplete. `npm install @exponentialcms/vitepress` from [npm](https://www.npmjs.com/package/@exponentialcms/vitepress), source [exponentialcms-vitepress](https://github.com/se7enxweb/exponentialcms-vitepress).
- **Deno Fresh**: Fresh 2 (Deno) integration for the Exponential CMS: a middleware with a query function on ctx.state that tags responses with the purge tags of every answer, the webhook handler and the draft preview handlers. `npm install @exponentialcms/deno-fresh` from [npm](https://www.npmjs.com/package/@exponentialcms/deno-fresh), source [exponentialcms-deno-fresh](https://github.com/se7enxweb/exponentialcms-deno-fresh).
- **Web components**: Framework-free custom elements for the Exponential CMS: <exp-node> fills a template with the text of a node, <exp-richtext> renders rich text safely and <exp-image> renders an image alias. `npm install @exponentialcms/web-components` from [npm](https://www.npmjs.com/package/@exponentialcms/web-components), source [exponentialcms-web-components](https://github.com/se7enxweb/exponentialcms-web-components).
- **Expo and React Native**: Expo and React Native bindings for the Exponential CMS: native rich text, image sources and secure-store auth. `npm install @exponentialcms/expo` from [npm](https://www.npmjs.com/package/@exponentialcms/expo), source [exponentialcms-expo](https://github.com/se7enxweb/exponentialcms-expo).
- **Electron**: Electron integration for the Exponential CMS: the client and its API key stay in the main process, renderers run named operations of an allow-list over IPC, and the key is stored encrypted with safeStorage. `npm install @exponentialcms/electron` from [npm](https://www.npmjs.com/package/@exponentialcms/electron), source [exponentialcms-electron](https://github.com/se7enxweb/exponentialcms-electron).
- **Tauri**: Tauri integration for the Exponential CMS: the web view's client sends requests through a Tauri command that adds the API key from the OS keyring on the Rust side, so the key never reaches the web view. `npm install @exponentialcms/tauri` from [npm](https://www.npmjs.com/package/@exponentialcms/tauri), source [exponentialcms-tauri](https://github.com/se7enxweb/exponentialcms-tauri).
- **Edge runtimes**: Edge runtime integration for the Exponential CMS (Cloudflare Workers, Vercel and Netlify edge functions, Deno Deploy): the webhook fetch handler, query answers cached in the Cache API by purge tag, and tag purges for Cloudflare and Netlify. `npm install @exponentialcms/edge` from [npm](https://www.npmjs.com/package/@exponentialcms/edge), source [exponentialcms-edge](https://github.com/se7enxweb/exponentialcms-edge).
- **Node servers**: Node server integration for the Exponential CMS: the webhook route that drops cached pages on content changes, draft previews and CDN cache tags for Express, Fastify, Hono and NestJS, on shared raw-body and Web Request helpers. `npm install @exponentialcms/node` from [npm](https://www.npmjs.com/package/@exponentialcms/node), source [exponentialcms-node](https://github.com/se7enxweb/exponentialcms-node).

### Libraries and tooling

- **GraphQL client**: Typed, dependency-free TypeScript client for the Exponential CMS GraphQL API. `npm install @exponentialcms/client` from [npm](https://www.npmjs.com/package/@exponentialcms/client), source [exponentialcms-client](https://github.com/se7enxweb/exponentialcms-client).
- **Feature-set API client**: The typed client of the Exponential feature sets, generated from the kernel's reference OpenAPI document. `npm install @exponentialcms/api` from [npm](https://www.npmjs.com/package/@exponentialcms/api), source [exponentialcms-api](https://github.com/se7enxweb/exponentialcms-api).
- **Code generator**: TypeScript types for the content classes of an Exponential CMS siteaccess. `npm install @exponentialcms/codegen` from [npm](https://www.npmjs.com/package/@exponentialcms/codegen), source [exponentialcms-codegen](https://github.com/se7enxweb/exponentialcms-codegen).
- **Field types**: Field value types and mutation value formats of the Exponential CMS GraphQL API. `npm install @exponentialcms/datatypes` from [npm](https://www.npmjs.com/package/@exponentialcms/datatypes), source [exponentialcms-datatypes](https://github.com/se7enxweb/exponentialcms-datatypes).
- **Query builder**: A typed query builder for the Exponential CMS GraphQL API. `npm install @exponentialcms/query` from [npm](https://www.npmjs.com/package/@exponentialcms/query), source [exponentialcms-query](https://github.com/se7enxweb/exponentialcms-query).
- **Mutations**: Typed mutations of the Exponential CMS GraphQL API. `npm install @exponentialcms/write` from [npm](https://www.npmjs.com/package/@exponentialcms/write), source [exponentialcms-write](https://github.com/se7enxweb/exponentialcms-write).
- **Rich text**: The rich text of the Exponential CMS as a typed tree, rendered to HTML, text or Markdown. `npm install @exponentialcms/richtext` from [npm](https://www.npmjs.com/package/@exponentialcms/richtext), source [exponentialcms-richtext](https://github.com/se7enxweb/exponentialcms-richtext).
- **Forms**: Forms of an Exponential site (information collection) for any front end: per-class form definitions, Zod and Valibot schemas generated from the content classes, validation by the kernel's own rules, submit with typed errors, a honeypot and idempotency keys, and adapters for React, Vue, Solid and Qwik. `npm install @exponentialcms/forms` from [npm](https://www.npmjs.com/package/@exponentialcms/forms), source [exponentialcms-forms](https://github.com/se7enxweb/exponentialcms-forms).
- **Sign-in (OAuth and OpenID Connect)**: Sign users of an Exponential site, or any OpenID Connect provider, into apps: authorization code with PKCE where the site's own web form does login and two-step sign-in, single-flight token refresh, a browser redirect flow, a back end for front end with an encrypted HttpOnly cookie, and id_token validation with JWKS. `npm install @exponentialcms/auth` from [npm](https://www.npmjs.com/package/@exponentialcms/auth), source [exponentialcms-auth](https://github.com/se7enxweb/exponentialcms-auth).
- **Live updates**: Live updates for front ends of an Exponential site: one shared SSE or WebSocket connection per tab or per browser, resumed with Last-Event-ID, and cache-tag invalidation that refetches exactly the queries an event made stale, with adapters for React, Vue, TanStack Query, SWR, Next.js, Nuxt and SvelteKit and a server relay for back ends fo. `npm install @exponentialcms/realtime` from [npm](https://www.npmjs.com/package/@exponentialcms/realtime), source [exponentialcms-realtime](https://github.com/se7enxweb/exponentialcms-realtime).
- **Commerce**: The shop of an Exponential site for any front end: exact money with the kernel's rounding, VAT per country, prices of ezprice and ezmultiprice fields, a basket, checkout, order and business-customer client over the proposed shop API, a back end for front end that keeps the basket token on the server and never trusts client totals, and Rea. `npm install @exponentialcms/commerce` from [npm](https://www.npmjs.com/package/@exponentialcms/commerce), source [exponentialcms-commerce](https://github.com/se7enxweb/exponentialcms-commerce).
- **Exponential Layouts** (this repo): Exponential Layouts (the page builder of the Exponential CMS) in React, Vue, Svelte and Astro: a typed layout, zone and block model, a block registry, zone linking and cache tags; and a click-to-edit overlay that writes drafts, updates the preview over postMessage without a reload, and publishes with a separate Publish button. `npm install @exponentialcms/layouts` from [npm](https://www.npmjs.com/package/@exponentialcms/layouts), source [exponentialcms-layouts](https://github.com/se7enxweb/exponentialcms-layouts).
- **Mock API**: An in-memory mock of Exponential's GraphQL API for unit and end-to-end tests: real GraphQL execution against the site's schema, fixture and generated content, mutations, cache tags, persisted queries, keys, faults, subscriptions and signed webhooks, with a fetch and an HTTP server. `npm install @exponentialcms/mock` from [npm](https://www.npmjs.com/package/@exponentialcms/mock), source [exponentialcms-mock](https://github.com/se7enxweb/exponentialcms-mock).
- **Developer tools**: Developer tools for the Exponential CMS TypeScript SDK, without a browser extension: a client middleware that records each request (cache tags, schema hash, request id, cache state, rate limit, error codes), an overlay element for development, and the exponential-devtools command line. `npm install @exponentialcms/devtools` from [npm](https://www.npmjs.com/package/@exponentialcms/devtools), source [exponentialcms-devtools](https://github.com/se7enxweb/exponentialcms-devtools).
- **AI agent tools**: Typed tools for AI agents on the Exponential CMS: read tools, Exponential Tron's tools and their types, adapters for the Vercel AI SDK, LangChain.js and Mastra. `npm install @exponentialcms/ai-tools` from [npm](https://www.npmjs.com/package/@exponentialcms/ai-tools), source [exponentialcms-ai-tools](https://github.com/se7enxweb/exponentialcms-ai-tools).
- **Shared CI**: the shared CI of the @exponentialcms TypeScript packages: the reusable package workflow, the cross-repository version and type sync check, and the internal pin updates, source [exponentialcms-ci](https://github.com/se7enxweb/exponentialcms-ci).

### Tools

- **Command line and shells**: `exp`, the content tree as a file system, with an interactive shell and completion for bash, zsh and fish. `pipx install exponentialcms-cli` from [PyPI](https://pypi.org/project/exponentialcms-cli/), source [exponentialcms-cli](https://github.com/se7enxweb/exponentialcms-cli).
- **DuckDB extension**: table functions exp_children, exp_search, exp_content, exp_resolve and exp_classes, with filter pushdown, paging and secrets. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-duckdb/releases), source [exponentialcms-duckdb](https://github.com/se7enxweb/exponentialcms-duckdb).
- **PostgreSQL foreign data wrapper**: foreign tables exp_locations, exp_content and exp_search, IMPORT FOREIGN SCHEMA per content class, qual and LIMIT pushdown. From [GitHub releases](https://github.com/se7enxweb/exponentialcms-pg-fdw/releases), source [exponentialcms-pg-fdw](https://github.com/se7enxweb/exponentialcms-pg-fdw).
- **Exponential Edge (Swift web front end)**: a Vapor server in front of one Exponential installation or a cluster: SSR with Leaf, static pages renewed by the publish webhook, API and GraphQL routes, image aliases, preview, Valkey/Redis cache, failover between backend nodes. `docker pull ghcr.io/se7enxweb/exponential-edge:0.1.0` from [GitHub Container Registry](https://github.com/se7enxweb/exponential-edge/pkgs/container/exponential-edge), source [exponential-edge](https://github.com/se7enxweb/exponential-edge).
- **The Exponential app**: read, edit and administer any Exponential site; eight apps from one specification: Flutter, the web (PWA), SwiftUI, WinUI 3, Qt for KDE, GTK for GNOME, Jetpack Compose and Haiku. From [GitHub releases](https://github.com/se7enxweb/exponential-app/releases), source [exponential-app](https://github.com/se7enxweb/exponential-app).
- **fork-exponential**: forks the official Exponential repositories into a GitHub organization or user account, keeps the forks in sync and reports how far each is ahead or behind; a PHP 8.0 to 8.6 command line tool. From [Packagist](https://packagist.org/packages/se7enxweb/fork-exponential), source [fork-exponential](https://github.com/se7enxweb/fork-exponential).

<img referrerpolicy="no-referrer-when-downgrade" src="https://static.scarf.sh/a.png?x-pxid=869297bb-1dda-405a-a9e2-5536a4422dde" alt="" />

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).

The peer packages this one works with (`@exponentialcms/client`, `@exponentialcms/query`, `@exponentialcms/write`,
and React or Vue) come under their own licenses, which apply to them as you install them; the `@exponentialcms`
packages are moving to the same three-way license.
