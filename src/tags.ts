/** Cache tags of a layout answer. */

import { cdnCacheTagHeaders, type CdnName } from '@exponentialcms/client';
import type { Layout, LayoutItem } from './model.js';

/** The prefix of the local layout tags: `exp-layout-29`. */
export const LAYOUT_TAG_PREFIX = 'exp-layout-';

/**
 * The cache tags of a rendered layout: the purge tags the server named for the answer (the content of the items:
 * `c`, `l`, `p` ...), then the local tags of the layout and of every shared layout a zone is linked to
 * (`exp-layout-29`, `exp-layout-2`). The kernel names no tag of a layout and fires no event when a layout is
 * published (a missing kernel piece, `layoutCacheTags`), so purge the local tags from your own hook or keep a short
 * TTL. Never send these for a preview or an edit view (those are `private, no-store`).
 *
 * @param serverTags - `ClientResult.cacheTags` of the answer.
 *
 * @example
 * ```ts
 * import { layoutCacheTags } from '@exponentialcms/layouts';
 *
 * const result = await client.execute(query, variables);
 * const tags = layoutCacheTags(layout, result.cacheTags); // ['c51', 'l61', ..., 'exp-layout-29', 'exp-layout-2']
 * ```
 */
export function layoutCacheTags<TItem extends LayoutItem>(layout: Layout<TItem>, serverTags: readonly string[] = []): string[] {
  const tags = new Set<string>(serverTags);
  tags.add(`${LAYOUT_TAG_PREFIX}${layout.id}`);
  for (const zone of layout.zones) {
    if (zone.linkedLayoutId !== null && zone.linkedZone !== null) tags.add(`${LAYOUT_TAG_PREFIX}${zone.linkedLayoutId}`);
  }
  return [...tags];
}

/** Options of {@link layoutResponseHeaders}. */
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
 * return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
 * ```
 */
export function layoutResponseHeaders(tags: Iterable<string>, options: LayoutResponseHeaderOptions = {}): Record<string, string> {
  if (options.preview === true) return { 'Cache-Control': 'private, no-store' };
  const sMaxAge = options.sMaxAge ?? 300;
  if (!Number.isInteger(sMaxAge) || sMaxAge < 0) throw new TypeError('layoutResponseHeaders: sMaxAge must be a whole number of seconds');
  return { 'Cache-Control': `public, max-age=0, s-maxage=${sMaxAge}`, ...cdnCacheTagHeaders(tags, options.cdn ?? 'exponential', options.prefix ?? '') };
}
