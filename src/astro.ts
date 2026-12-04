/**
 * Astro helpers of Exponential Layouts: the render tree an `.astro` component walks (see
 * `examples/astro/Layout.astro`), escaped attribute strings for hand-written HTML, and the response headers of a page.
 *
 *   import { astroLayoutData } from '@exponentialcms/layouts/astro';
 */

import type { Layout, LayoutItem } from './model.js';
import type { BlockRegistry } from './registry.js';
import { renderTree, type EditAttributes, type RenderOptions, type RenderTree } from './render.js';
import { layoutCacheTags, layoutResponseHeaders, type LayoutResponseHeaderOptions } from './tags.js';

const ATTRIBUTE_NAME = /^[a-z][a-z0-9-]*$/;

/**
 * Escapes text for HTML (`& < > " '`), for a text node or a quoted attribute value.
 *
 * @example
 * ```ts
 * import { escapeHtml } from '@exponentialcms/layouts/astro';
 *
 * escapeHtml('<b>"Hi"</b>'); // '&lt;b&gt;&quot;Hi&quot;&lt;/b&gt;'
 * ```
 */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * The attributes as an HTML string (` name="value"` ...), names checked, values escaped; for `set:html` or a string
 * template. In an `.astro` template prefer spreading the object (`<div {...node.attributes}>`).
 *
 * @throws TypeError for an attribute name that is not lower-case letters, digits and `-`.
 *
 * @example
 * ```ts
 * import { attributeString } from '@exponentialcms/layouts/astro';
 *
 * attributeString({ 'data-exp-block': '10' }); // ' data-exp-block="10"'
 * ```
 */
export function attributeString(attributes: EditAttributes): string {
  let out = '';
  for (const [name, value] of Object.entries(attributes)) {
    if (!ATTRIBUTE_NAME.test(name)) throw new TypeError(`attributeString: "${name}" is not an attribute name`);
    out += ` ${name}="${escapeHtml(value)}"`;
  }
  return out;
}

/** What {@link astroLayoutData} gives a page. */
export interface AstroLayoutData<C, TItem extends LayoutItem = LayoutItem> {
  tree: RenderTree<C, TItem>;
  /** The page's cache tags (empty for a preview). */
  cacheTags: string[];
  /** The response headers: `Astro.response.headers.set(...)` each. */
  headers: Record<string, string>;
}

/**
 * Everything an Astro page needs to render a layout: the render tree (components from your registry, attributes to
 * spread), the cache tags, and the response headers (`private, no-store` and no tags for a preview or edit view).
 *
 * @param serverTags - `cacheTags` of `fetchLayout()` (or `ClientResult.cacheTags`).
 *
 * @example
 * ```astro
 * ---
 * import { fetchLayout } from '@exponentialcms/layouts';
 * import { astroLayoutData } from '@exponentialcms/layouts/astro';
 * const { layout, cacheTags } = await fetchLayout(client, { urlAlias: Astro.params.path ?? '' });
 * const data = layout && astroLayoutData(layout, registry, cacheTags, { cdn: 'cloudflare' });
 * if (data) for (const [name, value] of Object.entries(data.headers)) Astro.response.headers.set(name, value);
 * ---
 * ```
 */
export function astroLayoutData<C, TItem extends LayoutItem>(
  layout: Layout<TItem>,
  registry: BlockRegistry<C>,
  serverTags: readonly string[] = [],
  options: RenderOptions & LayoutResponseHeaderOptions = {},
): AstroLayoutData<C, TItem> {
  const preview = options.preview === true || options.edit === true;
  const cacheTags = preview ? [] : layoutCacheTags(layout, serverTags);
  return {
    tree: renderTree(layout, registry, { edit: options.edit === true }),
    cacheTags,
    headers: layoutResponseHeaders(cacheTags, { ...options, preview }),
  };
}
