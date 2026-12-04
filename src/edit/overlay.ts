/**
 * The click-to-edit overlay: a framework-free custom element (`<exp-live-edit>`) for the page. It reads the
 * `data-exp-*` attributes the renderers write in edit mode, outlines what can be edited, edits plain-text fields in
 * place, and sends what changed through its channel (the page bridge, or a local channel). It holds no credentials.
 */

import type { EditorMessage, EditTarget } from './protocol.js';
import { MAX_STRING } from './protocol.js';
import type { LiveEditChannel } from './bridge.js';

/** The parts of a window the overlay needs (a real `window`, or a DOM of tests). */
export interface OverlayWindow {
  HTMLElement: typeof HTMLElement;
  customElements: CustomElementRegistry;
}

/** The overlay element. */
export interface LiveEditElement extends HTMLElement {
  /** Where edits go; set it before or after the element is in the page. */
  channel: LiveEditChannel | null;
  /** The text of the status line (for tests and for screen readers: it is a live region). */
  readonly statusText: string;
}

const STYLE = `
:host { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; font: 14px/1.4 system-ui, sans-serif; }
.bar { display: flex; gap: 8px; align-items: center; padding: 8px 12px; border-radius: 8px; background: #1f2933; color: #f5f7fa; box-shadow: 0 2px 12px rgb(0 0 0 / 30%); }
button { font: inherit; padding: 4px 12px; border-radius: 6px; border: 1px solid #9aa5b1; background: transparent; color: inherit; cursor: pointer; }
button.publish { background: #f5f7fa; color: #1f2933; }
button:focus-visible { outline: 2px solid #7cc4fa; outline-offset: 2px; }
.status { min-width: 8em; }
`;

function numberAttribute(el: Element, name: string): number | undefined {
  const value = el.getAttribute(name);
  if (value === null || !/^[1-9][0-9]{0,9}$/.test(value)) return undefined;
  const n = Number(value);
  return n <= 2_147_483_647 ? n : undefined;
}

/** The edit target of an element of the page, from its `data-exp-*` attributes and those of its block. */
function targetOf(el: Element): EditTarget {
  const target: EditTarget = {};
  const field = el.closest('[data-exp-field]');
  if (field) {
    const contentId = numberAttribute(field, 'data-exp-content');
    const name = field.getAttribute('data-exp-field');
    if (contentId !== undefined && name !== null && /^[A-Za-z][A-Za-z0-9_-]{0,99}$/.test(name)) {
      target.contentId = contentId;
      target.field = name;
    }
  }
  const block = el.closest('[data-exp-block]');
  if (block) {
    const blockId = numberAttribute(block, 'data-exp-block');
    const layoutId = numberAttribute(block, 'data-exp-owner');
    if (blockId !== undefined) target.blockId = blockId;
    if (layoutId !== undefined) target.layoutId = layoutId;
    if (block.getAttribute('data-exp-shared') === 'true') target.shared = true;
  }
  return target;
}

function statusOf(message: EditorMessage): string | undefined {
  switch (message.type) {
    case 'saved':
      return message.draft.status === 'DRAFT' ? `Draft saved (version ${message.draft.version})` : `Saved: ${message.draft.status}`;
    case 'published': {
      const held = message.results.filter((r) => r.status !== 'PUBLISHED').length;
      if (message.results.length === 0) return 'Nothing to publish';
      return held === 0 ? 'Published' : `Published, ${held} waiting for approval`;
    }
    case 'discarded':
      return 'Changes discarded';
    case 'error':
      return `Error: ${message.message}`;
    default:
      return undefined;
  }
}

/**
 * Defines the overlay element (`<exp-live-edit>` by default) in a window and returns its class; defining twice is
 * harmless. Put one element in the page in edit mode and give it a channel. A click on a field with
 * `data-exp-inline="text"` edits it in place (`contenteditable="plaintext-only"`, read as `textContent`): every
 * change goes to the editor as `field-input`, Enter ends a one-line edit, Escape restores the text it had. A click
 * on any other marked element sends `select`. Blocks of a shared layout are never edited in place. The toolbar has
 * the Publish and Discard buttons; nothing is published by editing.
 *
 * @example
 * ```ts
 * import { createPageBridge, defineLiveEditElement } from '@exponentialcms/layouts/edit';
 *
 * defineLiveEditElement(window);
 * const overlay = document.createElement('exp-live-edit') as LiveEditElement;
 * overlay.channel = createPageBridge({ window, parent: window.parent, editorOrigin, live });
 * document.body.append(overlay);
 * ```
 */
