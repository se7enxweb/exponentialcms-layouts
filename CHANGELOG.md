# Changelog

## 1.0.0 (not released yet)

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
