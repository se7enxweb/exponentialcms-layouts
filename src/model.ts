/**
 * The typed model of a layout of Exponential Layouts (the page builder): a layout, its zones and their blocks, as the
 * GraphQL API answers them, with the parameters as an object and the children grouped by placeholder.
 */

/**
 * The content of a block's collection as your item selection reads it; `id` (the object id) is always there.
 *
 * @example
 * ```ts
 * import type { LayoutItem } from '@exponentialcms/layouts';
 *
 * interface Article extends LayoutItem { title: string; url: string }
 * const titles = layout.zones.flatMap((z) => z.blocks.flatMap((b) => b.items.map((i) => (i as Article).title)));
 * ```
 */
export interface LayoutItem {
  id: number;
  [field: string]: unknown;
}

/**
 * A block of a zone: what it shows, its parameters, the content of its collection and the blocks in it.
 *
 * @example
 * ```ts
 * import type { LayoutBlock } from '@exponentialcms/layouts';
 *
 * function heading(block: LayoutBlock): string {
 *   return block.parameters['title'] ?? block.name ?? block.definition;
 * }
 * ```
 */
export interface LayoutBlock<TItem extends LayoutItem = LayoutItem> {
  id: number;
  /** The block definition (explayouts.ini `[BlockDefinition_*]`): `list`, `title`, `html`, `two_columns` ... */
  definition: string;
  viewType: string | null;
  itemViewType: string | null;
  name: string | null;
  position: number;
  /** The placeholder of its parent container it sits in (`left`, `right`, `main`); `null` at the top of a zone. */
  placeholder: string | null;
  /** The parameters as stored (strings), by name. */
  parameters: Readonly<Record<string, string | null>>;
  /** `manual`, `dynamic` or `null` (no collection). */
  collectionType: 'manual' | 'dynamic' | null;
  /** The content of a manual collection the user may read (a dynamic collection has none in the API today). */
  items: TItem[];
  /** The blocks inside it (a container), in their order. */
  children: LayoutBlock<TItem>[];
}

/**
 * A zone; with `linkedLayoutId` and `linkedZone` its blocks are the blocks of that zone of a shared layout.
 *
 * @example
 * ```ts
 * import { isLinkedZone, type LayoutZone } from '@exponentialcms/layouts';
 *
 * const own: LayoutZone[] = layout.zones.filter((zone) => !isLinkedZone(zone));
 * ```
 */
export interface LayoutZone<TItem extends LayoutItem = LayoutItem> {
  identifier: string;
  linkedLayoutId: number | null;
  linkedZone: string | null;
  blocks: LayoutBlock<TItem>[];
}

/**
 * A published layout.
 *
 * @example
 * ```ts
 * import { fetchLayout, type Layout } from '@exponentialcms/layouts';
 *
 * const { layout: found } = await fetchLayout(client, { identifier: 'home' });
 * const zones: string[] = (found as Layout | null)?.zones.map((z) => z.identifier) ?? [];
 * ```
 */
export interface Layout<TItem extends LayoutItem = LayoutItem> {
  id: number;
  identifier: string;
  name: string | null;
  /** The layout type (explayouts.ini `[LayoutType_*]`). */
  type: string | null;
  /** Its zones are linked into other layouts (a header, a footer). */
  shared: boolean;
  modified: string | null;
  zones: LayoutZone<TItem>[];
}

/**
 * A block as the API answers it (before {@link toLayout}).
 *
 * @example
 * ```ts
 * import type { RawLayoutBlock } from '@exponentialcms/layouts';
 *
 * const raw: RawLayoutBlock = { id: 10, definition: 'title', parameters: [{ name: 'title', value: 'Welcome' }] };
 * ```
 */
export interface RawLayoutBlock {
  id: number;
  definition: string;
  viewType?: string | null;
  itemViewType?: string | null;
  name?: string | null;
  position?: number | null;
  placeholder?: string | null;
  parameters?: { name: string; value: string | null }[] | null;
  collectionType?: string | null;
  items?: (Record<string, unknown> | null)[] | null;
  children?: RawLayoutBlock[] | null;
}

/**
 * A zone as the API answers it.
 *
 * @example
 * ```ts
 * import type { RawLayoutZone } from '@exponentialcms/layouts';
 *
 * const raw: RawLayoutZone = { identifier: 'header', linkedLayoutId: 2, linkedZone: 'header', blocks: [] };
 * ```
 */
export interface RawLayoutZone {
  identifier: string;
  linkedLayoutId?: number | null;
  linkedZone?: string | null;
  blocks?: RawLayoutBlock[] | null;
}

/**
 * A layout as the API answers it.
 *
 * @example
 * ```ts
 * import { toLayout, type RawLayout } from '@exponentialcms/layouts';
 *
 * const raw: RawLayout = { id: 29, identifier: 'home', zones: [{ identifier: 'main', blocks: [{ id: 10, definition: 'title' }] }] };
 * const model = toLayout(raw);
 * ```
 */
export interface RawLayout {
  id: number;
  identifier: string;
  name?: string | null;
  type?: string | null;
  shared?: boolean | null;
  modified?: string | null;
  zones?: RawLayoutZone[] | null;
}

