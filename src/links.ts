/**
 * Zone linking as the kernel defines it: a zone is linked only with both halves, `linkedLayoutId` and `linkedZone`
 * (`expLayoutsZone::isLinked()`), and the blocks of a linked zone belong to the shared layout, which is edited on its
 * own, never through a layout that links it.
 */

import type { Layout, LayoutItem, LayoutZone } from './model.js';

/**
 * Whether a zone is linked to a zone of a shared layout: both `linkedLayoutId` and `linkedZone` are set.
 *
 * @example
 * ```ts
 * import { isLinkedZone } from '@exponentialcms/layouts';
 *
 * isLinkedZone({ linkedLayoutId: 2, linkedZone: 'header' }); // true
 * isLinkedZone({ linkedLayoutId: 2, linkedZone: null });     // false: one half alone is no link
 * ```
 */
export function isLinkedZone(zone: Pick<LayoutZone, 'linkedLayoutId' | 'linkedZone'>): boolean {
  return typeof zone.linkedLayoutId === 'number' && zone.linkedLayoutId > 0 && typeof zone.linkedZone === 'string' && zone.linkedZone !== '';
}

/**
 * Who owns the blocks a zone shows.
 *
 * @example
 * ```ts
 * import { zoneOwner, type ZoneOwner } from '@exponentialcms/layouts';
 *
 * const owners: ZoneOwner[] = layout.zones.map((zone) => zoneOwner(layout, zone));
 * const sharedZones = owners.filter((o) => o.shared).map((o) => `${o.layoutId}/${o.zone}`);
 * ```
 */
export interface ZoneOwner {
  /** The layout whose blocks they are: the shared layout of a linked zone, else the layout itself. */
  layoutId: number;
  /** The zone of that layout. */
  zone: string;
  /** The blocks come from a shared layout and are edited there, not here. */
  shared: boolean;
}

/**
 * The layout and zone that own the blocks of a zone: for a linked zone the shared layout's zone (read-only here),
 * else the zone itself.
 *
 * @example
 * ```ts
 * import { zoneOwner } from '@exponentialcms/layouts';
 *
 * zoneOwner(layout, layout.zones[0]!); // { layoutId: 2, zone: 'header', shared: true }
 * ```
 */
export function zoneOwner<TItem extends LayoutItem>(layout: Pick<Layout<TItem>, 'id'>, zone: LayoutZone<TItem>): ZoneOwner {
  if (isLinkedZone(zone)) return { layoutId: zone.linkedLayoutId as number, zone: zone.linkedZone as string, shared: true };
  return { layoutId: layout.id, zone: zone.identifier, shared: false };
}

/**
 * The ids of the shared layouts a layout links in (each once), for cache tags and for "edit the header" links.
 *
 * @example
 * ```ts
 * import { linkedLayoutIds } from '@exponentialcms/layouts';
 *
 * linkedLayoutIds(layout); // [2]
 * ```
 */
export function linkedLayoutIds<TItem extends LayoutItem>(layout: Layout<TItem>): number[] {
  const ids: number[] = [];
  for (const zone of layout.zones) {
    if (isLinkedZone(zone) && !ids.includes(zone.linkedLayoutId as number)) ids.push(zone.linkedLayoutId as number);
  }
  return ids;
}
