import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { defineLiveEditElement, envelope, type EditorMessage, type LiveEditChannel, type LiveEditElement, type OverlayWindow, type PageMessageBody } from '../src/edit/index.js';

const PAGE = `<!doctype html><html><body>
  <div data-exp-layout="29">
    <div data-exp-zone="main" data-exp-owner="29">
      <div data-exp-block="11" data-exp-definition="list" data-exp-owner="29">
        <a href="/news/hello-world"><h2 id="t51" data-exp-content="51" data-exp-field="title" data-exp-inline="text">Hello world</h2></a>
        <p id="i51" data-exp-content="51" data-exp-field="intro">Rich text</p>
        <span id="plain">Not marked</span>
      </div>
    </div>
    <div data-exp-zone="header" data-exp-owner="2" data-exp-shared="true">
      <div data-exp-block="1" data-exp-definition="list" data-exp-owner="2" data-exp-shared="true">
        <h3 id="shared" data-exp-content="60" data-exp-field="title" data-exp-inline="text">News</h3>
      </div>
    </div>
    <div data-exp-block="12" data-exp-owner="29"><h2 id="forged" data-exp-content="1e3" data-exp-field="title" data-exp-inline="text">x</h2></div>
  </div>
</body></html>`;

interface Dom {
  window: OverlayWindow & { document: Document; Event: typeof Event; KeyboardEvent?: typeof KeyboardEvent };
  document: Document;
}

