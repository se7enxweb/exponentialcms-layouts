/**
 * The two ends of live edit over postMessage (the editor window and the page in its frame), and a local channel for
 * a page that is its own editor. Both ends check the exact origin and the window of every message, and send only to
 * that origin. The editor does not trust the page: it accepts edits only of fields of the layout it read itself, in
 * their own format, at a bounded rate, and a Publish asked by the page only when allowed and confirmed.
 */

import type { LiveLayout } from '../live.js';
import type { Layout } from '../model.js';
import { editableFields, type EditableFields } from './fields.js';
import { checkOrigin, envelope, newChannel, parseEditorMessage, parsePageMessage, type DraftState, type EditTarget, type EditorMessage, type EditorMessageBody, type FieldFormat, type PageMessageBody } from './protocol.js';
import type { EditSession } from './session.js';

/**
 * A window messages are sent to (`iframe.contentWindow`, `window.parent`, `window.opener`).
 *
 * @example
 * ```ts
 * import type { PostTarget } from '@exponentialcms/layouts/edit';
 *
 * const sent: unknown[] = [];
 * const target: PostTarget = { postMessage: (message) => { sent.push(message); } };   // a test double of a window
 * ```
 */
export interface PostTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

/**
 * A message event as a bridge reads it.
 *
 * @example
 * ```ts
 * import type { MessageEventLike } from '@exponentialcms/layouts/edit';
 *
 * const event: MessageEventLike = { data: { protocol: 'exponential-live-edit/1' }, origin: 'https://editor.example.com', source: window.parent };
 * ```
 */
export interface MessageEventLike {
  data: unknown;
  origin: string;
  source: unknown;
}

/**
 * A window a bridge listens on (`window`).
 *
 * @example
 * ```ts
 * import type { ListenTarget } from '@exponentialcms/layouts/edit';
 *
 * const target: ListenTarget = window;   // a real window, or a test double with the two methods
 * ```
 */
export interface ListenTarget {
  addEventListener(type: 'message', listener: (event: MessageEventLike) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEventLike) => void): void;
}

/**
 * What the overlay sends through: the page bridge, or a local channel.
 *
 * @example
 * ```ts
 * import type { LiveEditChannel } from '@exponentialcms/layouts/edit';
 *
 * function connect(channel: LiveEditChannel): () => void {
 *   channel.send({ type: 'ready' });
 *   return channel.listen((message) => { if (message.type === 'error') console.warn(message.code); });
 * }
 * ```
 */
export interface LiveEditChannel {
  /** Sends a message to the editor; false when there is no editor (yet). */
  send(message: PageMessageBody): boolean;
  /** Listens to what the editor answers (saved, published, errors); returns the unsubscribe function. */
  listen(listener: (message: EditorMessage) => void): () => void;
  /**
   * A field is being edited in place (or no field, with `null`): patches of that field wait until the edit ends, so
   * the element the user types in is not rendered again under the caret.
   */
  editing(target: { contentId: number; field: string } | null): void;
  /** Shows a field's value again (Escape) on the page, and drops what waited for it. */
  restore(contentId: number, field: string, value: string): void;
}

/**
 * Options of {@link createEditorBridge}.
 *
 * @example
 * ```ts
 * import { createEditorBridge, type EditorBridgeOptions } from '@exponentialcms/layouts/edit';
 *
 * const options: EditorBridgeOptions = {
 *   window,
 *   frame: () => frame,
 *   pageOrigin: 'https://www.example.com',
 *   session,
 *   layout,
 *   pagePublish: { confirm: () => window.confirm('Publish the changes?') },
 * };
 * const bridge = createEditorBridge(options);
 * ```
 */
