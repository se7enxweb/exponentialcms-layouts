/** The layout query: built with variables only, the item selection checked, the children nested to a depth. */

import type { ExponentialClient } from '@exponentialcms/client';
import { checkSelection } from '@exponentialcms/query';
import { toLayout, type Layout, type LayoutItem, type RawLayout } from './model.js';
import { layoutCacheTags, linkChainLayoutIds } from './tags.js';

/**
 * Which layout: by its id, its identifier, or the URL alias of a page (`''` is the front page).
 *
 * @example
 * ```ts
 * import { fetchLayout, type LayoutLookup } from '@exponentialcms/layouts';
 *
 * const by: LayoutLookup = { urlAlias: '' };   // the front page
 * const { layout: front } = await fetchLayout(client, by);
 * ```
 */
export type LayoutLookup = { id: number } | { identifier: string } | { urlAlias: string };

/**
 * Options of {@link layoutQuery}.
 *
 * @example
 * ```ts
 * import { layoutQuery, type LayoutQueryOptions } from '@exponentialcms/layouts';
 *
 * const options: LayoutQueryOptions = { items: 'name url ... on ng_article { title }', depth: 2 };
 * const { query, variables } = layoutQuery({ id: 29 }, options);
 * ```
 */
export interface LayoutQueryOptions {
  /**
   * The fields of each item of a block's collection (a GraphQL selection without braces); `id` is always added.
   * Default: `id name url`. A selection is code you write, never visitor input.
   */
  items?: string;
  /** How deep containers nest (children of children ...); default 3, at most 8. */
  depth?: number;
  /** The name of the operation; default `ExponentialLayout`. */
  operationName?: string;
}

const DEFAULT_ITEMS = 'name url';
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function blockSelection(items: string, depth: number): string {
  const children = depth > 0 ? ` children { ${blockSelection(items, depth - 1)} }` : '';
  return `id definition viewType itemViewType name position placeholder collectionType parameters { name value } items { id ${items} }${children}`;
}

function lookupOf(by: LayoutLookup): { name: 'id' | 'identifier' | 'urlAlias'; type: 'Int' | 'String'; value: number | string } {
  const keys = Object.keys(by).filter((k) => (by as Record<string, unknown>)[k] !== undefined);
  if (keys.length !== 1) throw new TypeError('layoutQuery needs exactly one of id, identifier and urlAlias');
  if ('id' in by) {
    if (!Number.isInteger(by.id) || by.id <= 0) throw new TypeError('layoutQuery: id must be a positive integer');
    return { name: 'id', type: 'Int', value: by.id };
  }
  if ('identifier' in by) {
    if (typeof by.identifier !== 'string' || by.identifier === '') throw new TypeError('layoutQuery: identifier must be a non-empty string');
    return { name: 'identifier', type: 'String', value: by.identifier };
  }
  if (typeof by.urlAlias !== 'string') throw new TypeError('layoutQuery: urlAlias must be a string');
  return { name: 'urlAlias', type: 'String', value: by.urlAlias };
}

/**
 * Builds the query of one layout with its zones, blocks, parameters, items and nested children. The lookup value is
 * always a variable, never part of the document; the item selection is checked with `checkSelection`.
 *
 * @param by - `{ id }`, `{ identifier }` or `{ urlAlias }` (`''` is the front page).
 * @throws TypeError for a lookup that is not exactly one of them, a bad depth or a refused selection.
 *
 * @example
 * ```ts
 * import { layoutQuery } from '@exponentialcms/layouts';
 *
 * const { query, variables } = layoutQuery({ urlAlias: 'fit-healthy' }, { items: 'name url ... on ng_article { title }' });
 * const data = await client.request(query, variables);
 * ```
 */
