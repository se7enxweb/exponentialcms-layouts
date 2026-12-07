/**
 * The edit session: the only part of live edit that writes. It collects field edits per content, writes them as a
 * draft (debounced, one write at a time per content), and publishes the drafts when the Publish button asks.
 */

import type { ExponentialClient } from '@exponentialcms/client';
import type { ContentPatch } from '../live.js';
import { requireKernelPiece, type KernelPieces } from './kernel.js';
import { MAX_STRING, type DraftState, type FieldFormat } from './protocol.js';

/**
 * A field value to write, in the string format of its datatype; `TEXT` writes plain text into rich text.
 *
 * @example
 * ```ts
 * import type { PendingField } from '@exponentialcms/layouts/edit';
 *
 * const pending: PendingField = { value: 'A shorter intro', format: 'TEXT' };
 * session.setField(51, 'intro', pending.value, pending.format);
 * ```
 */
export interface PendingField {
  value: string;
  format: FieldFormat;
}

/**
 * What the session needs of a writer (`createWriter(client)` of `@exponentialcms/write` has it).
 *
 * @example
 * ```ts
 * import { createEditSession, type DraftWriter } from '@exponentialcms/layouts/edit';
 *
 * // a writer of your own (a test double, or a call to your server route)
 * const own: DraftWriter = {
 *   updateContent: async (input) => ({ status: 'DRAFT', contentId: input.id, version: 7 }),
 *   publishDraft: async (input) => ({ status: 'PUBLISHED', contentId: input.id, version: input.version }),
 * };
 * const testSession = createEditSession({ writer: own });
 * ```
 */
export interface DraftWriter {
  updateContent(
    input: { id: number; fields: { identifier: string; value?: string; format?: 'RAW' | 'TEXT' | 'HTML' }[]; language?: string; publish?: boolean },
    options?: { select?: string },
  ): Promise<{ status: string; contentId: number | null; version: number | null }>;
  publishDraft(input: { id: number; version: number }, options?: { select?: string }): Promise<{ status: string; contentId: number | null; version: number | null }>;
}

/**
 * Options of {@link createEditSession}.
 *
 * @example
 * ```ts
 * import { createEditSession, type EditSessionOptions } from '@exponentialcms/layouts/edit';
 *
 * const options: EditSessionOptions = { writer, reader: editorClient, language: 'eng-GB', debounceMs: 500, pieces };
 * const editSession = createEditSession(options);
 * ```
 */
export interface EditSessionOptions {
  writer: DraftWriter;
  /**
   * A client to read the published state of content with (`modified`), for the check of concurrent editors before
   * Publish. Without it, the check is off (and a later publish of someone else's would be overwritten).
   */
  reader?: Pick<ExponentialClient, 'request'>;
  /** The language of the drafts (eng-GB); default: the content's main language. */
  language?: string;
  /** Milliseconds after the last keystroke before a draft is written (default 800). */
  debounceMs?: number;
  /** The most contents one session edits (default 50); more is refused. */
  maxContents?: number;
  /** The kernel pieces the site offers ({@link detectKernelPieces}); default none. */
  pieces?: KernelPieces;
  /** Called after each draft written. */
  onSaved?: (draft: DraftState) => void;
  /** Called when a save fails (the edits stay pending and go with the next save). */
  onError?: (error: unknown, contentId: number) => void;
  /** Timers, for tests. */
  timers?: { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
}

/**
 * Publish stopped part way: `results` are the drafts published (or held) before `cause` failed; the drafts after it
 * stay drafts and the session keeps them for the next Publish.
 *
 * @example
 * ```ts
 * import { PublishError } from '@exponentialcms/layouts/edit';
 *
 * try { await session.publish(); } catch (error) { if (error instanceof PublishError) console.log(error.results); }
 * ```
 */
export class PublishError extends Error {
  readonly results: DraftState[];
  readonly contentId: number;

