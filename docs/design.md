# Design: Exponential Layouts in the SDK, and live edit

This is the research behind `@exponentialcms/layouts`: what the Exponential kernel offers for its page builder
(Exponential Layouts, the `explayouts*` extensions) today, what a click-to-edit overlay with draft previews needs,
and which pieces of the kernel API are missing. The package builds on what exists and keeps every missing piece behind
a named guard (see [Missing kernel pieces](#missing-kernel-pieces)).

## 1. What the server offers today

### 1.1 Reading layouts (GraphQL)

While explayouts is active, its schema extension (`expGraphQLLayoutsExtension`) adds:

```graphql
type Query    { layout(id: Int, identifier: String, urlAlias: String): Layout }   # exactly one argument
type Location { layout: Layout }                                                   # the layout the rules give the page

type Layout       { id: Int!  identifier: String!  name: String  type: String  shared: Boolean!  modified: String
                    zones: [LayoutZone!]!  zone(identifier: String!): LayoutZone }
type LayoutZone   { identifier: String!  linkedLayoutId: Int  linkedZone: String  blocks: [LayoutBlock!]! }
type LayoutBlock  { id: Int!  definition: String!  viewType: String  itemViewType: String  name: String
                    position: Int  placeholder: String  parameters: [LayoutBlockParameter!]!
                    parameter(name: String!): String  collectionType: String  items: [Content!]!
                    children: [LayoutBlock!]! }
type LayoutBlockParameter { name: String!  value: String }
```

Facts that shape the SDK (from the kernel source, `kernel/classes/graphql/extensions/expgraphqllayouts*.php`, and the
explayouts services):

- **Published only.** `layout` answers status 2 rows only: never a draft, never a layout of the administration
  (a layout type of the group admin). It takes exactly one of `id`, `identifier`, `urlAlias`; an explicit `null` counts.
- **`urlAlias` runs the real resolver** (`expLayoutsResolver::resolve()`, `''` is `home`), the same rules the site
  uses to lay out a page.
- **Zone linking is resolved by the server.** A zone with `linked_layout_id` *and* `linked_zone_identifier` shows the
  blocks of the zone at the end of its link chain (`expLayoutsZone::resolveLinkedSource()`: a seen-list, a cycle or a
  missing target stops at the last zone reached; the target layout need not be marked shared, though it normally is).
  `LayoutZone.blocks` already are those blocks; `linkedLayoutId` / `linkedZone` give only the first hop, each as
  stored (K14 asks for the end of the chain). Both halves are needed: one half alone is not a link
  (`expLayoutsZone::isLinked()`).
- **Blocks of a linked zone belong to the shared layout.** The SPA refuses every non-GET block route for a block of a
  published shared layout; it is edited by opening the shared layout. The SDK marks such blocks as not editable here.
- **Containers.** A container block (`two_columns`, `column`, `three_columns` ...: `IsContainer=1`, `Placeholders[]`)
  has `children`, each with the `placeholder` it sits in (`left`, `right`, `main`).
- **Parameters are strings as stored** (`explayouts_block_parameter.value`): `title`, `content`, `use_link`,
  `node_id` ... The definitions in `explayouts.ini` (`[BlockDefinition_*] ContentParameters[]`) say which parameters
  a block has; the API does not expose the definitions.
- **Collections.** `collectionType` is `manual`, `dynamic` or null. `items` are the content of a *manual* collection
  at their locations, as the user may read it. A *dynamic* collection gives no items (its query runs when the site
  renders the page), so a headless front end cannot render it yet.
- **Block ids are not stable.** `createDraft()` copies the published layout into a new row (same identifier,
  status 1, a **new id**) with new block ids; `publish()` clears the published layout's content and copies the draft's
  blocks back (new ids again) and deletes the draft. An id seen in a published answer does not address the block of
  a draft, nor the same block after the next publish.
- **No layout cache tags, no layout events.** The layout answer names the purge tags of the items it shows (`c`, `l`,
  `p`, `pl` ...), but no tag of the layout itself, and publishing a layout emits no event to webhooks or
  subscriptions.

### 1.2 Writing content (GraphQL, `@exponentialcms/write`)

- `updateContent(id, fields, language, publish: false)` writes the given fields into a **new version** and leaves it
  a draft (`status: DRAFT`, `version`). Every call makes another new version, copied from the *published* version
  (`createNewVersionIn`), so a second call does not see the first call's draft.
- `publishDraft(id, version)` publishes a draft (`PUBLISHED`, or `PENDING` / `CANCELLED` when a workflow holds it).
- `createPreviewToken(id, version, language, ttl)` makes a short-lived bearer token; `preview(token)` reads that one
  version without signing in. A token reads **one content version**, nothing else.
- `content(id, version)` reads a draft of one's own (or any version for an editor).
- Rights are the kernel's: `content/edit` and `content/versionread` decide; the API never widens them.

### 1.3 Writing layouts (not GraphQL)

The layout editor (`/explayouts_ui_api/app`) uses a session-authenticated JSON API
(`explayoutsuiapplicationapi.php`): `POST layouts/:id/draft` (create a draft), `DELETE layouts/:id/draft` (discard),
`POST layouts/:id/publish`, block routes with `parameters`, view types, collections, moves and copies. It needs the
administration's session and the `explayouts_ui_api/edit` policy; it is not part of the public API and the SDK does
not call it. Everything the live editor would need from it is listed as a missing kernel piece instead.

### 1.4 Preview plumbing in the client

`@exponentialcms/client` has `createPreviewHandler()` (a route that checks a token and sets an HttpOnly preview cookie,
redirecting only to a safe path), `previewTokenFromRequest()`, `createPreviewExitHandler()`, and the rule that any
answer read with a preview token is `Cache-Control: private, no-store` and never carries CDN tag headers.

## 2. What live edit needs

### 2.1 Who talks to whom

```text
 Editor window (origin E)                          Page in an iframe (origin P)
 ┌──────────────────────────────┐   postMessage   ┌──────────────────────────────────┐
 │ createEditorBridge()         │ <─────────────> │ createPageBridge()                │
 │   EditSession (holds writer) │  exact origins  │   LiveLayout store -> re-render   │
 │   Publish button             │  + source check │   <exp-live-edit> overlay         │
 └──────────────────────────────┘                 └──────────────────────────────────┘
          │ GraphQL (user's auth, server side or bearer)
          v
     Exponential: updateContent(publish:false), publishDraft
```

- The **page** renders the layout with a framework renderer in edit mode: every editable spot carries
  `data-exp-*` attributes (content id, field identifier, block id, whether the block belongs to a shared layout).
- The **overlay** (`<exp-live-edit>`, a framework-free custom element) outlines editable spots, lets the user edit
  plain-text fields in place (`contenteditable="plaintext-only"`, read with `textContent`, never `innerHTML`), and
  sends what changed to the editor. It holds no credentials.
- The **editor** owns the `EditSession`, the only part that writes. It debounces field edits, writes them as a draft,
  and sends the page a patch. The page applies the patch to its in-memory layout and re-renders: no reload.
- **Publish** is a separate button of the editor (the overlay's toolbar button works only when the editor allows it
  and confirms, see 2.6). It publishes the
  drafts of the session; nothing is published by editing.
- The same session can run in one window (`createLocalChannel`), for a page that is its own editor.

### 2.2 What is editable inline (today)

| What | Where it lives | Today |
| --- | --- | --- |
| Text fields of a block's items (`title`, `name`, `short_title`, `intro` as text) | the content of a manual collection | yes: `updateContent(publish:false)` + `publishDraft` |
| Rich text of an item (`intro`, `body`) | content, `ezxmltext` | as plain text only (`format: TEXT`, a paragraph per block) |
| Block parameters (`title` of a title block, `content` of a text block, `use_link` ...) | `explayouts_block_parameter` | **no**: needs K3, K5 |
| View type, item view type, block name | `explayouts_block` | **no**: needs K3, K5 |
| Collection items (add, remove, reorder) | `explayouts_collection_item` | **no**: needs K3, K10 |
| Blocks of a linked zone | the shared layout | never here: edit the shared layout (SDK marks them `shared`) |
| Items of a dynamic collection | a query | not rendered headless today (needs K9) |

### 2.3 Drafts on today's API

Because every `updateContent(publish:false)` starts again from the published version, the session keeps **all pending
field values of a content** and sends all of them with every save; the newest draft then holds every edit. Older
drafts of the same session are left behind (there is no `discardDraft`, K2); the session reports them
(`session.staleDrafts()`), and the editor of the administration can remove them. `publish()` publishes only the newest
draft of each content. With K1 (`updateDraft`) the session writes into one draft instead; the switch is internal.

Writes of one content run one at a time (saves and publishes in one chain per content). Edits typed while Publish
runs are kept and go into the next draft; a draft is forgotten after Publish only if it is still the newest one and
no edit came after it. When a `publishDraft` fails part way, `PublishError.results` lists what was published; the
other drafts stay for the next Publish. Escape on a field never edited before drops it from the session
(`revertField`): a content left without edits writes no draft, and a draft that held the field is not published.

**Concurrent editors.** With a `reader`, the session reads `modified` of each content when it first edits it and
again before Publish; when it changed (someone published in between), Publish refuses with `ConcurrentEditError`
and publishes nothing. `modified` has a resolution of one second and the check and the publish are two requests, so
this is a guard, not a lock: K13 asks the kernel for the real check.

### 2.4 Preview

- **Live (no reload):** the patch the editor sends carries the field values the user typed, nothing else. The page
  applies it to the items with that content id and re-renders. Values are always rendered as text.
- **Reload / shared preview:** `preview(token)` reads one content version. A page whose layout shows drafts of several
  contents, or a layout draft, cannot be rendered by the server from one token: that needs K6 (a layout preview
  token). Until then a reload shows the published page plus nothing of the session (the editor re-sends its patches
  after `ready`, so an iframe reload shows the edits again).

### 2.5 The postMessage protocol (`exponential-live-edit/1`)

Every message is `{ protocol: 'exponential-live-edit/1', channel, type, ...fields }`; `channel` is a random id the
editor makes in `hello` and the page echoes. Messages:

| Direction | type | fields |
| --- | --- | --- |
| editor -> page | `hello` | `channel` |
| page -> editor | `ready` | `channel`, `layoutId?` |
| page -> editor | `select` | `target` (contentId?, field?, blockId?) |
| page -> editor | `field-input` | `contentId`, `field`, `value`, `format?` (`RAW` or `TEXT`) |
| page -> editor | `field-revert` | `contentId`, `field` (Escape: drop the field from the session) |
| page -> editor | `publish-request`, `discard-request` | none |
| editor -> page | `patch` | `contentId`, `fields` (`{ identifier: value }`) |
| editor -> page | `saved` | `draft` (`contentId`, `version`, `status`) |
| editor -> page | `published` | `results` (each `contentId`, `version`, `status`) |
| editor -> page | `discarded` | none |
| editor -> page | `error` | `code`, `message` |

Rules, each enforced in code and tested:

- **Origins are exact**, on both sides: a bridge is created with the other side's origin (`https://host[:port]`, or
  `http://localhost` / `127.0.0.1` for development); `*`, a path, credentials in the URL, `null` or another scheme are
  refused. Outgoing messages use that origin as `targetOrigin`, never `*`.
- **Source check:** an incoming message must come from the expected window (`frame.contentWindow` for the editor,
  `window.parent` for the page), not only the expected origin.
- **Strict shape:** a message with an unknown type, a missing or mistyped field, an unknown key or an oversized value
  (64 KiB per string, 200 fields per patch) is dropped. An unknown key is refused so that nothing, a token included,
  can ride along.
- **No secrets:** no message type has a place for a token, key, cookie or password. The preview token never leaves
  the editor's server side; credentials stay with the session's writer.
- **Text only:** values are rendered as text by every renderer; the overlay reads `textContent`, uses
  `contenteditable="plaintext-only"` where the browser has it (else `true`), and pastes and drops plain text only.
- **Format in the markup:** `fieldAttributes()` writes `data-exp-format` (`text` for rich text such as ezxmltext and
  ezrichtext, `raw` otherwise) and the overlay sends it; the editor writes with the format of its own map and refuses
  a message that names another one (`FORMAT_MISMATCH`). A patched rich text field stays a rich text value (`{ text }`).
- **No echo under the caret:** the page holds back patches of the field being typed in until its edit ends, so the
  framework does not render that element again while the user types; Escape shows the old value again (`restore`).
- **Rate:** the editor takes at most `maxMessagesPerSecond` (60) messages a second from the page and drops the rest,
  with one `RATE_LIMITED` error a second; a session edits at most `maxContents` (50) contents.

### 2.6 Trust boundary

The editor trusts its own user, its own writer and the layout **it** read; it does not trust the page. The page is
a public site that may render content of other authors (and so, in the worst case, script that got in through
content), and it runs in another origin. So:

- the editor accepts `field-input` only for (content, field) pairs present in the layout it fetched itself
  (`editableFields(layout)`, or the `fields` it names), never for ids the page invents (`NOT_EDITABLE`);
- the write format comes from the editor's map, not from the page;
- a `publish-request` from the page is refused unless the editor turned on `pagePublish`, and then it still asks
  `confirm()` each time; the editor's own Publish button is the normal way;
- `select` only shows a form; `discard-request` only forgets the session's unsaved values;
- the page never receives a credential, a preview token or an id it did not already show.

A page that is its own editor (`createLocalChannel`) is one origin and one trust zone; there the page's Publish
button publishes.

### 2.7 Origins in practice

- **Sandboxed frames:** an `<iframe sandbox>` without `allow-same-origin` has the origin `null`; `checkOrigin` refuses
  it and the bridges ignore its messages. Frame the page without `sandbox`, or with `allow-scripts allow-same-origin`.
- **Internationalized domain names:** origins are compared exactly as the browser reports them, which is the
  punycode form (`https://xn--bcher-kva.example`). Pass that form; a Unicode origin is refused.
- **Top-level pages:** for a page the editor opened in its own tab or window (not a frame), the page bridge's `parent`
  is `window.opener`, and the editor's `frame()` returns the window `window.open()` gave. Open it without `noopener`,
  or the page has no way back.
- **Same origin:** editor and page on one origin still use the exact origin and the window check.

### 2.8 Cache rules

- A page in edit mode or preview is `Cache-Control: private, no-store` and sends no CDN tag header.
- Published pages: `layoutCacheTags()` gives the tags of the answer plus local tags `exp-layout-<id>` of the layout
  and of every layout a linked zone reaches (link chains followed as the kernel follows them, with a seen-list;
  `fetchLayout()` reads the layouts of the chain). The kernel never purges the local tags (K8), so revalidate them
  with a TTL or your own hook until it does.

## Missing kernel pieces

Proposed GraphQL signatures; each guard in the SDK carries the name in the first column
(`KernelPieceMissingError: ... not available until the kernel offers <name>`). `detectKernelPieces(client)` reads the
schema (introspection) and enables a piece once the kernel has it.

| Name | Proposed signature | Why |
| --- | --- | --- |
| K1 `updateDraft` | `updateDraft(id: Int!, version: Int!, fields: [FieldInput!]!, language: String): ContentPayload` | write into an existing draft of one's own; today each save makes a new version from the published one |
| K2 `discardDraft` | `discardDraft(id: Int!, version: Int!): ContentPayload` (status `DELETED`) | remove the drafts a session leaves behind; a Discard button |
| K3 `createLayoutDraft` | `createLayoutDraft(id: Int, identifier: String): LayoutDraftPayload` with `type LayoutDraftPayload { status: MutationStatus!  layout: LayoutDraft }` | the draft of a layout (`expLayoutsCoreLayoutService::createDraft`), existing one returned |
| K4 `layoutDraft` | `layoutDraft(id: Int, identifier: String): LayoutDraft` (`LayoutDraft` = `Layout` plus `publishedId: Int`) | read the draft, for editors (`explayouts_ui_api/edit`) |
| K5 `updateLayoutBlock` | `updateLayoutBlock(layoutId: Int!, blockId: Int!, parameters: [LayoutBlockParameterInput!], viewType: String, itemViewType: String, name: String): LayoutBlockPayload` with `input LayoutBlockParameterInput { name: String!  value: String }` | edit a block of the draft; refused for a block of a published shared layout, as the SPA refuses it |
| K6 `layoutPreview` | `createLayoutPreviewToken(layoutId: Int!, contents: [PreviewVersionInput!], ttl: Int): PreviewToken` + `layoutPreview(token: String!, language: String): Layout` with `input PreviewVersionInput { id: Int!  version: Int! }` | render a layout draft with drafts of its items, server side and for shared preview links |
| K7 `publishLayout` | `publishLayout(id: Int!): LayoutDraftPayload` and `discardLayoutDraft(id: Int!): LayoutDraftPayload` | the Publish and Discard buttons for layout changes |
| K8 `layoutCacheTags` | the layout answer names `lay<id>` (and `lay<shared id>` of every linked zone); publishing a layout emits the event `layout_publish` (`layoutId`, `identifier`) to webhooks and subscriptions, and `tagsForEvent` maps it | revalidate pages when a layout changes |
| K9 `blockResults` | `LayoutBlock.results(limit: Int, offset: Int): [Content!]!` for manual and dynamic collections, plus `LayoutBlock.collectionOffset: Int`, `collectionLimit: Int` | render a dynamic collection headless |
| K10 `setLayoutBlockItems` | `setLayoutBlockItems(layoutId: Int!, blockId: Int!, nodeIds: [Int!]!): LayoutBlockPayload` | add, remove and reorder manual items on the draft |
| K11 `layoutBlockDefinitions` | `layoutBlockDefinitions: [LayoutBlockDefinition!]!` with `identifier name category isContainer placeholders viewTypes { identifier name } contentParameters hasCollection` | know which parameters a block has and which are editable |
| K12 `blockUuid` | `LayoutBlock.uuid: String!` kept by `createDraft` and `publish` (or `publishedBlockId: Int` on a draft's block) | address the same block across draft and publish |
| K13 `publishCheck` | `Content.currentVersion: Int!` and `publishDraft(id: Int!, version: Int!, expectedVersion: Int)` answering the error code `CONFLICT` when the published version is no longer `expectedVersion` | a real check for concurrent editors (the SDK compares `modified` before Publish: one-second resolution, two requests) |
| K14 `zoneSource` | `LayoutZone.sourceLayoutId: Int` and `sourceZone: String`: the end of the link chain the kernel already resolves (`sourceZoneId`) | the owner of a linked zone's blocks after more than one hop, without reading every layout of the chain |

None of these is built here: the kernel decides and builds them through its own gates. The SDK's guards and types
follow these names, so adopting a piece is a small change.

## 3. Package shape

- `@exponentialcms/layouts` (core): `layoutQuery()` (variables only, checked item selection, nested children to a
  depth), `fetchLayout()` (also reads the layouts of link chains), the typed model (`Layout`, `LayoutZone`,
  `LayoutBlock`) and `toLayout()`, `createBlockRegistry()` with a fallback, `isLinkedZone()` / `zoneOwner()` /
  `linkedLayoutIds()` (zone linking per the kernel rules), `linkChainLayoutIds()`, `layoutCacheTags()`,
  `layoutResponseHeaders()`, `renderTree()` (framework-neutral), `fieldAttributes()`, `fieldFormatOf()`,
  `fieldText()`, `applyContentPatch()`, `createLiveLayout()` (a store; also a Svelte store).
- `./react`: `Layout`, `Zone`, `UnknownBlock` and `useLiveLayout()`. `./vue`: `ExpLayout`, `ExpZone`, `UnknownBlock`
  and `useLiveLayout()`.
- `./svelte`: `svelteLayoutTree()` and `liveLayoutStore()`; `.svelte` components in `examples/` (Svelte 4 and 5 in
  its non-runes mode; compiling them needs the Svelte compiler, so the package ships none).
- `./astro`: `astroLayoutData()`, `attributeString()`, `escapeHtml()` and `.astro` components in `examples/`.
- `./edit`: the protocol (`parsePageMessage()`, `parseEditorMessage()`, `checkOrigin()`), `createEditorBridge()`,
  `createPageBridge()`, `createLocalChannel()`, `createEditSession()` (with `PublishError`, `ConcurrentEditError`),
  `editableFields()`, `defineLiveEditElement()`, `detectKernelPieces()`, `requireKernelPiece()`,
  `KernelPieceMissingError`.

## 4. Open questions for the kernel

1. Should a layout draft keep the published layout's id (Netgen style) instead of a new row? It would make K12 mostly
   unnecessary.
2. Should `updateContent(publish:false)` reuse the user's newest draft of the same language (as the administration's
   edit view does when it offers "edit the existing draft")? That would make K1 a flag instead of a mutation.
3. Which policy guards layout drafts over GraphQL: `explayouts_ui_api/edit`, or a new `explayouts/edit`?
4. `layout(id: null)` (an explicit null, the only argument) passes the "exactly one" check and then falls through to
   `layoutForPath(null)`, which answers the front page layout. Should an explicit null answer `null` (the mock does),
   or be refused?