export interface EditorBridgeOptions {
  /** The editor's own window (to listen on). */
  window: ListenTarget;
  /** The page's window: a function, as `iframe.contentWindow` changes when the frame loads again. */
  frame: () => PostTarget | null | undefined;
  /** The exact origin of the page (`https://www.example.com`, the punycode form of a domain name). */
  pageOrigin: string;
  session: EditSession;
  /**
   * The layout the editor read itself (`fetchLayout`): edits are accepted only of fields of its items, each in its
   * own format ({@link editableFields}). Give `fields` instead (or too) to name the fields and formats.
   */
  layout?: Layout;
  /** The editable fields by identifier and format (`{ title: 'RAW', intro: 'TEXT' }`), with or without `layout`. */
  fields?: Readonly<Record<string, FieldFormat>>;
  /**
   * Lets the page's Publish button publish; off by default (the editor's own button publishes). `confirm` is asked
   * every time and publishes only on true.
   */
  pagePublish?: { confirm: () => boolean | Promise<boolean> };
  /** The most messages a second the page may send (default 60); more are dropped, with one error a second. */
  maxMessagesPerSecond?: number;
  /** The user pointed at something in the page (show its form, or "edit the shared layout"). */
  onSelect?: (target: EditTarget) => void;
  /** The page is ready (after every load of the frame). */
  onReady?: (layoutId: number | undefined) => void;
  /** A save, an edit or a publish failed or was refused. */
  onError?: (error: unknown) => void;
  /** The clock, for tests. */
  now?: () => number;
}

/**
 * The editor's end.
 *
 * @example
 * ```ts
 * import { createEditorBridge, type EditorBridge } from '@exponentialcms/layouts/edit';
 *
 * const bridge: EditorBridge = createEditorBridge({ window, frame: () => frame, pageOrigin, session, layout });
 * bridge.hello();
 * const published = await bridge.publish();
 * bridge.close();
 * ```
 */
export interface EditorBridge {
  readonly channel: string;
  /** Says hello to the page (call on every `load` of the frame). */
  hello(): void;
  /** Publishes the drafts of the session and tells the page (the editor's Publish button). */
  publish(): Promise<DraftState[]>;
  /** Forgets the edits of the session and tells the page. */
  discard(): void;
  /** Uses a layout the editor read again (after a reload) for the editable fields. */
  setLayout(layout: Layout): void;
  /** Stops listening. */
  close(): void;
}

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 2_000);
}

function errorCode(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'ConcurrentEditError') return 'CONFLICT';
  if (name === 'PublishError') return 'PUBLISH_PARTLY_FAILED';
  return 'WRITE_FAILED';
}

/**
 * Creates the editor's end: it says hello to the page in the frame, takes field edits from it into the session (only
 * fields of the layout it read itself, in their own format), answers each with a patch (the page re-renders at once)
 * and, once written, with the draft; it sends the session's patches again whenever the page loads again, and
 * publishes on its Publish button (the page's only with `pagePublish`). Messages from any other origin or window,
 * malformed ones and those over the rate are ignored.
 *
 * @throws TypeError for a page origin that is not exactly one (see `checkOrigin`).
 *
 * @example
 * ```ts
 * import { fetchLayout } from '@exponentialcms/layouts';
 * import { createEditorBridge, createEditSession } from '@exponentialcms/layouts/edit';
 *
 * const { layout } = await fetchLayout(editorClient, { urlAlias: 'fit-healthy' }, { items: 'name ... on ng_article { title intro { text } }' });
 * const frame = document.querySelector('iframe')!;
 * const bridge = createEditorBridge({ window, frame: () => frame.contentWindow, pageOrigin: 'https://www.example.com', session, layout: layout! });
 * frame.addEventListener('load', () => bridge.hello());
 * publishButton.addEventListener('click', () => void bridge.publish());
 * ```
 */
