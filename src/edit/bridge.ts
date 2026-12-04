/**
 * The two ends of live edit over postMessage (the editor window and the page in its frame), and a local channel for
 * a page that is its own editor. Both ends check the exact origin and the window of every message, and send only to
 * that origin.
 */

import type { LiveLayout } from '../live.js';
import { checkOrigin, envelope, newChannel, parseEditorMessage, parsePageMessage, type DraftState, type EditTarget, type EditorMessage, type EditorMessageBody, type PageMessageBody } from './protocol.js';
import type { EditSession } from './session.js';

/** A window messages are sent to (`iframe.contentWindow`, `window.parent`). */
export interface PostTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

/** A message event as a bridge reads it. */
export interface MessageEventLike {
  data: unknown;
  origin: string;
  source: unknown;
}

/** A window a bridge listens on (`window`). */
export interface ListenTarget {
  addEventListener(type: 'message', listener: (event: MessageEventLike) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEventLike) => void): void;
}

/** What the overlay sends through: the page bridge, or a local channel. */
export interface LiveEditChannel {
  /** Sends a message to the editor; false when there is no editor (yet). */
  send(message: PageMessageBody): boolean;
  /** Listens to what the editor answers (saved, published, errors); returns the unsubscribe function. */
  listen(listener: (message: EditorMessage) => void): () => void;
}

/** Options of {@link createEditorBridge}. */
export interface EditorBridgeOptions {
  /** The editor's own window (to listen on). */
  window: ListenTarget;
  /** The page's window: a function, as `iframe.contentWindow` changes when the frame loads again. */
  frame: () => PostTarget | null | undefined;
  /** The exact origin of the page (`https://www.example.com`). */
  pageOrigin: string;
  session: EditSession;
  /** The user pointed at something in the page (show its form, or "edit the shared layout"). */
  onSelect?: (target: EditTarget) => void;
  /** The page is ready (after every load of the frame). */
  onReady?: (layoutId: number | undefined) => void;
  /** A save or publish failed. */
  onError?: (error: unknown) => void;
}

/** The editor's end. */
export interface EditorBridge {
  readonly channel: string;
  /** Says hello to the page (call on every `load` of the frame). */
  hello(): void;
  /** Publishes the drafts of the session and tells the page (the Publish button). */
  publish(): Promise<DraftState[]>;
  /** Forgets the edits of the session and tells the page. */
  discard(): void;
  /** Stops listening. */
  close(): void;
}

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 2_000);
}

/**
 * Creates the editor's end: it says hello to the page in the frame, takes field edits from it into the session,
 * answers each with a patch (the page re-renders at once) and, once written, with the draft; it sends the session's
 * patches again whenever the page loads again, and publishes on the Publish button or the page's request. Messages
 * from any other origin or window, and malformed ones, are ignored.
 *
 * @throws TypeError for a page origin that is not exactly one (see `checkOrigin`).
 *
 * @example
 * ```ts
 * import { createEditorBridge, createEditSession } from '@exponentialcms/layouts/edit';
 *
 * const frame = document.querySelector('iframe')!;
 * const bridge = createEditorBridge({ window, frame: () => frame.contentWindow, pageOrigin: 'https://www.example.com', session });
 * frame.addEventListener('load', () => bridge.hello());
 * publishButton.addEventListener('click', () => void bridge.publish());
 * ```
 */
export function createEditorBridge(options: EditorBridgeOptions): EditorBridge {
  const origin = checkOrigin(options.pageOrigin);
  const channel = newChannel();
  const post = (body: EditorMessageBody): void => {
    const target = options.frame();
    if (target) target.postMessage(envelope(channel, body), origin);
  };
  const fail = (error: unknown): void => {
    options.onError?.(error);
    post({ type: 'error', code: 'WRITE_FAILED', message: errorText(error) });
  };
  const publish = async (): Promise<DraftState[]> => {
    try {
      const results = await options.session.publish();
      post({ type: 'published', results });
      return results;
    } catch (error) {
      fail(error);
      throw error;
    }
  };
  const discard = (): void => {
    options.session.discard();
    post({ type: 'discarded' });
  };
  const listener = (event: MessageEventLike): void => {
    if (event.origin !== origin) return;
    const frame = options.frame();
    if (!frame || event.source !== frame) return;
    const message = parsePageMessage(event.data);
    if (!message || message.channel !== channel) return;
    switch (message.type) {
      case 'ready':
        for (const patch of options.session.patches()) post({ type: 'patch', contentId: patch.contentId, fields: { ...patch.fields } });
        options.onReady?.(message.layoutId);
        break;
      case 'select':
        options.onSelect?.(message.target);
        break;
      case 'field-input': {
        let patch;
        try {
          patch = options.session.setField(message.contentId, message.field, message.value);
        } catch (error) {
          fail(error);
          break;
        }
        post({ type: 'patch', contentId: patch.contentId, fields: { ...patch.fields } });
        break;
      }
      case 'publish-request':
        void publish().catch(() => undefined);
        break;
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
    close: () => {
      options.window.removeEventListener('message', listener);
      stopSaved();
      stopFailed();
    },
  };
}

/** Options of {@link createPageBridge}. */
export interface PageBridgeOptions {
  /** The page's own window (to listen on). */
  window: ListenTarget;
  /** The editor's window: `window.parent` (or `window.opener`). */
  parent: PostTarget;
  /** The exact origin of the editor. */
  editorOrigin: string;
  /** The live layout the patches go to. */
  live?: LiveLayout;
}

/** The page's end; it is the overlay's channel. */
export interface PageBridge extends LiveEditChannel {
  /** A hello came and the page answered ready. */
  connected(): boolean;
  close(): void;
}

/**
 * Creates the page's end: it waits for the editor's hello (from the editor's exact origin and window), answers ready,
 * applies the editor's patches to the live layout (the framework re-renders, no reload), and sends what the overlay
 * reports. Nothing is sent before the hello, and nothing to any other origin.
 *
 * @throws TypeError for an editor origin that is not exactly one.
 *
 * @example
 * ```ts
 * import { createLiveLayout } from '@exponentialcms/layouts';
 * import { createPageBridge, defineLiveEditElement } from '@exponentialcms/layouts/edit';
 *
 * const live = createLiveLayout(layout);
 * const bridge = createPageBridge({ window, parent: window.parent, editorOrigin: 'https://editor.example.com', live });
 * defineLiveEditElement(window);
 * document.querySelector('exp-live-edit')!.channel = bridge;
 * ```
 */
export function createPageBridge(options: PageBridgeOptions): PageBridge {
  const origin = checkOrigin(options.editorOrigin);
  let channel: string | undefined;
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
    if (message.type === 'patch') options.live?.apply({ contentId: message.contentId, fields: message.fields });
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
    connected: () => channel !== undefined,
    close: () => options.window.removeEventListener('message', listener),
  };
}

/**
 * A channel for a page that is its own editor (no frame, no postMessage): the overlay's edits go straight to the
 * session and the live layout, and Publish calls the session.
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
            const patch = options.session.setField(body.contentId, body.field, body.value);
            options.live?.apply(patch);
            emit({ type: 'patch', contentId: patch.contentId, fields: { ...patch.fields } });
          } catch (error) {
            emit({ type: 'error', code: 'BAD_INPUT', message: errorText(error) });
          }
          break;
        }
        case 'publish-request':
          options.session.publish().then(
            (results) => {
              if (results.every((r) => r.status === 'PUBLISHED')) options.live?.commit();
              emit({ type: 'published', results });
            },
            (error: unknown) => emit({ type: 'error', code: 'WRITE_FAILED', message: errorText(error) }),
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
  };
}
