<!--
  A layout of Exponential Layouts in Svelte (4 or 5), from the render tree of @exponentialcms/layouts/svelte.
  Copy it and Block.svelte into your app; the package itself ships no .svelte file, so it needs no Svelte compiler.

  <Layout layout={$live} {registry} edit={editMode} />
-->
<script lang="ts">
  import type { Component } from 'svelte';
  import type { BlockRegistry, Layout } from '@exponentialcms/layouts';
  import { svelteLayoutTree } from '@exponentialcms/layouts/svelte';
  import Block from './Block.svelte';

  export let layout: Layout;
  export let registry: BlockRegistry<Component>;
  export let edit = false;
  /** Only these zones, in this order (default: all). */
  export let zones: string[] | undefined = undefined;

  $: tree = svelteLayoutTree(layout, registry, { edit });
  $: shown = zones ? zones.map((id) => tree.zone(id)).filter((z) => z !== undefined) : tree.zones;
</script>

<div class="exp-layout" {...tree.attributes}>
  {#each shown as zone (zone.key)}
    <div class="exp-zone exp-zone-{zone.zone.identifier}" {...zone.attributes}>
      {#each zone.blocks as node (node.key)}
        <Block {node} {edit} />
      {/each}
    </div>
  {/each}
</div>
