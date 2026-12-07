// Ambient names the documentation's code blocks may use without setting them up first (scripts/check-doc-blocks.mjs
// type-checks every block with this file). Each stands for something your own application has.
import type { ExponentialClient } from '@exponentialcms/client';
import type { BlockRegistry, Layout, LayoutBlock, LiveLayout } from '@exponentialcms/layouts';
import type { DraftWriter, EditSession, EditTarget, KernelPieces, LiveEditElement } from '@exponentialcms/layouts/edit';
import type { BlockComponent } from '@exponentialcms/layouts/react';

declare global {
  /** A client of your site, as `createClient({ url, siteaccess })` makes it. */
  const client: ExponentialClient;
  /** A client of the editor window: it runs with the signed-in editor's rights. */
  const editorClient: ExponentialClient;
  /** The address of your site, `https://www.example.com`. */
  const url: string;
  /** A layout `fetchLayout()` answered. */
  const layout: Layout;
  /** Layouts a layout's linked zones reach (the header and footer layout, a brand layout). */
  const home: Layout;
  const headerFooter: Layout;
  const brand: Layout;
  /** A block of a layout. */
  const block: LayoutBlock;
  /** React block components of your application. */
  const Title: BlockComponent;
  const List: BlockComponent;
  const Grid: BlockComponent;
  const TwoColumns: BlockComponent;
  /** The `<exp-live-edit>` overlay element in the page. */
  const overlay: LiveEditElement;
  /** Whether the request shows a preview or the edit view. */
  const isPreview: boolean;
  /** Shows the editor's form of what the user selected in the page. */
  function showForm(target: EditTarget): void;
  /** The cache tags `fetchLayout()` answered. */
  const cacheTags: string[];
  /** Your block registry (`createBlockRegistry()`), with the components of your framework. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const registry: BlockRegistry<any>;
  /** The live store of the page (`createLiveLayout(layout)`). */
  const live: LiveLayout;
  /** The edit session of the editor window (`createEditSession()`). */
  const session: EditSession;
  /** A writer of `@exponentialcms/write` (`createWriter(editorClient)`). */
  const writer: DraftWriter;
  /** The kernel pieces `detectKernelPieces()` found. */
  const pieces: KernelPieces;
  /** The exact origins of the page and of the editor window. */
  const pageOrigin: string;
  const editorOrigin: string;
  /** A live edit channel id (`newChannel()`). */
  const channel: string;
  /** The page's window in the editor's frame. */
  const frame: Window;
  /** The editor's Publish button. */
  const publishButton: HTMLButtonElement;
  /** A preview token of the request, if any. */
  const previewToken: string | undefined;
  /** The HTML your server rendered. */
  const html: string;
  /** The signed-in editor's bearer token. */
  const userToken: string;
  /** Renders a layout with your framework. */
  function render(layout: Layout): void;
}

export {};