export function createEditorBridge(options: EditorBridgeOptions): EditorBridge {
  const origin = checkOrigin(options.pageOrigin);
  if (!options.layout && !options.fields) throw new TypeError('createEditorBridge needs the layout the editor read (layout) or the editable fields (fields)');
  const channel = newChannel();
  const now = options.now ?? Date.now;
  const maxRate = options.maxMessagesPerSecond ?? 60;
  let allowed: EditableFields | undefined = options.layout ? editableFields(options.layout, options.fields) : undefined;
  let window = { start: 0, count: 0, warned: false };

  const post = (body: EditorMessageBody): void => {
    const target = options.frame();
    if (target) target.postMessage(envelope(channel, body), origin);
  };
  const refuse = (code: string, message: string): void => {
    options.onError?.(new Error(message));
    post({ type: 'error', code, message });
  };
  const fail = (error: unknown): void => {
    options.onError?.(error);
    post({ type: 'error', code: errorCode(error), message: errorText(error) });
  };
  const formatOf = (contentId: number, field: string): FieldFormat | undefined => {
    if (allowed) return allowed.get(`${contentId}:${field}`);
    return options.fields && Object.prototype.hasOwnProperty.call(options.fields, field) ? options.fields[field] : undefined;
  };
  const publish = async (): Promise<DraftState[]> => {
    try {
      const results = await options.session.publish();
      post({ type: 'published', results });
      return results;
    } catch (error) {
      const partial = (error as { results?: DraftState[] }).results;
      if (Array.isArray(partial) && partial.length > 0) post({ type: 'published', results: partial });
      fail(error);
      throw error;
    }
  };
  const discard = (): void => {
    options.session.discard();
    post({ type: 'discarded' });
  };
  const overRate = (): boolean => {
    const t = now();
    if (t - window.start >= 1_000) window = { start: t, count: 0, warned: false };
    window.count++;
    if (window.count <= maxRate) return false;
    if (!window.warned) {
      window.warned = true;
      refuse('RATE_LIMITED', `The page sent more than ${maxRate} messages in a second; the rest were dropped`);
    }
    return true;
  };
  const listener = (event: MessageEventLike): void => {
    if (event.origin !== origin) return;
    const frame = options.frame();
    if (!frame || event.source !== frame) return;
    const message = parsePageMessage(event.data);
    if (!message || message.channel !== channel || overRate()) return;
    switch (message.type) {
      case 'ready':
        for (const patch of options.session.patches()) post({ type: 'patch', contentId: patch.contentId, fields: { ...patch.fields } });
        options.onReady?.(message.layoutId);
        break;
      case 'select':
        options.onSelect?.(message.target);
        break;
      case 'field-input': {
        const format = formatOf(message.contentId, message.field);
        if (!format) {
          refuse('NOT_EDITABLE', `The field ${message.field} of content ${message.contentId} is not editable on this page`);
          break;
        }
        if (message.format !== undefined && message.format !== format) {
          refuse('FORMAT_MISMATCH', `The field ${message.field} is written as ${format}, not ${message.format}`);
          break;
        }
        let patch;
        try {
          patch = options.session.setField(message.contentId, message.field, message.value, format);
        } catch (error) {
          fail(error);
          break;
        }
        post({ type: 'patch', contentId: patch.contentId, fields: { ...patch.fields } });
        break;
      }
      case 'field-revert':
        options.session.revertField(message.contentId, message.field);
        break;
      case 'publish-request': {
        const allow = options.pagePublish;
        if (!allow) {
          refuse('PUBLISH_FROM_PAGE_OFF', 'Publish from the page is off: use the Publish button of the editor');
          break;
        }
        void Promise.resolve()
          .then(() => allow.confirm())
          .then(async (ok) => {
            if (ok) await publish();
            else refuse('PUBLISH_NOT_CONFIRMED', 'Publish was not confirmed');
          })
          .catch(() => undefined);
        break;
      }
      case 'discard-request':
        discard();
        break;
    }
  };
  options.window.addEventListener('message', listener);
  const stopSaved = options.session.onSaved((draft) => post({ type: 'saved', draft }));
  const stopFailed = options.session.onFailed((error) => fail(error));
  return {
    channel,
    hello: () => post({ type: 'hello' }),
    publish,
    discard,
    setLayout(layout) {
      allowed = editableFields(layout, options.fields);
    },
    close: () => {
      options.window.removeEventListener('message', listener);
      stopSaved();
      stopFailed();
    },
  };
}