export function defineLiveEditElement(win: OverlayWindow, tagName = 'exp-live-edit'): CustomElementConstructor {
  if (!/^[a-z][a-z0-9]*-[a-z0-9-]*$/.test(tagName)) throw new TypeError(`"${tagName}" is not a custom element name`);
  const existing = win.customElements.get(tagName);
  if (existing) return existing;

  class ExpLiveEdit extends win.HTMLElement implements LiveEditElement {
    #channel: LiveEditChannel | null = null;
    #stopListening: (() => void) | undefined;
    #status: HTMLElement | undefined;
    #editing: { el: HTMLElement; original: string; contentId: number; field: string } | undefined;
    readonly #onClick = (event: Event): void => this.#click(event);
    readonly #onInput = (): void => this.#input();
    readonly #onKey = (event: Event): void => this.#key(event as KeyboardEvent);
    readonly #onBlur = (): void => this.#finish();

    get channel(): LiveEditChannel | null {
      return this.#channel;
    }

    set channel(channel: LiveEditChannel | null) {
      this.#stopListening?.();
      this.#channel = channel;
      this.#stopListening = channel?.listen((message) => {
        const text = statusOf(message);
        if (text !== undefined) this.#setStatus(text);
      });
    }

    get statusText(): string {
      return this.#status?.textContent ?? '';
    }

    connectedCallback(): void {
      if (!this.shadowRoot) {
        const root = this.attachShadow({ mode: 'open' });
        const doc = this.ownerDocument;
        const style = doc.createElement('style');
        style.textContent = STYLE;
        const bar = doc.createElement('div');
        bar.className = 'bar';
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Live edit');
        const status = doc.createElement('span');
        status.className = 'status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        status.textContent = 'Click a text to edit it';
        const discard = doc.createElement('button');
        discard.type = 'button';
        discard.className = 'discard';
        discard.textContent = 'Discard';
        discard.addEventListener('click', () => this.#request('discard-request'));
        const publish = doc.createElement('button');
        publish.type = 'button';
        publish.className = 'publish';
        publish.textContent = 'Publish';
        publish.addEventListener('click', () => this.#request('publish-request'));
        bar.append(status, discard, publish);
        root.append(style, bar);
        this.#status = status;
      }
      this.ownerDocument.addEventListener('click', this.#onClick, true);
    }

    disconnectedCallback(): void {
      this.#finish();
      this.ownerDocument.removeEventListener('click', this.#onClick, true);
    }

    #setStatus(text: string): void {
      if (this.#status) this.#status.textContent = text;
    }

    #request(type: 'publish-request' | 'discard-request'): void {
      this.#finish();
      if (!this.#channel?.send({ type })) {
        this.#setStatus('Not connected to the editor');
        return;
      }
      this.#setStatus(type === 'publish-request' ? 'Publishing...' : 'Discarding...');
    }

    #click(event: Event): void {
      const origin = event.target;
      if (!(origin instanceof win.HTMLElement) || this.contains(origin)) return;
      const marked = origin.closest('[data-exp-field], [data-exp-block]');
      if (!marked) return;
      const target = targetOf(origin);
      this.#channel?.send({ type: 'select', target });
      const field = origin.closest('[data-exp-field]');
      if (!(field instanceof win.HTMLElement) || target.contentId === undefined || target.field === undefined) return;
      event.preventDefault();
      if (target.shared) {
        this.#setStatus('This block belongs to a shared layout: edit it there');
        return;
      }
      if (field.getAttribute('data-exp-inline') !== 'text' || this.#editing?.el === field) return;
      this.#finish();
      this.#editing = { el: field, original: field.textContent ?? '', contentId: target.contentId, field: target.field };
      field.setAttribute('contenteditable', 'plaintext-only');
      field.setAttribute('data-exp-editing', 'true');
      field.addEventListener('input', this.#onInput);
      field.addEventListener('keydown', this.#onKey);
      field.addEventListener('blur', this.#onBlur);
      field.focus();
    }

    #input(): void {
      const editing = this.#editing;
      if (!editing) return;
      const value = (editing.el.textContent ?? '').slice(0, MAX_STRING);
      if (!this.#channel?.send({ type: 'field-input', contentId: editing.contentId, field: editing.field, value })) this.#setStatus('Not connected to the editor');
    }

    #key(event: KeyboardEvent): void {
      const editing = this.#editing;
      if (!editing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if ((editing.el.textContent ?? '') !== editing.original) {
          editing.el.textContent = editing.original;
          this.#input();
        }
        this.#finish();
      } else if (event.key === 'Enter' && !event.shiftKey && editing.el.getAttribute('data-exp-multiline') !== 'true') {
        event.preventDefault();
        this.#finish();
      }
    }

    #finish(): void {
      const editing = this.#editing;
      if (!editing) return;
      this.#editing = undefined;
      editing.el.removeAttribute('contenteditable');
      editing.el.removeAttribute('data-exp-editing');
      editing.el.removeEventListener('input', this.#onInput);
      editing.el.removeEventListener('keydown', this.#onKey);
      editing.el.removeEventListener('blur', this.#onBlur);
    }
  }

  win.customElements.define(tagName, ExpLiveEdit);
  return ExpLiveEdit;
}
