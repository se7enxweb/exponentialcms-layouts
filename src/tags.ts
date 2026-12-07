/** Cache tags of a layout answer. */

import { cdnCacheTagHeaders, type CdnName } from '@exponentialcms/client';
import type { Layout, LayoutItem } from './model.js';

/**
 * The prefix of the local layout tags: `exp-layout-29`.
 *
 * @example
 * ```ts
 * import { LAYOUT_TAG_PREFIX } from '@exponentialcms/layouts';
 *
 * await revalidate(`${LAYOUT_TAG_PREFIX}${layout.id}`); // 'exp-layout-29'
 * declare function revalidate(tag: string): Promise<void>;
 * ```
 */
export const LAYOUT_TAG_PREFIX = 'exp-layout-';

/**
 * The ids of the layouts a layout's linked zones reach, following each link chain as the kernel does
 * (`expLayoutsZone::resolveLinkedSource()`: both halves, a seen-list, a cycle or an unknown target stops), through
 * the layouts given in `linked` (the first hop needs none).
 *
 * @example
 * ```ts
 * import { linkChainLayoutIds } from '@exponentialcms/layouts';
 *
 * linkChainLayoutIds(home, [headerFooter, brand]); // [2, 5]: header links to 2, whose header links to 5
 * ```
 */
export function linkChainLayoutIds<TItem extends LayoutItem>(layout: Layout<TItem>, linked: Iterable<Layout<LayoutItem>> = []): number[] {
  const byId = new Map<number, Layout<LayoutItem>>();
  for (const l of linked) byId.set(l.id, l);
  const ids: number[] = [];
  for (const zone of layout.zones) {
    const seen = new Set<string>();
    let next: { layoutId: number | null; zone: string | null } = { layoutId: zone.linkedLayoutId, zone: zone.linkedZone };
    while (next.layoutId !== null && next.layoutId > 0 && next.zone !== null && next.zone !== '') {
      const key = `${next.layoutId}:${next.zone}`;
      if (seen.has(key)) break;
      seen.add(key);
      if (!ids.includes(next.layoutId)) ids.push(next.layoutId);
      const target = byId.get(next.layoutId)?.zones.find((z) => z.identifier === next.zone);
      if (!target) break;
      next = { layoutId: target.linkedLayoutId, zone: target.linkedZone };
    }
  }
  return ids;
}

/**
 * The cache tags of a rendered layout: the purge tags the server named for the answer (the content of the items:
 * `c`, `l`, `p` ...), then the local tags of the layout and of every layout its linked zones reach (`exp-layout-29`,
 * `exp-layout-2`; the chain is followed through the `linked` layouts, which `fetchLayout` reads for you). The kernel
 * names no tag of a layout and fires no event when a layout is published (a missing kernel piece, `layoutCacheTags`),
 * so purge the local tags from your own hook or keep a short TTL. Never send these for a preview or an edit view
 * (those are `private, no-store`).
 *
 * @param serverTags - `ClientResult.cacheTags` of the answer.
 *
 * @example
 * ```ts
 * import { layoutCacheTags, layoutQuery } from '@exponentialcms/layouts';
 *
 * const { query, variables } = layoutQuery({ id: 29 });
 * const result = await client.execute(query, variables);
 * const tags = layoutCacheTags(layout, result.cacheTags); // ['c51', 'l61', ..., 'exp-layout-29', 'exp-layout-2']
 * ```
 */
export function layoutCacheTags<TItem extends LayoutItem>(layout: Layout<TItem>, serverTags: readonly string[] = [], linked: Iterable<Layout<LayoutItem>> = []): string[] {
  const tags = new Set<string>(serverTags);
  tags.add(`${LAYOUT_TAG_PREFIX}${layout.id}`);
  for (const id of linkChainLayoutIds(layout, linked)) tags.add(`${LAYOUT_TAG_PREFIX}${id}`);
  return [...tags];
}

/**
 * Options of {@link layoutResponseHeaders}.
 *
 * @example
 * ```ts
 * import { layoutResponseHeaders, type LayoutResponseHeaderOptions } from '@exponentialcms/layouts';
 *
 * const options: LayoutResponseHeaderOptions = { cdn: 'fastly', prefix: 'site1', sMaxAge: 120 };
 * const headers = layoutResponseHeaders(cacheTags, options);
 * ```
 */
export interface LayoutResponseHeaderOptions {
  /** The page shows a draft, a preview token or the edit overlay: `private, no-store`, no tag header. */
  preview?: boolean;
  /** The CDN whose tag header to write (default `exponential`: `X-Exponential-Cache-Tags`). */
  cdn?: CdnName;
  /** A prefix for every tag (letters, digits, `_ . -`), to share one CDN between sites. */
  prefix?: string;
  /** Seconds a shared cache may keep the page (default 300). */
  sMaxAge?: number;
}

/**
 * The response headers of a page rendered from a layout: for a public page `Cache-Control` with `s-maxage` and the
 * CDN's tag header of the given tags; for a preview or an edit view `Cache-Control: private, no-store` and **no** tag
 * header, so a draft never lands in a shared cache.
 *
 * @example
 * ```ts
 * import { layoutResponseHeaders } from '@exponentialcms/layouts';
 *
 * const headers = layoutResponseHeaders(cacheTags, { cdn: 'cloudflare', preview: Boolean(previewToken) });
 * const response = new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
 * ```
 */
export function layoutResponseHeaders(tags: Iterable<string>, options: LayoutResponseHeaderOptions = {}): Record<string, string> {
  if (options.preview === true) return { 'Cache-Control': 'private, no-store' };
  const sMaxAge = options.sMaxAge ?? 300;
  if (!Number.isInteger(sMaxAge) || sMaxAge < 0) throw new TypeError('layoutResponseHeaders: sMaxAge must be a whole number of seconds');
  return { 'Cache-Control': `public, max-age=0, s-maxage=${sMaxAge}`, ...cdnCacheTagHeaders(tags, options.cdn ?? 'exponential', options.prefix ?? '') };
}
