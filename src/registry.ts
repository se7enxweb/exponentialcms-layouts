/** The block component registry: which component renders which block definition and view type, with a fallback. */

import type { LayoutBlock, LayoutItem } from './model.js';

const KEY = /^[A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)?$/;

/**
 * A registry of block components of one framework (or render functions); immutable.
 *
 * @example
 * ```ts
 * import { createBlockRegistry, type BlockRegistry } from '@exponentialcms/layouts';
 *
 * const names: BlockRegistry<string> = createBlockRegistry({ blocks: { title: 'TitleBlock', 'list:grid': 'GridList' }, fallback: 'Unknown' });
 * names.resolve({ definition: 'list', viewType: 'grid' }); // 'GridList'
 * names.has({ definition: 'html', viewType: null });       // false
 * ```
 */
export interface BlockRegistry<C> {
  /**
   * The component of a block: the one registered for `definition:viewType`, else for `definition`, else the
   * fallback.
   */
  resolve(block: Pick<LayoutBlock<LayoutItem>, 'definition' | 'viewType'>): C;
  /** Whether a component (not the fallback) is registered for the block. */
  has(block: Pick<LayoutBlock<LayoutItem>, 'definition' | 'viewType'>): boolean;
  /** A new registry with one more component (`'list'` or `'list:grid'`). */
  with(key: string, component: C): BlockRegistry<C>;
  /** The registered keys, in the order they were added. */
  keys(): string[];
  readonly fallback: C;
}

function checkKey(key: string): string {
  if (!KEY.test(key)) throw new TypeError(`block registry: "${key}" is not a definition or definition:viewType`);
  return key;
}

function build<C>(entries: Map<string, C>, fallback: C): BlockRegistry<C> {
  const lookup = (block: Pick<LayoutBlock<LayoutItem>, 'definition' | 'viewType'>): C | undefined =>
    (block.viewType ? entries.get(`${block.definition}:${block.viewType}`) : undefined) ?? entries.get(block.definition);
  return {
    resolve: (block) => lookup(block) ?? fallback,
    has: (block) => lookup(block) !== undefined,
    with: (key, component) => build(new Map(entries).set(checkKey(key), component), fallback),
    keys: () => [...entries.keys()],
    fallback,
  };
}

/**
 * Creates a block registry: components by block definition (`title`, `list`) or definition and view type
 * (`list:grid`), and a fallback for every other block (a block definition the front end does not know yet must never
 * break the page).
 *
 * @throws TypeError for a key that is not `definition` or `definition:viewType` (letters, digits, `_`, `-`).
 *
 * @example
 * ```ts
 * import { createBlockRegistry } from '@exponentialcms/layouts';
 * import { UnknownBlock, type BlockComponent } from '@exponentialcms/layouts/react';
 *
 * const blocks = createBlockRegistry<BlockComponent>({
 *   blocks: { title: Title, list: List, 'list:grid': Grid },
 *   fallback: UnknownBlock,
 * });
 * blocks.resolve({ definition: 'list', viewType: 'grid' }); // Grid
 * ```
 */
export function createBlockRegistry<C>(options: { blocks?: Record<string, C>; fallback: C }): BlockRegistry<C> {
  const entries = new Map<string, C>();
  for (const [key, component] of Object.entries(options.blocks ?? {})) entries.set(checkKey(key), component);
  return build(entries, options.fallback);
}