function fakeChannel(): LiveEditChannel & { sent: PageMessageBody[]; emit: (m: EditorMessage) => void; connected: boolean } {
  const listeners = new Set<(m: EditorMessage) => void>();
  const channel = {
    sent: [] as PageMessageBody[],
    connected: true,
    send(message: PageMessageBody): boolean {
      if (!channel.connected) return false;
      channel.sent.push(message);
      return true;
    },
    listen(l: (m: EditorMessage) => void): () => void {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    emit(m: EditorMessage): void {
      for (const l of listeners) l(m);
    },
  };
  return channel;
}

function setup(): { dom: Dom; overlay: LiveEditElement; channel: ReturnType<typeof fakeChannel>; click: (id: string) => Event; byId: (id: string) => HTMLElement } {
  const dom = parseHTML(PAGE) as unknown as Dom;
  defineLiveEditElement(dom.window);
  const overlay = dom.document.createElement('exp-live-edit') as LiveEditElement;
  const channel = fakeChannel();
  overlay.channel = channel;
  dom.document.body.append(overlay);
  const byId = (id: string): HTMLElement => {
    const el = dom.document.getElementById(id);
    assert.ok(el);
    return el as HTMLElement;
  };
  const click = (id: string): Event => {
    const event = new dom.window.Event('click', { bubbles: true, cancelable: true });
    byId(id).dispatchEvent(event);
    return event;
  };
  return { dom, overlay, channel, click, byId };
}

function key(dom: Dom, el: HTMLElement, name: string): void {
  const event = new dom.window.Event('keydown', { bubbles: true, cancelable: true }) as Event & { key: string; shiftKey: boolean };
  Object.defineProperty(event, 'key', { value: name });
  Object.defineProperty(event, 'shiftKey', { value: false });
  el.dispatchEvent(event);
}

test('the overlay: defined once, a toolbar with Publish and Discard in its shadow root, a status line', () => {
  const { dom, overlay } = setup();
  assert.equal(defineLiveEditElement(dom.window), dom.window.customElements.get('exp-live-edit'));
  assert.throws(() => defineLiveEditElement(dom.window, 'nodash'), TypeError);
  const root = overlay.shadowRoot;
  assert.ok(root);
  const buttons = [...root.querySelectorAll('button')].map((b) => b.textContent);
  assert.deepEqual(buttons, ['Discard', 'Publish']);
  assert.equal(overlay.statusText, 'Click a text to edit it');
});

test('a click on an inline text field selects it, edits it in place (plain text), and every change goes out as field-input', () => {
  const { dom, channel, click, byId } = setup();
  const event = click('t51');
  assert.equal(event.defaultPrevented, true, 'the link around it is not followed');
  const title = byId('t51');
  assert.equal(title.getAttribute('contenteditable'), 'plaintext-only');
  assert.deepEqual(channel.sent[0], { type: 'select', target: { contentId: 51, field: 'title', blockId: 11, layoutId: 29 } });
  title.textContent = 'Hello <b>world</b>';
  title.dispatchEvent(new dom.window.Event('input'));
  assert.deepEqual(channel.sent[1], { type: 'field-input', contentId: 51, field: 'title', value: 'Hello <b>world</b>' });
  key(dom, title, 'Enter');
  assert.equal(title.getAttribute('contenteditable'), null, 'Enter ends a one-line edit');
  title.dispatchEvent(new dom.window.Event('input'));
  assert.equal(channel.sent.length, 2, 'no input after the edit ended');
});

test('Escape restores the text the field had and sends it once more', () => {
  const { dom, channel, click, byId } = setup();
  click('t51');
  const title = byId('t51');
  title.textContent = 'Typo';
  title.dispatchEvent(new dom.window.Event('input'));
  key(dom, title, 'Escape');
  assert.equal(title.textContent, 'Hello world');
  assert.deepEqual(channel.sent.at(-1), { type: 'field-input', contentId: 51, field: 'title', value: 'Hello world' });
  assert.equal(title.getAttribute('contenteditable'), null);
});

test('a field without inline editing, a shared block, a forged id and an unmarked element are not edited in place', () => {
  const { channel, click, byId, overlay } = setup();
  click('i51');
  assert.equal(byId('i51').getAttribute('contenteditable'), null);
  assert.deepEqual(channel.sent.at(-1), { type: 'select', target: { contentId: 51, field: 'intro', blockId: 11, layoutId: 29 } });
  click('shared');
  assert.equal(byId('shared').getAttribute('contenteditable'), null);
  assert.deepEqual(channel.sent.at(-1), { type: 'select', target: { contentId: 60, field: 'title', blockId: 1, layoutId: 2, shared: true } });
  assert.match(overlay.statusText, /shared layout/);
  click('forged');
  assert.equal(byId('forged').getAttribute('contenteditable'), null);
  assert.deepEqual(channel.sent.at(-1), { type: 'select', target: { blockId: 12, layoutId: 29 } });
  const before = channel.sent.length;
  click('plain');
  assert.equal(channel.sent.length, before + 1, 'a click inside a block selects the block');
});

test('Publish and Discard ask the editor; the status follows the editor\'s answers; without an editor it says so', () => {
  const { overlay, channel } = setup();
  const [discard, publish] = [...(overlay.shadowRoot?.querySelectorAll('button') ?? [])];
  publish?.click();
  assert.deepEqual(channel.sent.at(-1), { type: 'publish-request' });
  assert.equal(overlay.statusText, 'Publishing...');
  channel.emit(envelope('abcdefgh12345678', { type: 'saved', draft: { contentId: 51, version: 3, status: 'DRAFT' } }) as EditorMessage);
  assert.equal(overlay.statusText, 'Draft saved (version 3)');
  channel.emit(envelope('abcdefgh12345678', { type: 'published', results: [{ contentId: 51, version: 3, status: 'PUBLISHED' }, { contentId: 52, version: 2, status: 'PENDING' }] }) as EditorMessage);
  assert.equal(overlay.statusText, 'Published, 1 waiting for approval');
  channel.emit(envelope('abcdefgh12345678', { type: 'error', code: 'WRITE_FAILED', message: 'Not allowed' }) as EditorMessage);
  assert.equal(overlay.statusText, 'Error: Not allowed');
  discard?.click();
  assert.deepEqual(channel.sent.at(-1), { type: 'discard-request' });
  channel.connected = false;
  publish?.click();
  assert.equal(overlay.statusText, 'Not connected to the editor');
  overlay.channel = null;
  publish?.click();
  assert.equal(overlay.statusText, 'Not connected to the editor');
});

test('removing the overlay stops it: clicks no longer edit', () => {
  const { overlay, channel, click, byId } = setup();
  overlay.remove();
  click('t51');
  assert.equal(byId('t51').getAttribute('contenteditable'), null);
  assert.equal(channel.sent.length, 0);
});
