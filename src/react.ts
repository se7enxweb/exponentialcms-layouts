/**
 * React components of Exponential Layouts: `<Layout>` renders the zones and blocks of a layout with the components of
 * a block registry; `useLiveLayout()` re-renders on live edit patches.
 *
 *   import { Layout } from '@exponentialcms/layouts/react';
 *   <Layout layout={layout} registry={registry} edit={false} />
 */

import { createElement, Fragment, useSyncExternalStore, type ComponentType, type ReactElement, type ReactNode } from 'react';
import type { LiveLayout } from './live.js';
import type { Layout as LayoutModel, LayoutBlock, LayoutItem } from './model.js';
import type { BlockRegistry } from './registry.js';
import { renderTree, type RenderBlockNode, type RenderZoneNode } from './render.js';

/** What a block component gets. */
export interface BlockProps<TItem extends LayoutItem = LayoutItem> {
  block: LayoutBlock<TItem>;
  /** Edit mode: spread `fieldAttributes(item, field, { edit })` on the elements of editable fields. */
  edit: boolean;
  /** The block belongs to a shared layout (a linked zone) and is not edited here. */
  shared: boolean;
  /** Renders the children of a container: all of them, or those of one placeholder (`left`, `right`). */
  renderChildren: (placeholder?: string) => ReactNode;
}

/** A block component. */
export type BlockComponent<TItem extends LayoutItem = LayoutItem> = ComponentType<BlockProps<TItem>>;

/** A registry of React block components. */
export type ReactBlockRegistry<TItem extends LayoutItem = LayoutItem> = BlockRegistry<BlockComponent<TItem>>;

/**
 * The fallback component: nothing on a public page; in edit mode a note that the definition has no component.
 *
 * @example
 * ```ts
 * import { createBlockRegistry } from '@exponentialcms/layouts';
 * import { UnknownBlock } from '@exponentialcms/layouts/react';
 *
 * const registry = createBlockRegistry({ blocks: {}, fallback: UnknownBlock });
 * ```
 */
export function UnknownBlock(props: BlockProps): ReactElement | null {
  if (!props.edit) return null;
  return createElement('p', { className: 'exp-block-unknown' }, `No component for the block "${props.block.definition}".`);
}

function blockElement<TItem extends LayoutItem>(node: RenderBlockNode<BlockComponent<TItem>, TItem>, edit: boolean): ReactElement {
  const renderChildren = (placeholder?: string): ReactNode => {
    const list = placeholder === undefined ? node.children : (node.placeholders[placeholder] ?? []);
    return createElement(Fragment, null, ...list.map((child) => blockElement(child, edit)));
  };
  return createElement(
    'div',
    { key: node.key, className: `exp-block exp-block-${node.block.definition}`, ...node.attributes },
    createElement(node.component, { block: node.block, edit, shared: !node.editable, renderChildren }),
  );
}

function zoneElement<TItem extends LayoutItem>(node: RenderZoneNode<BlockComponent<TItem>, TItem>, edit: boolean): ReactElement {
  return createElement('div', { key: node.key, className: `exp-zone exp-zone-${node.zone.identifier}`, ...node.attributes }, ...node.blocks.map((b) => blockElement(b, edit)));
}

/** Props of {@link Layout}. */
export interface LayoutProps<TItem extends LayoutItem = LayoutItem> {
  layout: LayoutModel<TItem>;
  registry: ReactBlockRegistry<TItem>;
  /** Edit mode: the `data-exp-*` attributes of the live edit overlay. */
  edit?: boolean;
  /** Only these zones, in this order (default: every zone in the layout's order). */
  zones?: string[];
}

/**
 * Renders a layout: a `div.exp-layout` with a `div.exp-zone` per zone and a `div.exp-block` around each block
 * component (in edit mode with the overlay's attributes). Text is escaped by React; nothing is set as HTML.
 *
 * @example
 * ```tsx
 * import { createBlockRegistry } from '@exponentialcms/layouts';
 * import { Layout, UnknownBlock, type BlockProps } from '@exponentialcms/layouts/react';
 *
 * function Title({ block }: BlockProps) { return <h1>{block.parameters['title']}</h1>; }
 * const registry = createBlockRegistry({ blocks: { title: Title }, fallback: UnknownBlock });
 * <Layout layout={layout} registry={registry} zones={['main']} />;
 * ```
 */
export function Layout<TItem extends LayoutItem = LayoutItem>(props: LayoutProps<TItem>): ReactElement {
  const edit = props.edit === true;
  const tree = renderTree(props.layout, props.registry, { edit });
  const zones = props.zones ? props.zones.map((id) => tree.zone(id)).filter((z): z is RenderZoneNode<BlockComponent<TItem>, TItem> => z !== undefined) : tree.zones;
  return createElement('div', { className: 'exp-layout', ...tree.attributes }, ...zones.map((z) => zoneElement(z, edit)));
}

/**
 * Renders one zone of a layout (for a page template that places zones itself).
 *
 * @example
 * ```tsx
 * import { Zone } from '@exponentialcms/layouts/react';
 *
 * <header><Zone layout={layout} registry={registry} identifier="header" /></header>
 * ```
 */
export function Zone<TItem extends LayoutItem = LayoutItem>(props: Omit<LayoutProps<TItem>, 'zones'> & { identifier: string }): ReactElement | null {
  const edit = props.edit === true;
  const node = renderTree(props.layout, props.registry, { edit }).zone(props.identifier);
  return node ? zoneElement(node, edit) : null;
}

/**
 * The layout of a live store, re-rendered on every patch (the page side of live edit; works with server rendering,
 * where it gives the store's layout as it is).
 *
 * @example
 * ```tsx
 * import { createLiveLayout } from '@exponentialcms/layouts';
 * import { Layout, useLiveLayout } from '@exponentialcms/layouts/react';
 *
 * function Page({ live }: { live: LiveLayout }) {
 *   const layout = useLiveLayout(live);
 *   return <Layout layout={layout} registry={registry} edit />;
 * }
 * ```
 */
export function useLiveLayout<TItem extends LayoutItem>(live: LiveLayout<TItem>): LayoutModel<TItem> {
  return useSyncExternalStore(
    (onChange) => live.subscribe(() => onChange()),
    () => live.get(),
    () => live.get(),
  );
}
