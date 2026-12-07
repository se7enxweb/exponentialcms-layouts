/**
 * Vue components of Exponential Layouts: `ExpLayout` renders the zones and blocks of a layout with the components of
 * a block registry; `useLiveLayout()` follows live edit patches.
 *
 *   import { ExpLayout } from '@exponentialcms/layouts/vue';
 *   h(ExpLayout, { layout, registry, edit: false })
 */

import { defineComponent, getCurrentScope, h, onScopeDispose, shallowRef, type Component, type PropType, type ShallowRef, type VNode } from 'vue';
import type { LiveLayout } from './live.js';
import type { Layout, LayoutBlock, LayoutItem } from './model.js';
import type { BlockRegistry } from './registry.js';
import { renderTree, type RenderBlockNode, type RenderZoneNode } from './render.js';

/**
 * The props a block component gets: each one it declares (undeclared ones are not passed, so they never become HTML attributes).
 *
 * @example
 * ```ts
 * import { defineComponent, h, type PropType } from 'vue';
 * import type { LayoutBlock } from '@exponentialcms/layouts';
 * import type { VueBlockProps } from '@exponentialcms/layouts/vue';
 *
 * const Title = defineComponent({
 *   props: { block: { type: Object as PropType<VueBlockProps['block']>, required: true }, edit: Boolean },
 *   setup: (props) => () => h('h1', (props.block as LayoutBlock).parameters['title'] ?? ''),
 * });
 * ```
 */
export interface VueBlockProps<TItem extends LayoutItem = LayoutItem> {
  block: LayoutBlock<TItem>;
  edit: boolean;
  shared: boolean;
  /** The children of a container: all of them, or those of one placeholder. */
  renderChildren: (placeholder?: string) => VNode[];
}

/**
 * A registry of Vue block components.
 *
 * @example
 * ```ts
 * import { defineComponent, h, type Component } from 'vue';
 * import { createBlockRegistry } from '@exponentialcms/layouts';
 * import { UnknownBlock, type VueBlockRegistry } from '@exponentialcms/layouts/vue';
 *
 * const Hr = defineComponent({ setup: () => () => h('hr') });
 * const blocks: VueBlockRegistry = createBlockRegistry<Component>({ blocks: { separator: Hr }, fallback: UnknownBlock });
 * ```
 */
export type VueBlockRegistry = BlockRegistry<Component>;

/**
 * The fallback component: nothing on a public page; in edit mode a note that the definition has no component.
 *
 * @example
 * ```ts
 * import { createBlockRegistry } from '@exponentialcms/layouts';
 * import { UnknownBlock } from '@exponentialcms/layouts/vue';
 *
 * const registry = createBlockRegistry({ blocks: {}, fallback: UnknownBlock });
 * ```
 */
export const UnknownBlock = defineComponent({
  name: 'ExpUnknownBlock',
  props: {
    block: { type: Object as PropType<LayoutBlock>, required: true },
    edit: { type: Boolean, default: false },
    shared: { type: Boolean, default: false },
    renderChildren: { type: Function as PropType<(placeholder?: string) => VNode[]>, required: false },
  },
  setup(props) {
    return () => (props.edit ? h('p', { class: 'exp-block-unknown' }, `No component for the block "${props.block.definition}".`) : null);
  },
});

/** Only the props a component declares (so the others do not fall through as HTML attributes); all for a function. */
function declaredProps(component: Component, all: Record<string, unknown>): Record<string, unknown> {
  if (typeof component === 'function') return all;
  const declared = (component as { props?: unknown }).props;
  if (!declared) return {};
  const names = Array.isArray(declared) ? (declared as string[]) : Object.keys(declared as object);
  return Object.fromEntries(Object.entries(all).filter(([name]) => names.includes(name)));
}