/**
 * Applies editor patches to the live layout, holding back the field being edited in place until its edit ends.
 */
function patchGate(live: LiveLayout | undefined): { patch: (contentId: number, fields: Record<string, string>) => void; editing: (target: { contentId: number; field: string } | null) => void; restore: (contentId: number, field: string, value: string) => void } {
  let active: { contentId: number; field: string } | null = null;
  let held: string | undefined;
  return {
    patch(contentId, fields) {
      const rest: Record<string, string> = {};
      for (const [field, value] of Object.entries(fields)) {
        if (active && active.contentId === contentId && active.field === field) held = value;
        else rest[field] = value;
      }
      if (Object.keys(rest).length > 0) live?.apply({ contentId, fields: rest });
    },
    editing(target) {
      const ended = active;
      active = target;
      if (ended && held !== undefined && !(target && target.contentId === ended.contentId && target.field === ended.field)) {
        live?.apply({ contentId: ended.contentId, fields: { [ended.field]: held } });
      }
      if (!target || !ended || target.contentId !== ended.contentId || target.field !== ended.field) held = undefined;
    },
    restore(contentId, field, value) {
      if (active && active.contentId === contentId && active.field === field) held = undefined;
      live?.apply({ contentId, fields: { [field]: value } });
    },
  };
}

/**
 * Options of {@link createPageBridge}.
 *
 * @example
 * ```ts
 * import { createPageBridge, type PageBridgeOptions } from '@exponentialcms/layouts/edit';
 *
 * const options: PageBridgeOptions = { window, parent: window.parent, editorOrigin: 'https://editor.example.com', live };
 * const bridge = createPageBridge(options);
 * ```
 */
export interface PageBridgeOptions {
  /** The page's own window (to listen on). */
  window: ListenTarget;
  /** The editor's window: `window.parent` in a frame, `window.opener` for a page the editor opened. */
  parent: PostTarget;
  /** The exact origin of the editor. */
  editorOrigin: string;
  /** The live layout the patches go to. */
  live?: LiveLayout;
}

/**
 * The page's end; it is the overlay's channel.
 *
 * @example
 * ```ts
 * import { createPageBridge, type PageBridge } from '@exponentialcms/layouts/edit';
 *
 * const bridge: PageBridge = createPageBridge({ window, parent: window.parent, editorOrigin, live });
 * if (!bridge.connected()) console.log('waiting for the editor');
 * ```
 */
export interface PageBridge extends LiveEditChannel {
  /** A hello came and the page answered ready. */
  connected(): boolean;
  close(): void;
}

/**
 * Creates the page's end: it waits for the editor's hello (from the editor's exact origin and window), answers ready,
 * applies the editor's patches to the live layout (the framework re-renders, no reload; the field being typed in
 * waits for the end of its edit), and sends what the overlay reports. Nothing is sent before the hello, and nothing
 * to any other origin.
 *
 * @throws TypeError for an editor origin that is not exactly one.
 *
 * @example
 * ```ts
 * import { createLiveLayout } from '@exponentialcms/layouts';
 * import { createPageBridge, defineLiveEditElement, type LiveEditElement } from '@exponentialcms/layouts/edit';
 *
 * const live = createLiveLayout(layout);
 * const bridge = createPageBridge({ window, parent: window.parent, editorOrigin: 'https://editor.example.com', live });
 * defineLiveEditElement(window);
 * document.querySelector<LiveEditElement>('exp-live-edit')!.channel = bridge;
 * ```
 */
