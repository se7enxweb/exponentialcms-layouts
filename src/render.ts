/**
 * The framework-neutral render tree of a layout (each block with its component, its owner and its edit attributes),
 * and the `data-exp-*` attributes the live edit overlay reads.
 */

import { zoneOwner, type ZoneOwner } from './links.js';
import type { Layout, LayoutBlock, LayoutItem, LayoutZone } from './model.js';
import type { BlockRegistry } from './registry.js';

/**
 * The attributes of an element, as strings.
 *
 * @example
 * ```ts
 * import { fieldAttributes, type EditAttributes } from '@exponentialcms/layouts';
 *
 * const item = layout.zones[0]?.blocks[0]?.items[0];
 * const attributes: EditAttributes = item ? fieldAttributes(item, 'title', { edit: true }) : {};
 * ```
 */
export type EditAttributes = Record<string, string>;

/**
 * Options of rendering: `edit` adds the `data-exp-*` attributes of the overlay.
 *
 * @example
 * ```ts
 * import { renderTree, type RenderOptions } from '@exponentialcms/layouts';
 *
 * const options: RenderOptions = { edit: isPreview };
 * const tree = renderTree(layout, registry, options);
 * ```
 */
export interface RenderOptions {
  edit?: boolean;
}

/**
 * A block of the render tree.
 *
 * @example
 * ```ts
 * import { renderTree, type RenderBlockNode } from '@exponentialcms/layouts';
 *
 * function count(nodes: RenderBlockNode<unknown>[]): number {
 *   return nodes.reduce((n, node) => n + 1 + count(node.children), 0);
 * }
 * const blocks = renderTree(layout, registry).zones.reduce((n, zone) => n + count(zone.blocks), 0);
 * ```
 */
export interface RenderBlockNode<C, TItem extends LayoutItem = LayoutItem> {
  /** A stable key for lists: `b<id>`. */
  key: string;
  block: LayoutBlock<TItem>;
  component: C;
  /** The layout and zone the block belongs to. */
  owner: ZoneOwner;
  /** It may be edited through this layout (false for blocks of a shared layout). */
  editable: boolean;
  /** The attributes of the block's element (empty outside edit mode). */
  attributes: EditAttributes;
  /** The children of a container, by placeholder. */
  placeholders: Record<string, RenderBlockNode<C, TItem>[]>;
  /** The children in their order. */
  children: RenderBlockNode<C, TItem>[];
}

/**
 * A zone of the render tree.
 *
 * @example
 * ```ts
 * import { renderTree, type RenderZoneNode } from '@exponentialcms/layouts';
 *
 * const main: RenderZoneNode<unknown> | undefined = renderTree(layout, registry).zone('main');
 * console.log(main?.owner.shared, main?.blocks.length);
 * ```
 */
export interface RenderZoneNode<C, TItem extends LayoutItem = LayoutItem> {
  key: string;
  zone: LayoutZone<TItem>;
  owner: ZoneOwner;
  attributes: EditAttributes;
  blocks: RenderBlockNode<C, TItem>[];
}

/**
 * The render tree of a layout.
 *
 * @example
 * ```ts
 * import { renderTree, type RenderTree } from '@exponentialcms/layouts';
 *
 * const tree: RenderTree<unknown> = renderTree(layout, registry, { edit: false });
 * for (const zone of tree.zones) console.log(zone.key, zone.blocks.map((b) => b.block.definition));
 * ```
 */
export interface RenderTree<C, TItem extends LayoutItem = LayoutItem> {
  layout: Layout<TItem>;
  attributes: EditAttributes;
  zones: RenderZoneNode<C, TItem>[];
  /** The zones by identifier. */
  zone(identifier: string): RenderZoneNode<C, TItem> | undefined;
}

function blockNode<C, TItem extends LayoutItem>(block: LayoutBlock<TItem>, owner: ZoneOwner, registry: BlockRegistry<C>, edit: boolean): RenderBlockNode<C, TItem> {
  const children = block.children.map((child) => blockNode(child, owner, registry, edit));
  const placeholders: Record<string, RenderBlockNode<C, TItem>[]> = Object.create(null) as Record<string, RenderBlockNode<C, TItem>[]>;
  for (const child of children) (placeholders[child.block.placeholder ?? ''] ??= []).push(child);
  const attributes: EditAttributes = edit
    ? {
        'data-exp-block': String(block.id),
        'data-exp-definition': block.definition,
        'data-exp-owner': String(owner.layoutId),
        ...(owner.shared ? { 'data-exp-shared': 'true' } : {}),
      }
    : {};
  return { key: `b${block.id}`, block, component: registry.resolve(block), owner, editable: !owner.shared, attributes, placeholders, children };
}

