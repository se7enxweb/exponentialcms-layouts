/**
 * The edit session: the only part of live edit that writes. It collects field edits per content, writes them as a
 * draft (debounced, one save at a time per content), and publishes the drafts when the Publish button asks.
 */

import type { ContentPatch } from '../live.js';
import { requireKernelPiece, type KernelPieces } from './kernel.js';
import { MAX_STRING, type DraftState } from './protocol.js';

/** A field value to write, in the string format of its datatype; `TEXT` writes plain text into rich text. */
export interface PendingField {
  value: string;
  format: 'RAW' | 'TEXT';
}

/** What the session needs of a writer (`createWriter(client)` of `@exponentialcms/write` has it). */
export interface DraftWriter {
  updateContent(
    input: { id: number; fields: { identifier: string; value?: string; format?: 'RAW' | 'TEXT' | 'HTML' }[]; language?: string; publish?: boolean },
    options?: { select?: string },
  ): Promise<{ status: string; contentId: number | null; version: number | null }>;
  publishDraft(input: { id: number; version: number }, options?: { select?: string }): Promise<{ status: string; contentId: number | null; version: number | null }>;
}

/** Options of {@link createEditSession}. */
export interface EditSessionOptions {
  writer: DraftWriter;
  /** The language of the drafts (eng-GB); default: the content's main language. */
  language?: string;
  /** Milliseconds after the last keystroke before a draft is written (default 800). */
  debounceMs?: number;
  /** The kernel pieces the site offers ({@link detectKernelPieces}); default none. */
  pieces?: KernelPieces;
  /** Called after each draft written. */
  onSaved?: (draft: DraftState) => void;
  /** Called when a save fails (the edits stay pending and go with the next save). */
  onError?: (error: unknown, contentId: number) => void;
  /** Timers, for tests. */
  timers?: { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
}

/** An edit session. */
export interface EditSession {
  /**
   * Records a field edit and returns the patch the page shows at once; the draft is written after `debounceMs`.
   * @throws TypeError for an id, identifier or value that is not one.
   */
  setField(contentId: number, field: string, value: string, format?: 'RAW' | 'TEXT'): ContentPatch;
  /** Writes the pending edits now (all contents, or one) and resolves with the drafts written. */
  save(contentId?: number): Promise<DraftState[]>;
  /** Saves what is pending, then publishes the newest draft of each content of the session. */
  publish(): Promise<DraftState[]>;
  /** Forgets the edits of the session (the drafts already written stay; see `staleDrafts`). */
  discard(): void;
  /** The patches of the session (every edited field with its newest value), for a page that loads again. */
  patches(): ContentPatch[];
  /** The newest draft of each content. */
  drafts(): DraftState[];
  /** Drafts the session wrote and then replaced by a newer one (removing them needs the kernel piece discardDraft). */
  staleDrafts(): DraftState[];
  /** Listens to every draft written; returns the unsubscribe function. */
  onSaved(listener: (draft: DraftState) => void): () => void;
  /** Listens to every failed save; returns the unsubscribe function. */
  onFailed(listener: (error: unknown, contentId: number) => void): () => void;
  /** Whether edits wait to be saved. */
  dirty(): boolean;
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
 * const writer = createWriter(createClient({ url: 'https://www.example.com', auth: bearerToken(userToken) }));
 * const session = createEditSession({ writer, language: 'eng-GB' });
 * session.setField(51, 'title', 'A better title');
 * await session.publish();
 * ```
 */
export function createEditSession(options: EditSessionOptions): EditSession {
  const debounceMs = options.debounceMs ?? 800;
  const timers = options.timers ?? { set: (fn: () => void, ms: number) => setTimeout(fn, ms), clear: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  /** Every value of the session per content (what the newest draft must hold). */
  const values = new Map<number, Map<string, PendingField>>();
  /** Contents with edits not yet in a draft. */
  const pending = new Set<number>();
  const newest = new Map<number, DraftState>();
  const stale: DraftState[] = [];
  const running = new Map<number, Promise<DraftState | null>>();
  let timer: unknown;
  let generation = 0;
  const savedListeners = new Set<(draft: DraftState) => void>();
  const failedListeners = new Set<(error: unknown, contentId: number) => void>();
  const listen = <T>(set: Set<T>, l: T): (() => void) => {
    set.add(l);
    return () => {
      set.delete(l);
    };
  };

  const schedule = (): void => {
    if (timer !== undefined) timers.clear(timer);
    timer = timers.set(() => {
      timer = undefined;
      void saveAll().catch(() => undefined);
    }, debounceMs);
  };

  const saveOne = (contentId: number): Promise<DraftState | null> => {
    const before = running.get(contentId) ?? Promise.resolve(null);
    const next = before
      .catch(() => null)
      .then(async () => {
        if (!pending.has(contentId)) return newest.get(contentId) ?? null;
        const fields = values.get(contentId);
        if (!fields || fields.size === 0) return null;
        const startedIn = generation;
        pending.delete(contentId);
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
          const draft: DraftState = { contentId, version: payload.version, status: payload.status };
          const previous = newest.get(contentId);
          if (previous && previous.version !== draft.version) stale.push(previous);
          if (startedIn === generation) newest.set(contentId, draft);
          else stale.push(draft);
          options.onSaved?.(draft);
          for (const l of [...savedListeners]) l(draft);
          return draft;
        } catch (error) {
          if (startedIn === generation) pending.add(contentId);
          options.onError?.(error, contentId);
          for (const l of [...failedListeners]) l(error, contentId);
          throw error;
        }
      });
    running.set(contentId, next);
    return next;
  };

  const saveAll = async (only?: number): Promise<DraftState[]> => {
    const ids = only === undefined ? [...new Set([...pending, ...running.keys()])] : [only];
    const results = await Promise.all(ids.map((id) => saveOne(id)));
    return results.filter((d): d is DraftState => d !== null);
  };

  return {
    setField(contentId, field, value, format = 'RAW') {
      checkId(contentId, 'contentId');
      if (!FIELD.test(field)) throw new TypeError(`"${field}" is not a field identifier`);
      if (typeof value !== 'string' || value.length > MAX_STRING) throw new TypeError('a field value must be a string of at most 64 KiB');
      if (format !== 'RAW' && format !== 'TEXT') throw new TypeError('format must be RAW or TEXT');
      let fields = values.get(contentId);
      if (!fields) values.set(contentId, (fields = new Map()));
      fields.set(field, { value, format });
      pending.add(contentId);
      schedule();
      return { contentId, fields: { [field]: value } };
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
      if (timer !== undefined) {
        timers.clear(timer);
        timer = undefined;
      }
      await saveAll();
      const results: DraftState[] = [];
      for (const draft of [...newest.values()]) {
        const payload = await options.writer.publishDraft({ id: draft.contentId, version: draft.version }, { select: '' });
        const done: DraftState = { contentId: draft.contentId, version: payload.version ?? draft.version, status: payload.status };
        results.push(done);
        if (payload.status === 'PUBLISHED') {
          newest.delete(draft.contentId);
          values.delete(draft.contentId);
        }
      }
      return results;
    },
    discard() {
      generation++;
      if (timer !== undefined) timers.clear(timer);
      timer = undefined;
      for (const draft of newest.values()) stale.push(draft);
      newest.clear();
      values.clear();
      pending.clear();
    },
    patches() {
      return [...values].map(([contentId, fields]) => ({ contentId, fields: Object.fromEntries([...fields].map(([k, f]) => [k, f.value])) }));
    },
    drafts: () => [...newest.values()],
    staleDrafts: () => [...stale],
    dirty: () => pending.size > 0,
    onSaved: (l) => listen(savedListeners, l),
    onFailed: (l) => listen(failedListeners, l),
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