export function layoutQuery(by: LayoutLookup, options: LayoutQueryOptions = {}): { query: string; variables: Record<string, unknown>; operationName: string } {
  const lookup = lookupOf(by);
  const depth = options.depth ?? 3;
  if (!Number.isInteger(depth) || depth < 0 || depth > 8) throw new TypeError('layoutQuery: depth must be an integer from 0 to 8');
  const items = checkSelection(options.items ?? DEFAULT_ITEMS);
  const operationName = options.operationName ?? 'ExponentialLayout';
  if (!NAME.test(operationName)) throw new TypeError('layoutQuery: operationName must be a GraphQL name');
  const query =
    `query ${operationName}($${lookup.name}: ${lookup.type}!) { layout(${lookup.name}: $${lookup.name}) { ` +
    `id identifier name type shared modified zones { identifier linkedLayoutId linkedZone blocks { ${blockSelection(items, depth)} } } } }`;
  return { query, variables: { [lookup.name]: lookup.value }, operationName };
}

/**
 * What {@link fetchLayout} answers.
 *
 * @example
 * ```ts
 * import { fetchLayout, type FetchedLayout } from '@exponentialcms/layouts';
 *
 * const fetched: FetchedLayout = await fetchLayout(client, { urlAlias: 'fit-healthy' });
 * console.log(fetched.layout?.identifier, fetched.cacheTags, fetched.linkedLayouts.length);
 * ```
 */
export interface FetchedLayout<TItem extends LayoutItem = LayoutItem> {
  /** The layout, or `null` when there is none (no rule for the page, an unknown id). */
  layout: Layout<TItem> | null;
  /** The purge tags of the answer plus the local layout tags of the layout and its link chains (see {@link layoutCacheTags}). */
  cacheTags: string[];
  /** The layouts read to follow link chains past the first hop (zones only, no blocks). */
  linkedLayouts: Layout[];
}

/** The most layouts `fetchLayout` reads to follow link chains (a guard; the kernel stops at a cycle). */
const MAX_LINK_READS = 16;

const LINKS_QUERY =
  'query ExponentialLayoutLinks($id: Int!) { layout(id: $id) { id identifier name type shared modified zones { identifier linkedLayoutId linkedZone } } }';

/**
 * Reads a layout through a client and returns the typed model and its cache tags. With `followLinks` (the default)
 * it also reads the zones of the layouts its linked zones reach (one small query per layout of a chain past the
 * first hop), so the cache tags name every layout whose change shows on the page.
 *
 * @example
 * ```ts
 * import { createClient } from '@exponentialcms/client';
 * import { fetchLayout } from '@exponentialcms/layouts';
 *
 * const client = createClient({ url: 'https://www.example.com' });
 * const { layout, cacheTags } = await fetchLayout(client, { urlAlias: '' });
 * ```
 */
export async function fetchLayout<TItem extends LayoutItem = LayoutItem>(
  client: Pick<ExponentialClient, 'execute'>,
  by: LayoutLookup,
  options: LayoutQueryOptions & { signal?: AbortSignal; followLinks?: boolean } = {},
): Promise<FetchedLayout<TItem>> {
  const { query, variables, operationName } = layoutQuery(by, options);
  const signal = options.signal ? { signal: options.signal } : {};
  const result = await client.execute<{ layout: RawLayout | null }>(query, variables, { operationName, ...signal });
  const layout = result.data.layout ? toLayout<TItem>(result.data.layout) : null;
  if (!layout) return { layout, cacheTags: [...result.cacheTags], linkedLayouts: [] };
  const linkedLayouts: Layout[] = [];
  if (options.followLinks !== false) {
    const read = new Set<number>([layout.id]);
    for (let reads = 0; reads < MAX_LINK_READS; reads++) {
      const next = linkChainLayoutIds(layout, linkedLayouts).find((id) => !read.has(id));
      if (next === undefined) break;
      read.add(next);
      const linked = await client.execute<{ layout: RawLayout | null }>(LINKS_QUERY, { id: next }, { operationName: 'ExponentialLayoutLinks', ...signal });
      if (linked.data.layout) linkedLayouts.push(toLayout(linked.data.layout));
    }
  }
  return { layout, cacheTags: layoutCacheTags(layout, result.cacheTags, linkedLayouts), linkedLayouts };
}