  constructor(results: DraftState[], contentId: number, cause: unknown) {
    super(`Publishing content ${contentId} failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'PublishError';
    this.results = results;
    this.contentId = contentId;
  }
}

/**
 * Someone published a content after this session started editing it; publishing the session's draft would overwrite
 * that. `contentIds` lists them; nothing was published. Reload the page (and the session) to edit the new version.
 *
 * @example
 * ```ts
 * import { ConcurrentEditError } from '@exponentialcms/layouts/edit';
 *
 * try { await session.publish(); } catch (error) { if (error instanceof ConcurrentEditError) alert(error.message); }
 * ```
 */
export class ConcurrentEditError extends Error {
  readonly contentIds: number[];

  constructor(contentIds: number[]) {
    super(`Content ${contentIds.join(', ')} was published by someone else after this session started editing it; nothing was published`);
    this.name = 'ConcurrentEditError';
    this.contentIds = contentIds;
  }
}

/**
 * An edit session.
 *
 * @example
 * ```ts
 * import { createEditSession, type EditSession } from '@exponentialcms/layouts/edit';
 *
 * const editSession: EditSession = createEditSession({ writer });
 * editSession.setField(51, 'title', 'A better title');
 * await editSession.save();
 * console.log(editSession.drafts());
 * ```
 */
export interface EditSession {
  /**
   * Records a field edit and returns the patch the page shows; the draft is written after `debounceMs`. Edits made
   * while Publish runs are kept and go into the next draft.
   * @throws TypeError for an id, identifier, value or format that is not one; RangeError past `maxContents`.
   */
  setField(contentId: number, field: string, value: string, format?: FieldFormat): ContentPatch;
  /**
   * Drops a field from the session (Escape in the overlay): it is not written. A content left without edits writes
   * no draft, and a draft that already held the field is no longer published (it goes to `staleDrafts`).
   */
  revertField(contentId: number, field: string): void;
  /** Writes the pending edits now (all contents, or one) and resolves with the drafts written. */
  save(contentId?: number): Promise<DraftState[]>;
  /**
   * Saves what is pending, checks for concurrent editors (with `reader`), then publishes the newest draft of each
   * content. @throws ConcurrentEditError (nothing published), PublishError (part published).
   */
  publish(): Promise<DraftState[]>;
  /** Forgets the edits of the session (the drafts already written stay; see `staleDrafts`). */
  discard(): void;
  /** The patches of the session (every edited field with its newest value), for a page that loads again. */
  patches(): ContentPatch[];
  /** The newest draft of each content. */
  drafts(): DraftState[];
  /** Drafts the session wrote and then replaced or dropped (removing them needs the kernel piece discardDraft). */
  staleDrafts(): DraftState[];
  /** Listens to every draft written; returns the unsubscribe function. */
  onSaved(listener: (draft: DraftState) => void): () => void;
  /** Listens to every failed save; returns the unsubscribe function. */
  onFailed(listener: (error: unknown, contentId: number) => void): () => void;
  /** Whether edits wait to be saved. */
  dirty(): boolean;
  /** Whether Publish is running. */
  publishing(): boolean;
  /** Edits a block parameter of the layout draft; not available until the kernel offers createLayoutDraft and updateLayoutBlock. */
  setBlockParameter(layoutId: number, blockId: number, name: string, value: string): Promise<never>;
  /** Publishes the layout draft; not available until the kernel offers publishLayout. */
  publishLayout(layoutId: number): Promise<never>;
  /** Removes the drafts of the session; not available until the kernel offers discardDraft. */
  discardDrafts(): Promise<never>;
}

const FIELD = /^[A-Za-z][A-Za-z0-9_-]{0,99}$/;

function checkId(id: number, what: string): void {
  if (!Number.isInteger(id) || id <= 0) throw new TypeError(`${what} must be a positive integer`);
}

interface Saved extends DraftState {
  /** The edit revision of the content the draft holds. */
  revision: number;
}

/**
 * Creates an edit session over a writer. Every save writes **all** pending values of a content with
 * `updateContent(publish: false)`: on today's API each call is a new version made from the published one, so the
 * newest draft must hold every edit. `publish()` publishes only the newest draft of each content.
 *
 * The writer runs with the editor's rights: in a browser, give it a client that talks to your own server route (the
 * user's session) or a bearer token of the signed-in user, never an API key.
 *
 * @example
 * ```ts
 * import { createClient, bearerToken } from '@exponentialcms/client';
 * import { createWriter } from '@exponentialcms/write';
 * import { createEditSession } from '@exponentialcms/layouts/edit';
 *
 * const client = createClient({ url: 'https://www.example.com', auth: bearerToken(userToken) });
 * const session = createEditSession({ writer: createWriter(client), reader: client, language: 'eng-GB' });
 * session.setField(51, 'title', 'A better title');
 * await session.publish();
 * ```
 */
export function createEditSession(options: EditSessionOptions): EditSession {
  const debounceMs = options.debounceMs ?? 800;
  const maxContents = options.maxContents ?? 50;
  const timers = options.timers ?? { set: (fn: () => void, ms: number) => setTimeout(fn, ms), clear: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  /** Every value of the session per content (what the newest draft must hold). */
  const values = new Map<number, Map<string, PendingField>>();
  /** The edit revision of each content: +1 for every change. */
  const revisions = new Map<number, number>();
  /** Contents with edits not yet in a draft. */
  const pending = new Set<number>();
  const newest = new Map<number, Saved>();
  const stale: DraftState[] = [];
  /** One chain of writes (saves and publishes) per content. */
  const chains = new Map<number, Promise<unknown>>();
  /** The published `modified` of each content when the session first edited it (the concurrent editor check). */
  const baselines = new Map<number, Promise<string | null>>();
  const savedListeners = new Set<(draft: DraftState) => void>();
  const failedListeners = new Set<(error: unknown, contentId: number) => void>();
  let timer: unknown;
  let generation = 0;
  let publishing = false;

  const listen = <T>(set: Set<T>, l: T): (() => void) => {
    set.add(l);
    return () => {
      set.delete(l);
    };
  };
  const plain = (d: Saved): DraftState => ({ contentId: d.contentId, version: d.version, status: d.status });
  const bump = (contentId: number): void => {
    revisions.set(contentId, (revisions.get(contentId) ?? 0) + 1);
  };
  const retire = (contentId: number): void => {
    const draft = newest.get(contentId);
    if (draft) stale.push(plain(draft));
    newest.delete(contentId);
  };

  const readModified = async (contentId: number): Promise<string | null> => {
    if (!options.reader) return null;
    const data = await options.reader.request<{ content: { modified: string | null } | null }>(
      'query ExponentialEditBaseline($id: Int!) { content(id: $id) { modified } }',
      { id: contentId },
    );
    return data.content?.modified ?? null;
  };

  const chain = <T>(contentId: number, job: () => Promise<T>): Promise<T> => {
    const next = (chains.get(contentId) ?? Promise.resolve()).catch(() => undefined).then(job);
    chains.set(contentId, next);
    return next;
  };

  const schedule = (): void => {
    if (timer !== undefined) timers.clear(timer);
    timer = timers.set(() => {
      timer = undefined;
      void saveAll().catch(() => undefined);
    }, debounceMs);
  };

  const saveOne = (contentId: number): Promise<DraftState | null> =>
    chain(contentId, async () => {
      if (!pending.has(contentId)) {
        const draft = newest.get(contentId);
        return draft ? plain(draft) : null;
      }
      const fields = values.get(contentId);
      pending.delete(contentId);
      if (!fields || fields.size === 0) return null;
      const startedIn = generation;
      const revision = revisions.get(contentId) ?? 0;
      try {
        const payload = await options.writer.updateContent(
          {
            id: contentId,
            fields: [...fields].map(([identifier, f]) => ({ identifier, value: f.value, format: f.format })),
            ...(options.language ? { language: options.language } : {}),
            publish: false,
          },
          { select: '' },
        );
        if (payload.version === null) throw new Error(`updateContent answered ${payload.status} without a version`);
        const draft: Saved = { contentId, version: payload.version, status: payload.status, revision };
        if (startedIn === generation) {
          retire(contentId);
          newest.set(contentId, draft);
        } else {
          stale.push(plain(draft));
        }
        options.onSaved?.(plain(draft));
        for (const l of [...savedListeners]) l(plain(draft));
        return plain(draft);
      } catch (error) {
        if (startedIn === generation) pending.add(contentId);
        options.onError?.(error, contentId);
        for (const l of [...failedListeners]) l(error, contentId);
        throw error;
      }
    });

  const saveAll = async (only?: number): Promise<DraftState[]> => {
    const ids = only === undefined ? [...new Set([...pending, ...newest.keys()])] : [only];
    const results = await Promise.all(ids.map((id) => saveOne(id)));
    return results.filter((d): d is DraftState => d !== null);
  };

  const checkConflicts = async (ids: number[]): Promise<void> => {
    if (!options.reader) return;
    const conflicts: number[] = [];
    for (const id of ids) {
      const before = await (baselines.get(id) ?? Promise.resolve(null));
      const now = await readModified(id);
      if (before !== null && now !== before) conflicts.push(id);
    }
    if (conflicts.length > 0) throw new ConcurrentEditError(conflicts);
  };

  return {
    setField(contentId, field, value, format = 'RAW') {
      checkId(contentId, 'contentId');
      if (!FIELD.test(field)) throw new TypeError(`"${field}" is not a field identifier`);
      if (typeof value !== 'string' || value.length > MAX_STRING) throw new TypeError('a field value must be a string of at most 64 KiB');
      if (format !== 'RAW' && format !== 'TEXT') throw new TypeError('format must be RAW or TEXT');
      let fields = values.get(contentId);
      if (!fields) {
        if (values.size >= maxContents) throw new RangeError(`a session edits at most ${maxContents} contents`);
        values.set(contentId, (fields = new Map()));
        if (!baselines.has(contentId)) {
          const baseline = readModified(contentId).catch(() => null);
          baselines.set(contentId, baseline);
        }
      }
      fields.set(field, { value, format });
      bump(contentId);
      pending.add(contentId);
      schedule();
      return { contentId, fields: { [field]: value } };
    },
    revertField(contentId, field) {
      const fields = values.get(contentId);
      if (!fields?.delete(field)) return;
      bump(contentId);
      if (fields.size === 0) {
        values.delete(contentId);
        pending.delete(contentId);
        retire(contentId);
      } else if (newest.has(contentId)) {
        pending.add(contentId);
        schedule();
      }
    },
    async save(contentId) {
      if (contentId !== undefined) checkId(contentId, 'contentId');
      if (timer !== undefined && contentId === undefined) {
        timers.clear(timer);
        timer = undefined;
      }
      return saveAll(contentId);
    },
    async publish() {
      if (publishing) throw new Error('Publish is running already');
      publishing = true;
      try {
        if (timer !== undefined) {
          timers.clear(timer);
          timer = undefined;
        }
        await saveAll();
        const drafts = [...newest.values()];
        await checkConflicts(drafts.map((d) => d.contentId));
        const results: DraftState[] = [];
        for (const draft of drafts) {
          let result: DraftState;
          try {
            // the bookkeeping runs inside the content's chain, so a save queued behind it sees the published state
            result = await chain(draft.contentId, async () => {
              const payload = await options.writer.publishDraft({ id: draft.contentId, version: draft.version }, { select: '' });
              if (payload.status === 'PUBLISHED' && newest.get(draft.contentId) === draft) {
                newest.delete(draft.contentId);
                // edits typed while publishing stay for the next draft; the published version is the new baseline
                baselines.set(draft.contentId, readModified(draft.contentId).catch(() => null));
                if ((revisions.get(draft.contentId) ?? 0) === draft.revision) {
                  values.delete(draft.contentId);
                  pending.delete(draft.contentId);
                }
              }
              return { contentId: draft.contentId, version: payload.version ?? draft.version, status: payload.status };
            });
          } catch (error) {
            throw new PublishError(results, draft.contentId, error);
          }
          results.push(result);
        }
        return results;
      } finally {
        publishing = false;
      }
    },
    discard() {
      generation++;
      if (timer !== undefined) timers.clear(timer);
      timer = undefined;
      for (const id of [...newest.keys()]) retire(id);
      values.clear();
      pending.clear();
      baselines.clear();
    },
    patches() {
      return [...values].map(([contentId, fields]) => ({ contentId, fields: Object.fromEntries([...fields].map(([k, f]) => [k, f.value])) }));
    },
    drafts: () => [...newest.values()].map(plain),
    staleDrafts: () => [...stale],
    onSaved: (l) => listen(savedListeners, l),
    onFailed: (l) => listen(failedListeners, l),
    dirty: () => pending.size > 0,
    publishing: () => publishing,
    async setBlockParameter(layoutId, blockId) {
      checkId(layoutId, 'layoutId');
      checkId(blockId, 'blockId');
      requireKernelPiece(options.pieces, ['createLayoutDraft', 'updateLayoutBlock'], 'Editing a block parameter');
      throw new Error('setBlockParameter: the kernel piece is offered, but this version of the package does not use it yet');
    },
    async publishLayout(layoutId) {
      checkId(layoutId, 'layoutId');
      requireKernelPiece(options.pieces, 'publishLayout', 'Publishing a layout draft');
      throw new Error('publishLayout: the kernel piece is offered, but this version of the package does not use it yet');
    },
    async discardDrafts() {
      requireKernelPiece(options.pieces, 'discardDraft', 'Removing the drafts of the session');
      throw new Error('discardDrafts: the kernel piece is offered, but this version of the package does not use it yet');
    },
  };
}
