/**
 * Live updates of a rendered layout: a content patch (the field values typed in the editor) applied to every item
 * of that content, and a small store the framework helpers subscribe to, so the page re-renders without a reload.
 */

import type { Layout, LayoutBlock, LayoutItem } from './model.js';
import { fieldFormatOf } from './render.js';

/**
 * The new values of fields of one content, by attribute identifier; values are plain text.
 *
 * @example
 * ```ts
 * import { applyContentPatch, type ContentPatch } from '@exponentialcms/layouts';
 *
 * const patch: ContentPatch = { contentId: 51, fields: { title: 'A new title' } };
 * const next = applyContentPatch(layout, patch);
 * ```
 */
export interface ContentPatch {
  contentId: number;
  fields: Readonly<Record<string, string>>;
}

function patchBlocks<TItem extends LayoutItem>(blocks: LayoutBlock<TItem>[], patch: ContentPatch): { blocks: LayoutBlock<TItem>[]; changed: boolean } {
  let changed = false;
  const out = blocks.map((block) => {
    let itemsChanged = false;
    const items = block.items.map((item) => {
      if (item.id !== patch.contentId) return item;
      itemsChanged = true;
      const next = { ...item } as Record<string, unknown>;
      for (const [field, value] of Object.entries(patch.fields)) {
        if (field === '__proto__' || field === 'constructor' || field === 'prototype' || field === 'id') continue;
        // a rich text value stays an object (its text), so its format is still known after the patch
        next[field] = fieldFormatOf(next[field]) === 'text' ? { text: value } : value;
      }
      return next as TItem;
    });
    const children = patchBlocks(block.children, patch);
    if (!itemsChanged && !children.changed) return block;
    changed = true;
    return { ...block, items, children: children.blocks };
  });
  return { blocks: changed ? out : blocks, changed };
}

/**
 * Applies a content patch to a layout and returns a new layout (the old one is left as it is); every item with that
 * content id, in every block and container, gets the new field values. Blocks and zones that did not change keep
 * their identity, so a framework re-renders only what changed. The id of an item is never changed. A rich text field
 * becomes `{ text }` (shown with `fieldText`), so it stays a rich text field.
 *
 * @example
 * ```ts
 * import { applyContentPatch } from '@exponentialcms/layouts';
 *
 * const next = applyContentPatch(layout, { contentId: 51, fields: { title: 'A new title' } });
 * ```
 */
export function applyContentPatch<TItem extends LayoutItem>(layout: Layout<TItem>, patch: ContentPatch): Layout<TItem> {
  let changed = false;
  const zones = layout.zones.map((zone) => {
    const result = patchBlocks(zone.blocks, patch);
    if (!result.changed) return zone;
    changed = true;
    return { ...zone, blocks: result.blocks };
  });
  return changed ? { ...layout, zones } : layout;
}

/**
 * A store of the layout a page shows; it follows the Svelte store contract (`subscribe` calls at once).
 *
 * @example
 * ```ts
 * import { createLiveLayout, type LiveLayout } from '@exponentialcms/layouts';
 *
 * const store: LiveLayout = createLiveLayout(layout);
 * store.apply({ contentId: 51, fields: { title: 'Changed' } });
 * store.commit();   // after Publish: the patched layout is the new base
 * ```
 */
export interface LiveLayout<TItem extends LayoutItem = LayoutItem> {
  /** The layout now. */
  get(): Layout<TItem>;
  /** Calls `listener` with the layout now and after every change; returns the unsubscribe function. */
  subscribe(listener: (layout: Layout<TItem>) => void): () => void;
  /** Applies a content patch (see {@link applyContentPatch}); remembered, so `set()` of a fresh answer keeps it. */
  apply(patch: ContentPatch): void;
  /** Replaces the layout (a fresh answer of the server); the patches of the session are applied again on top. */
  set(layout: Layout<TItem>): void;
  /** Keeps what is shown as the new unpatched layout (after publishing: the patches are now the published values). */
  commit(): void;
  /** Forgets the patches (after discarding) and shows `layout`, or the unpatched layout. */
  reset(layout?: Layout<TItem>): void;
}

/**
 * Creates the live store of a layout: the page bridge (or a local channel) applies patches to it, and the React and
 * Vue hooks or a Svelte component re-render from it.
 *
 * @example
 * ```ts
 * import { createLiveLayout } from '@exponentialcms/layouts';
 *
 * const live = createLiveLayout(layout);
 * const stop = live.subscribe((next) => render(next));
 * live.apply({ contentId: 51, fields: { title: 'Changed' } });
 * stop();
 * ```
 */
export function createLiveLayout<TItem extends LayoutItem>(initial: Layout<TItem>): LiveLayout<TItem> {
  let base = initial;
  let current = initial;
  const patches = new Map<number, Record<string, string>>();
  const listeners = new Set<(layout: Layout<TItem>) => void>();
  const emit = (): void => {
    for (const listener of [...listeners]) listener(current);
  };
  const rebuild = (): void => {
    let next = base;
    for (const [contentId, fields] of patches) next = applyContentPatch(next, { contentId, fields });
    current = next;
  };
  return {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      listener(current);
      return () => {
        listeners.delete(listener);
      };
    },
    apply(patch) {
      patches.set(patch.contentId, { ...(patches.get(patch.contentId) ?? {}), ...patch.fields });
      const next = applyContentPatch(current, patch);
      if (next === current) return;
      current = next;
      emit();
    },
    set(layout) {
      base = layout;
      rebuild();
      emit();
    },
    commit() {
      patches.clear();
      base = current;
    },
    reset(layout) {
      patches.clear();
      if (layout) base = layout;
      current = base;
      emit();
    },
  };
}