function emptyToNull(value: string | null | undefined): string | null {
  return value === undefined || value === null || value === '' ? null : value;
}

function toItem(raw: Record<string, unknown> | null): LayoutItem | null {
  if (!raw || typeof raw['id'] !== 'number') return null;
  return raw as LayoutItem;
}

function toBlock(raw: RawLayoutBlock, index: number): LayoutBlock {
  const parameters: Record<string, string | null> = Object.create(null) as Record<string, string | null>;
  for (const p of raw.parameters ?? []) {
    if (typeof p.name === 'string') parameters[p.name] = p.value ?? null;
  }
  const type = raw.collectionType;
  return {
    id: raw.id,
    definition: raw.definition,
    viewType: emptyToNull(raw.viewType),
    itemViewType: emptyToNull(raw.itemViewType),
    name: emptyToNull(raw.name),
    position: typeof raw.position === 'number' ? raw.position : index,
    placeholder: emptyToNull(raw.placeholder),
    parameters: Object.freeze(parameters),
    collectionType: type === 'manual' || type === 'dynamic' ? type : null,
    items: (raw.items ?? []).map(toItem).filter((i): i is LayoutItem => i !== null),
    children: sortBlocks((raw.children ?? []).map(toBlock)),
  };
}

function sortBlocks(blocks: LayoutBlock[]): LayoutBlock[] {
  return blocks.map((b, i) => ({ b, i })).sort((x, y) => x.b.position - y.b.position || x.i - y.i).map((x) => x.b);
}

/**
 * Turns the `layout` of an API answer into the typed model: parameters as an object (`block.parameters.title`),
 * blocks and children in their order, empty strings as `null`, items without an `id` left out (select `id`).
 *
 * @example
 * ```ts
 * import { layoutQuery, toLayout, type RawLayout } from '@exponentialcms/layouts';
 *
 * const { query, variables } = layoutQuery({ identifier: 'home' });
 * const data = await client.request<{ layout: RawLayout | null }>(query, variables);
 * const model = data.layout ? toLayout(data.layout) : null;
 * model?.zones[0]?.blocks[0]?.parameters['title'];
 * ```
 */
export function toLayout<TItem extends LayoutItem = LayoutItem>(raw: RawLayout): Layout<TItem> {
  return {
    id: raw.id,
    identifier: raw.identifier,
    name: emptyToNull(raw.name),
    type: emptyToNull(raw.type),
    shared: raw.shared === true,
    modified: emptyToNull(raw.modified),
    zones: (raw.zones ?? []).map((zone) => {
      const linked = typeof zone.linkedLayoutId === 'number' && typeof zone.linkedZone === 'string' && zone.linkedZone !== '';
      return {
        identifier: zone.identifier,
        linkedLayoutId: linked ? (zone.linkedLayoutId ?? null) : null,
        linkedZone: linked ? (zone.linkedZone ?? null) : null,
        blocks: sortBlocks((zone.blocks ?? []).map(toBlock)),
      };
    }),
  } as Layout<TItem>;
}

/**
 * The zone of a layout by its identifier, or `undefined`.
 *
 * @example
 * ```ts
 * import { zoneOf } from '@exponentialcms/layouts';
 *
 * const main = zoneOf(layout, 'main');
 * ```
 */
export function zoneOf<TItem extends LayoutItem>(layout: Layout<TItem>, identifier: string): LayoutZone<TItem> | undefined {
  return layout.zones.find((z) => z.identifier === identifier);
}

/**
 * The children of a container block grouped by placeholder (`left`, `right` ...), each in its order; a child without
 * a placeholder goes to `''`.
 *
 * @example
 * ```ts
 * import { childrenByPlaceholder } from '@exponentialcms/layouts';
 *
 * const { left = [], right = [] } = childrenByPlaceholder(block);
 * ```
 */
export function childrenByPlaceholder<TItem extends LayoutItem>(block: LayoutBlock<TItem>): Record<string, LayoutBlock<TItem>[]> {
  const out: Record<string, LayoutBlock<TItem>[]> = Object.create(null) as Record<string, LayoutBlock<TItem>[]>;
  for (const child of block.children) {
    const key = child.placeholder ?? '';
    (out[key] ??= []).push(child);
  }
  return out;
}

/**
 * Every block of a layout, depth first (zones in order, containers before their children), with the zone it is in.
 *
 * @example
 * ```ts
 * import { walkBlocks } from '@exponentialcms/layouts';
 *
 * for (const { block, zone } of walkBlocks(layout)) console.log(zone.identifier, block.definition);
 * ```
 */
export function* walkBlocks<TItem extends LayoutItem>(layout: Layout<TItem>): Generator<{ block: LayoutBlock<TItem>; zone: LayoutZone<TItem>; depth: number }> {
  function* walk(blocks: LayoutBlock<TItem>[], zone: LayoutZone<TItem>, depth: number): Generator<{ block: LayoutBlock<TItem>; zone: LayoutZone<TItem>; depth: number }> {
    for (const block of blocks) {
      yield { block, zone, depth };
      yield* walk(block.children, zone, depth + 1);
    }
  }
  for (const zone of layout.zones) yield* walk(zone.blocks, zone, 0);
}
