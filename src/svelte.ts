/**
 * Svelte helpers of Exponential Layouts, without the Svelte compiler: the render tree a Svelte component walks (see
 * `examples/svelte/Layout.svelte`), and the live store in Svelte's store contract (`$layout` in a component).
 *
 *   import { svelteLayoutTree, liveLayoutStore } from '@exponentialcms/layouts/svelte';
 */

import { createLiveLayout, type LiveLayout } from './live.js';
import type { Layout, LayoutItem } from './model.js';
import type { BlockRegistry } from './registry.js';
import { renderTree, type RenderOptions, type RenderTree } from './render.js';

/** Svelte's readable store contract. */
export interface ReadableLike<T> {
  subscribe(run: (value: T) => void): () => void;
}

/**
 * The render tree for a Svelte component: zones and blocks with their components (Svelte components from your
 * registry), owners and `data-exp-*` attributes to spread (`<div {...node.attributes}>`); Svelte escapes them.
 *
 * @example
 * ```ts
 * import { createBlockRegistry } from '@exponentialcms/layouts';
 * import { svelteLayoutTree } from '@exponentialcms/layouts/svelte';
 * import Title from './blocks/Title.svelte';
 * import Unknown from './blocks/Unknown.svelte';
 *
 * const tree = svelteLayoutTree(layout, createBlockRegistry({ blocks: { title: Title }, fallback: Unknown }), { edit: false });
 * ```
 */
export function svelteLayoutTree<C, TItem extends LayoutItem>(layout: Layout<TItem>, registry: BlockRegistry<C>, options: RenderOptions = {}): RenderTree<C, TItem> {
  return renderTree(layout, registry, options);
}

/**
 * A live layout as a Svelte store: `$store` is the layout with the patches of live edit applied. The returned object
 * is also the full {@link LiveLayout} (give it to `createPageBridge({ live })`).
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { liveLayoutStore } from '@exponentialcms/layouts/svelte';
 *   export let layout;
 *   const live = liveLayoutStore(layout);
 * </script>
 * <Layout layout={$live} {registry} edit />
 * ```
 */
export function liveLayoutStore<TItem extends LayoutItem>(layout: Layout<TItem> | LiveLayout<TItem>): LiveLayout<TItem> & ReadableLike<Layout<TItem>> {
  return 'subscribe' in layout ? layout : createLiveLayout(layout);
}
