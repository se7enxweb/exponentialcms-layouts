/**
 * The kernel API pieces live edit needs and the kernel does not offer yet (see docs/design.md, "Missing kernel
 * pieces"). Each feature that needs one is guarded: it throws {@link KernelPieceMissingError} naming the piece
 * until the piece is available.
 */

import type { ExponentialClient } from '@exponentialcms/client';

/**
 * The missing pieces, with the GraphQL signature proposed for each.
 *
 * @example
 * ```ts
 * import { KERNEL_PIECES } from '@exponentialcms/layouts/edit';
 *
 * console.log(KERNEL_PIECES.discardDraft); // the proposed GraphQL signature
 * ```
 */
export const KERNEL_PIECES = {
  updateDraft: 'updateDraft(id: Int!, version: Int!, fields: [FieldInput!]!, language: String): ContentPayload',
  discardDraft: 'discardDraft(id: Int!, version: Int!): ContentPayload',
  createLayoutDraft: 'createLayoutDraft(id: Int, identifier: String): LayoutDraftPayload',
  layoutDraft: 'layoutDraft(id: Int, identifier: String): LayoutDraft',
  updateLayoutBlock: 'updateLayoutBlock(layoutId: Int!, blockId: Int!, parameters: [LayoutBlockParameterInput!], viewType: String, itemViewType: String, name: String): LayoutBlockPayload',
  layoutPreview: 'createLayoutPreviewToken(layoutId: Int!, contents: [PreviewVersionInput!], ttl: Int): PreviewToken; layoutPreview(token: String!, language: String): Layout',
  publishLayout: 'publishLayout(id: Int!): LayoutDraftPayload; discardLayoutDraft(id: Int!): LayoutDraftPayload',
  layoutCacheTags: 'the tag lay<id> on layout answers and the event layout_publish to webhooks and subscriptions',
  blockResults: 'LayoutBlock.results(limit: Int, offset: Int): [Content!]!',
  setLayoutBlockItems: 'setLayoutBlockItems(layoutId: Int!, blockId: Int!, nodeIds: [Int!]!): LayoutBlockPayload',
  layoutBlockDefinitions: 'layoutBlockDefinitions: [LayoutBlockDefinition!]!',
  blockUuid: 'LayoutBlock.uuid: String! (kept by createDraft and publish)',
  publishCheck: 'Content.currentVersion: Int!; publishDraft(id: Int!, version: Int!, expectedVersion: Int) answering CONFLICT',
  zoneSource: 'LayoutZone.sourceLayoutId: Int and LayoutZone.sourceZone: String (the end of the link chain)',
} as const;

/**
 * The name of a missing kernel piece.
 *
 * @example
 * ```ts
 * import type { KernelPieceName } from '@exponentialcms/layouts/edit';
 *
 * const wanted: KernelPieceName[] = ['createLayoutDraft', 'updateLayoutBlock'];
 * const ready = wanted.every((piece) => pieces.has(piece));
 * ```
 */
export type KernelPieceName = keyof typeof KERNEL_PIECES;

/**
 * The pieces a site offers (from {@link detectKernelPieces}, or set by hand once the kernel ships one).
 *
 * @example
 * ```ts
 * import { detectKernelPieces, type KernelPieces } from '@exponentialcms/layouts/edit';
 *
 * const offered: KernelPieces = await detectKernelPieces(client);
 * ```
 */
export type KernelPieces = ReadonlySet<KernelPieceName>;

/**
 * A feature needs a kernel piece the site does not offer yet. `piece` is its name, `signature` the proposed API.
 *
 * @example
 * ```ts
 * import { KernelPieceMissingError } from '@exponentialcms/layouts/edit';
 *
 * try { await session.setBlockParameter(29, 10, 'title', 'Hello'); }
 * catch (error) { if (error instanceof KernelPieceMissingError) console.log(error.piece); }
 * ```
 */
export class KernelPieceMissingError extends Error {
  readonly piece: KernelPieceName;
  readonly signature: string;

  constructor(piece: KernelPieceName, feature: string) {
    super(`${feature} is not available until the kernel offers ${piece}: ${KERNEL_PIECES[piece]}`);
    this.name = 'KernelPieceMissingError';
    this.piece = piece;
    this.signature = KERNEL_PIECES[piece];
  }
}

/**
 * Throws {@link KernelPieceMissingError} unless every named piece is in `available`.
 *
 * @example
 * ```ts
 * import { requireKernelPiece } from '@exponentialcms/layouts/edit';
 *
 * requireKernelPiece(pieces, ['createLayoutDraft', 'updateLayoutBlock'], 'Editing a block parameter');
 * ```
 */
export function requireKernelPiece(available: KernelPieces | undefined, pieces: KernelPieceName | readonly KernelPieceName[], feature: string): void {
  for (const piece of typeof pieces === 'string' ? [pieces] : pieces) {
    if (!available?.has(piece)) throw new KernelPieceMissingError(piece, feature);
  }
}

interface TypeFields {
  fields: { name: string }[] | null;
}

/**
 * Reads the site's schema (introspection, so a user or key that may read it) and returns the kernel pieces it
 * offers. `layoutCacheTags` cannot be seen in a schema and is never detected; add it by hand once the kernel names
 * layout tags. A site that refuses introspection answers an empty set.
 *
 * @example
 * ```ts
 * import { createEditSession, detectKernelPieces } from '@exponentialcms/layouts/edit';
 *
 * const offered = await detectKernelPieces(client);   // the pieces the site's schema has
 * const editSession = createEditSession({ writer, pieces: offered });
 * ```
 */
export async function detectKernelPieces(client: Pick<ExponentialClient, 'execute'>): Promise<Set<KernelPieceName>> {
  let data: Record<string, TypeFields | null>;
  try {
    const result = await client.execute<Record<string, TypeFields | null>>(
      'query ExponentialKernelPieces { query: __type(name: "Query") { fields { name } } mutation: __type(name: "Mutation") { fields { name } } block: __type(name: "LayoutBlock") { fields { name } } zone: __type(name: "LayoutZone") { fields { name } } content: __type(name: "Content") { fields { name } } }',
      {},
      { allowPartial: true },
    );
    data = result.data ?? {};
  } catch {
    return new Set();
  }
  const names = (key: string): Set<string> => new Set((data[key]?.fields ?? []).map((f) => f.name));
  const query = names('query');
  const mutation = names('mutation');
  const block = names('block');
  const zone = names('zone');
  const content = names('content');
  const found = new Set<KernelPieceName>();
  const check: [KernelPieceName, boolean][] = [
    ['updateDraft', mutation.has('updateDraft')],
    ['discardDraft', mutation.has('discardDraft')],
    ['createLayoutDraft', mutation.has('createLayoutDraft')],
    ['layoutDraft', query.has('layoutDraft')],
    ['updateLayoutBlock', mutation.has('updateLayoutBlock')],
    ['layoutPreview', mutation.has('createLayoutPreviewToken') && query.has('layoutPreview')],
    ['publishLayout', mutation.has('publishLayout') && mutation.has('discardLayoutDraft')],
    ['blockResults', block.has('results')],
    ['setLayoutBlockItems', mutation.has('setLayoutBlockItems')],
    ['layoutBlockDefinitions', query.has('layoutBlockDefinitions')],
    ['blockUuid', block.has('uuid')],
    ['publishCheck', content.has('currentVersion')],
    ['zoneSource', zone.has('sourceLayoutId') && zone.has('sourceZone')],
  ];
  for (const [piece, present] of check) if (present) found.add(piece);
  return found;
}
