# Changelog

## 1.0.3 (2026-12-10)

- Updated: Published from GitHub Actions with npm provenance: the package page on npmjs.com links the commit
  and the workflow run that built this version. The code is the same as in 1.0.2.

## 1.0.2 (2026-12-09)

The first release on npm. The GitHub tag v1.0.0 marks an earlier state of this work and was never published
to npm; everything since the start of the package is listed here.

- Updated: The license expression is `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`, in that order everywhere.
  LICENSING.md explains the choice, the texts are in the root (LICENSE-*) and in LICENSES/ with REUSE.toml, so
  GitHub and npm both detect the licenses.
- Added: CONTRIBUTING.md, and the release workflow: a tag `v<version>` on main publishes the package to npm with
  provenance after the release gates (metadata, license, docs, npm pack contents, publint, Are the types wrong?).
- Added: `layoutQuery()` and `fetchLayout()`: a layout by id, identifier or URL alias, with its zones, blocks,
  parameters, items and nested children; the lookup only as a variable, the item selection checked.
- Added: The typed model (`Layout`, `LayoutZone`, `LayoutBlock`, `toLayout()`), `zoneOf()`, `childrenByPlaceholder()`
  and `walkBlocks()`.
- Added: `createBlockRegistry()`: block components by definition or definition and view type, with a fallback.
- Added: Zone linking as the kernel defines it (`isLinkedZone()`, `zoneOwner()`, `linkedLayoutIds()`): both halves,
  and blocks of a linked zone belong to the shared layout.
- Added: `layoutCacheTags()` and `layoutResponseHeaders()` (`private, no-store` and no tag header for a preview).
- Added: `renderTree()`, `fieldAttributes()` and `fieldText()`: the framework-neutral render tree and the edit
  attributes of the overlay.
- Added: `applyContentPatch()` and `createLiveLayout()`, a store that follows the Svelte store contract.
- Added: `./react` (`Layout`, `Zone`, `UnknownBlock`, `useLiveLayout`) and `./vue` (`ExpLayout`, `ExpZone`,
  `UnknownBlock`, `useLiveLayout`).
- Added: `./svelte` (`svelteLayoutTree`, `liveLayoutStore`) and `./astro` (`astroLayoutData`, `attributeString`,
  `escapeHtml`), with example components in `examples/`.
- Added: `./edit`: the live edit protocol `exponential-live-edit/1` (strict parsing, exact origins, no secrets), the
  editor and page bridges, a local channel, the edit session (drafts with `updateContent(publish: false)`, Publish
  with `publishDraft`), the `<exp-live-edit>` overlay, and the guards of the kernel pieces that are missing
  (`KernelPieceMissingError`, `detectKernelPieces()`).
- Added: `docs/design.md`: what the kernel offers for layouts and drafts, the live edit flow, and the missing kernel
  pieces with proposed GraphQL signatures.
- Updated: Live edit after review: writes of one content run one at a time and edits typed during Publish are kept;
  a Publish that fails part way reports what was published (`PublishError`); a publish by someone else in between
  is refused (`ConcurrentEditError`, with `reader`); Escape drops a field from the session (`revertField`,
  `field-revert`); a session edits at most `maxContents` contents.
- Updated: The editor does not trust the page: edits only of fields of the layout it read itself
  (`editableFields`), in their format (`data-exp-format`, `format` of `field-input`, `fieldFormatOf`), at most
  `maxMessagesPerSecond`, and Publish from the page only with `pagePublish` and its confirmation.
- Updated: The page holds back patches of the field being typed in until the edit ends; a patched rich text field
  stays rich text; the overlay falls back to `contenteditable="true"` and always pastes and drops plain text.
- Updated: `fetchLayout()` follows link chains and `layoutCacheTags()` tags every layout they reach
  (`linkChainLayoutIds()`); the kernel pieces `publishCheck` and `zoneSource` are proposed; the documentation covers
  the trust boundary, null origins, punycode and `window.opener`.
- Added: `npm run docs:api` writes docs/api-reference.md from the TSDoc of every entry point (`.`, `./react`,
  `./vue`, `./svelte`, `./astro`, `./edit`); every export has a summary and a type-checked example, and
  `npm run docs:check` type-checks every TypeScript block of the README, docs/ and the API reference.
- Added: Runtime cases (test/runtime/cases.mjs), run in Node.js, Bun, Deno and workerd in CI: reading a layout through
  the client over real HTTP with link chains and an AbortSignal, the model, the render tree, cache tags and headers,
  live patches, and live edit over postMessage with the session writing drafts and publishing.
- Updated: The README follows the package standard: install with peers and their versions, a quick start that
  compiles, configuration and errors tables, runtime compatibility as CI really tests it, and the security of live
  edit (an editor's credentials never as an API key in a browser, exact postMessage origins, drafts and a separate
  Publish). It names what Exponential needs: 6.0.15 or later (main) with the GraphQL API on and the explayouts
  schema extension (`graphql.ini [GraphQLSettings] SchemaExtensionList[]=expGraphQLLayoutsExtension`, the default).
- Updated: CI runs the shared package CI with the release gates blocking, and the runtime matrix.
- Updated: The development pin of `@exponentialcms/client` moves to a commit that calls the runtime's fetch as a
  plain function; the older one failed in workerd with "Illegal invocation" (a defect of the client, not of this
  package, found by the new workerd runtime cases).
