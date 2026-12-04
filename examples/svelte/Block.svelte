<!--
  One block: its wrapper with the edit attributes, its component from the registry, and its children (a container)
  rendered by this component again. A block component gets `block`, `edit`, `shared` and `placeholders` (the render
  nodes of its children by placeholder); the default slot holds all children in their order.
-->
<script lang="ts">
  import type { ComponentType } from 'svelte';
  import type { RenderBlockNode } from '@exponentialcms/layouts';
  import Self from './Block.svelte';

  export let node: RenderBlockNode<ComponentType>;
  export let edit = false;
</script>

<div class="exp-block exp-block-{node.block.definition}" {...node.attributes}>
  <svelte:component this={node.component} block={node.block} {edit} shared={!node.editable} placeholders={node.placeholders}>
    {#each node.children as child (child.key)}
      <Self node={child} {edit} />
    {/each}
  </svelte:component>
</div>