function blockVNode(node: RenderBlockNode<Component>, edit: boolean): VNode {
  const renderChildren = (placeholder?: string): VNode[] =>
    (placeholder === undefined ? node.children : (node.placeholders[placeholder] ?? [])).map((child) => blockVNode(child, edit));
  return h('div', { key: node.key, class: ['exp-block', `exp-block-${node.block.definition}`], ...node.attributes }, [
    h(node.component, declaredProps(node.component, { block: node.block, edit, shared: !node.editable, renderChildren })),
  ]);
}

function zoneVNode(node: RenderZoneNode<Component>, edit: boolean): VNode {
  return h('div', { key: node.key, class: ['exp-zone', `exp-zone-${node.zone.identifier}`], ...node.attributes }, node.blocks.map((b) => blockVNode(b, edit)));
}

const layoutProps = {
  layout: { type: Object as PropType<Layout>, required: true as const },
  registry: { type: Object as PropType<VueBlockRegistry>, required: true as const },
  edit: { type: Boolean, default: false },
};

/**
 * Renders a layout: a `div.exp-layout` with a `div.exp-zone` per zone and a `div.exp-block` around each block
 * component (in edit mode with the overlay's attributes). Text is escaped by Vue; nothing is set as HTML.
 *
 * @example
 * ```ts
 * import { defineComponent, h, type Component } from 'vue';
 * import { createBlockRegistry } from '@exponentialcms/layouts';
 * import { ExpLayout, UnknownBlock } from '@exponentialcms/layouts/vue';
 *
 * const Heading = defineComponent({ props: ['block'], setup: (p) => () => h('h1', p.block.parameters.title) });
 * const blocks = createBlockRegistry<Component>({ blocks: { title: Heading }, fallback: UnknownBlock });
 * h(ExpLayout, { layout, registry: blocks, zones: ['main'] });
 * ```
 */
export const ExpLayout = defineComponent({
  name: 'ExpLayout',
  props: { ...layoutProps, zones: { type: Array as PropType<string[]>, required: false } },
  setup(props) {
    return () => {
      const tree = renderTree(props.layout, props.registry, { edit: props.edit });
      const zones = props.zones ? props.zones.map((id) => tree.zone(id)).filter((z): z is RenderZoneNode<Component> => z !== undefined) : tree.zones;
      return h('div', { class: 'exp-layout', ...tree.attributes }, zones.map((z) => zoneVNode(z, props.edit)));
    };
  },
});

/**
 * Renders one zone of a layout (for a page template that places zones itself).
 *
 * @example
 * ```ts
 * import { h } from 'vue';
 * import { ExpZone } from '@exponentialcms/layouts/vue';
 *
 * h('header', [h(ExpZone, { layout, registry, identifier: 'header' })]);
 * ```
 */
export const ExpZone = defineComponent({
  name: 'ExpZone',
  props: { ...layoutProps, identifier: { type: String, required: true } },
  setup(props) {
    return () => {
      const node = renderTree(props.layout, props.registry, { edit: props.edit }).zone(props.identifier);
      return node ? zoneVNode(node, props.edit) : null;
    };
  },
});

/**
 * The layout of a live store as a shallow ref, updated on every patch; the subscription ends with the component (or
 * the effect scope it was called in).
 *
 * @example
 * ```ts
 * import { defineComponent, h } from 'vue';
 * import { ExpLayout, useLiveLayout } from '@exponentialcms/layouts/vue';
 *
 * const Page = defineComponent({
 *   setup() {
 *     const current = useLiveLayout(live);
 *     return () => h(ExpLayout, { layout: current.value, registry, edit: true });
 *   },
 * });
 * ```
 */
export function useLiveLayout<TItem extends LayoutItem>(live: LiveLayout<TItem>): Readonly<ShallowRef<Layout<TItem>>> {
  const layout = shallowRef(live.get());
  const stop = live.subscribe((next) => {
    layout.value = next;
  });
  if (getCurrentScope()) onScopeDispose(stop);
  return layout;
}
