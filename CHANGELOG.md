# Changelog

## Unreleased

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