export function createPageBridge(options: PageBridgeOptions): PageBridge {
  const origin = checkOrigin(options.editorOrigin);
  let channel: string | undefined;
  const gate = patchGate(options.live);
  const listeners = new Set<(message: EditorMessage) => void>();
  const listener = (event: MessageEventLike): void => {
    if (event.origin !== origin || event.source !== options.parent) return;
    const message = parseEditorMessage(event.data);
    if (!message) return;
    if (message.type === 'hello') {
      channel = message.channel;
      const layoutId = options.live?.get().id;
      options.parent.postMessage(envelope(channel, layoutId !== undefined ? { type: 'ready', layoutId } : { type: 'ready' }), origin);
    } else if (message.channel !== channel) {
      return;
    }
    if (message.type === 'patch') gate.patch(message.contentId, message.fields);
    if (message.type === 'published' && message.results.every((r) => r.status === 'PUBLISHED')) options.live?.commit();
    if (message.type === 'discarded') options.live?.reset();
    for (const l of [...listeners]) l(message);
  };
  options.window.addEventListener('message', listener);
  return {
    send(body) {
      if (channel === undefined) return false;
      options.parent.postMessage(envelope(channel, body), origin);
      return true;
    },
    listen(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    editing: (target) => gate.editing(target),
    restore: (contentId, field, value) => gate.restore(contentId, field, value),
    connected: () => channel !== undefined,
    close: () => options.window.removeEventListener('message', listener),
  };
}

/**
 * A channel for a page that is its own editor (no frame, no postMessage): the overlay's edits go straight to the
 * session and the live layout, and Publish calls the session (here the page is the editor, so its Publish button
 * publishes).
 *
 * @example
 * ```ts
 * import { createLocalChannel } from '@exponentialcms/layouts/edit';
 *
 * overlay.channel = createLocalChannel({ session, live });
 * ```
 */
export function createLocalChannel(options: { session: EditSession; live?: LiveLayout; onSelect?: (target: EditTarget) => void }): LiveEditChannel {
  const listeners = new Set<(message: EditorMessage) => void>();
  const channel = 'local-channel';
  const gate = patchGate(options.live);
  const emit = (body: EditorMessageBody): void => {
    const message = envelope(channel, body) as EditorMessage;
    for (const l of [...listeners]) l(message);
  };
  options.session.onSaved((draft) => emit({ type: 'saved', draft }));
  options.session.onFailed((error) => emit({ type: 'error', code: 'WRITE_FAILED', message: errorText(error) }));
  return {
    send(body) {
      switch (body.type) {
        case 'field-input': {
          try {
            const patch = options.session.setField(body.contentId, body.field, body.value, body.format ?? 'RAW');
            gate.patch(patch.contentId, { ...patch.fields });
            emit({ type: 'patch', contentId: patch.contentId, fields: { ...patch.fields } });
          } catch (error) {
            emit({ type: 'error', code: 'BAD_INPUT', message: errorText(error) });
          }
          break;
        }
        case 'field-revert':
          options.session.revertField(body.contentId, body.field);
          break;
        case 'publish-request':
          options.session.publish().then(
            (results) => {
              if (results.every((r) => r.status === 'PUBLISHED')) options.live?.commit();
              emit({ type: 'published', results });
            },
            (error: unknown) => {
              const partial = (error as { results?: DraftState[] }).results;
              if (Array.isArray(partial) && partial.length > 0) emit({ type: 'published', results: partial });
              emit({ type: 'error', code: errorCode(error), message: errorText(error) });
            },
          );
          break;
        case 'discard-request':
          options.session.discard();
          options.live?.reset();
          emit({ type: 'discarded' });
          break;
        case 'select':
          options.onSelect?.(body.target);
          break;
        case 'ready':
          break;
      }
      return true;
    },
    listen(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    editing: (target) => gate.editing(target),
    restore: (contentId, field, value) => gate.restore(contentId, field, value),
  };
}