/**
 * Builds the render tree of a layout: every zone and block with its component from the registry, the owner of its
 * blocks (a linked zone's blocks belong to the shared layout and are not editable here), the children of containers
 * by placeholder, and in edit mode the `data-exp-*` attributes of the overlay. The Svelte and Astro helpers and both
 * component sets render from it.
 *
 * @example
 * ```ts
 * import { createBlockRegistry, renderTree } from '@exponentialcms/layouts';
 *
 * const tree = renderTree(layout, createBlockRegistry({ blocks: { title: 'title' }, fallback: 'unknown' }));
 * for (const zone of tree.zones) for (const node of zone.blocks) console.log(node.component, node.block.id);
 * ```
 */
export function renderTree<C, TItem extends LayoutItem>(layout: Layout<TItem>, registry: BlockRegistry<C>, options: RenderOptions = {}): RenderTree<C, TItem> {
  const edit = options.edit === true;
  const zones = layout.zones.map((zone) => {
    const owner = zoneOwner(layout, zone);
    const attributes: EditAttributes = edit
      ? { 'data-exp-zone': zone.identifier, 'data-exp-owner': String(owner.layoutId), ...(owner.shared ? { 'data-exp-shared': 'true' } : {}) }
      : {};
    return { key: `z${zone.identifier}`, zone, owner, attributes, blocks: zone.blocks.map((block) => blockNode(block, owner, registry, edit)) };
  });
  return {
    layout,
    attributes: edit ? { 'data-exp-layout': String(layout.id) } : {},
    zones,
    zone: (identifier) => zones.find((z) => z.zone.identifier === identifier),
  };
}

const FIELD = /^[A-Za-z][A-Za-z0-9_-]{0,99}$/;

/**
 * How a field value is edited as text: `'text'` for a rich text value (an object with `text`, `html` or `xml`:
 * ezxmltext, ezrichtext; written as plain text, a paragraph per block), `'raw'` for a string or number (written in
 * the datatype's string format), `undefined` for anything else (not editable as text).
 *
 * @example
 * ```ts
 * import { fieldFormatOf } from '@exponentialcms/layouts';
 *
 * fieldFormatOf('Hello');               // 'raw'
 * fieldFormatOf({ html: '<p>A</p>' });  // 'text'
 * ```
 */
export function fieldFormatOf(value: unknown): 'raw' | 'text' | undefined {
  if (typeof value === 'string' || typeof value === 'number') return 'raw';
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const v = value as Record<string, unknown>;
    if (typeof v['text'] === 'string' || typeof v['html'] === 'string' || typeof v['xml'] === 'string') return 'text';
  }
  return undefined;
}

/**
 * The attributes that make a field of an item editable in the overlay: the content id, the field identifier, its
 * format (`data-exp-format`: `text` for rich text, `raw` otherwise; from the value, or `format`), and
 * `data-exp-inline="text"` for a field edited in place as plain text. Outside edit mode it gives `{}`, so a block
 * component can always spread it.
 *
 * @param item - The item (its `id` is the content object id).
 * @param field - The attribute identifier (`title`, `short_title`, `intro`).
 * @throws TypeError for an identifier that is not letters, digits, `_` or `-`.
 *
 * @example
 * ```tsx
 * import { fieldAttributes, fieldText, type LayoutItem } from '@exponentialcms/layouts';
 *
 * const Heading = ({ item }: { item: LayoutItem }) => <h2 {...fieldAttributes(item, 'title', { edit: true })}>{fieldText(item, 'title')}</h2>;
 * // <h2 data-exp-content="51" data-exp-field="title" data-exp-inline="text" data-exp-format="raw">
 * ```
 */
export function fieldAttributes(item: LayoutItem, field: string, options: RenderOptions & { inline?: boolean; format?: 'raw' | 'text' } = {}): EditAttributes {
  if (!FIELD.test(field)) throw new TypeError(`fieldAttributes: "${field}" is not a field identifier`);
  if (options.edit !== true) return {};
  const format = options.format ?? fieldFormatOf(item[field]);
  return {
    'data-exp-content': String(item.id),
    'data-exp-field': field,
    ...(options.inline === false ? {} : { 'data-exp-inline': 'text' }),
    ...(format ? { 'data-exp-format': format } : {}),
  };
}

/**
 * Reads a field of an item as text for display: a string as it is, a number or boolean as text, a rich text value as
 * its `text` (or nothing), anything else as `''`. Patched values (live edit) are always strings.
 *
 * @example
 * ```ts
 * import { fieldText } from '@exponentialcms/layouts';
 *
 * fieldText({ id: 51, title: 'Hello' }, 'title');                 // 'Hello'
 * fieldText({ id: 51, intro: { text: 'A story.' } }, 'intro');    // 'A story.'
 * ```
 */
export function fieldText(item: LayoutItem, field: string): string {
  const value = item[field];
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value && typeof value === 'object' && typeof (value as { text?: unknown }).text === 'string') return (value as { text: string }).text;
  return '';
}
