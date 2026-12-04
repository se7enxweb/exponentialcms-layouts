<!-- A block component: the title block. Text is escaped by Svelte; never use {@html} for a parameter. -->
<script lang="ts">
  import type { LayoutBlock } from '@exponentialcms/layouts';
  export let block: LayoutBlock;
</script>

<h1>{block.parameters['title'] ?? ''}</h1>
