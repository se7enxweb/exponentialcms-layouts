import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { defineLiveEditElement, envelope, type EditorMessage, type LiveEditChannel, type LiveEditElement, type LiveEditElementOptions, type OverlayWindow, type PageMessageBody } from '../src/edit/index.js';

const PAGE = `<!doctype html><html><body>
  <div data-exp-layout="29">
    <div data-exp-zone="main" data-exp-owner="29">
      <div data-exp-block="11" data-exp-definition="list" data-exp-owner="29">
        <a href="/news/hello-world"><h2 id="t51" data-exp-content="51" data-exp-field="title" data-exp-inline="text" data-exp-format="raw">Hello world</h2></a>
        <p id="i51" data-exp-content="51" data-exp-field="intro">Rich text</p>
        <p id="r51" data-exp-content="51" data-exp-field="intro" data-exp-inline="text" data-exp-format="text" data-exp-multiline="true">Rich</p>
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
  window: OverlayWindow & { document: Document; Event: typeof Event };
  document: Document;
}

type FakeChannel = LiveEditChannel & {
  sent: PageMessageBody[];
  editingLog: ({ contentId: number; field: string } | null)[];
  restored: [number, string, string][];
  emit: (m: EditorMessage) => void;
  connected: boolean;
};

function fakeChannel(): FakeChannel {
  const listeners = new Set<(m: EditorMessage) => void>();
  const channel: FakeChannel = {
    sent: [],
    editingLog: [],
    restored: [],
    connected: true,
    send(message) {
      if (!channel.connected) return false;
      channel.sent.push(message);
      return true;
    },
    listen(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    editing(target) {
      channel.editingLog.push(target);
    },
    restore(contentId, field, value) {
      channel.restored.push([contentId, field, value]);
    },
    emit(m) {
      for (const l of listeners) l(m);
    },
  };
  return channel;
}

function setup(options?: LiveEditElementOptions): { dom: Dom; overlay: LiveEditElement; channel: FakeChannel; click: (id: string) => Event; byId: (id: string) => HTMLElement } {
  const dom = parseHTML(PAGE) as unknown as Dom;
  defineLiveEditElement(dom.window, options);
  const overlay = dom.document.createElement(options?.tagName ?? 'exp-live-edit') as LiveEditElement;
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
  const event = new dom.window.Event('keydown', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'key', { value: name });
  Object.defineProperty(event, 'shiftKey', { value: false });
  el.dispatchEvent(event);
}

function paste(dom: Dom, el: HTMLElement, data: Record<string, string>): Event {
  const event = new dom.window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: (type: string) => data[type] ?? '' } });
  el.dispatchEvent(event);
  return event;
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

test('a click on an inline text field selects it, edits it in place, tells the channel, and every change goes out with its format', () => {
  const { dom, channel, click, byId } = setup({ plaintextOnly: true });
  const event = click('t51');
  assert.equal(event.defaultPrevented, true, 'the link around it is not followed');
  const title = byId('t51');
  assert.equal(title.getAttribute('contenteditable'), 'plaintext-only');
  assert.deepEqual(channel.editingLog, [{ contentId: 51, field: 'title' }]);
  assert.deepEqual(channel.sent[0], { type: 'select', target: { contentId: 51, field: 'title', blockId: 11, layoutId: 29 } });
  title.textContent = 'Hello <b>world</b>';
  title.dispatchEvent(new dom.window.Event('input'));
  assert.deepEqual(channel.sent[1], { type: 'field-input', contentId: 51, field: 'title', value: 'Hello <b>world</b>', format: 'RAW' });
  key(dom, title, 'Enter');
  assert.equal(title.getAttribute('contenteditable'), null, 'Enter ends a one-line edit');
  assert.deepEqual(channel.editingLog.at(-1), null);
  title.dispatchEvent(new dom.window.Event('input'));
  assert.equal(channel.sent.length, 2, 'no input after the edit ended');
});

test('a rich text field goes out as TEXT; Enter adds a line there', () => {
  const { dom, channel, click, byId } = setup({ plaintextOnly: true });
  click('r51');
  const rich = byId('r51');
  rich.textContent = 'One';
  rich.dispatchEvent(new dom.window.Event('input'));
  assert.deepEqual(channel.sent.at(-1), { type: 'field-input', contentId: 51, field: 'intro', value: 'One', format: 'TEXT' });
  key(dom, rich, 'Enter');
  assert.equal(rich.getAttribute('contenteditable'), 'plaintext-only', 'still editing');
});

test('without plaintext-only the field is contenteditable="true", and a paste inserts plain text only', () => {
  const { dom, channel, click, byId } = setup({ plaintextOnly: false });
  click('t51');
  const title = byId('t51');
  assert.equal(title.getAttribute('contenteditable'), 'true');
  const event = paste(dom, title, { 'text/plain': ' <img src=x onerror=alert(1)>', 'text/html': '<img src=x onerror=alert(1)>' });
  assert.equal(event.defaultPrevented, true);
  assert.equal(title.querySelector('img'), null);
  assert.equal(title.textContent, 'Hello world <img src=x onerror=alert(1)>');
  assert.deepEqual(channel.sent.at(-1), { type: 'field-input', contentId: 51, field: 'title', value: 'Hello world <img src=x onerror=alert(1)>', format: 'RAW' });
  const drop = new dom.window.Event('drop', { cancelable: true });
  title.dispatchEvent(drop);
  assert.equal(drop.defaultPrevented, true, 'nothing is dropped in');
});

test('Escape on a field never edited before restores it on the page and drops it from the session', () => {
  const { dom, channel, click, byId } = setup();
  click('t51');
  const title = byId('t51');
  title.textContent = 'Typo';
  title.dispatchEvent(new dom.window.Event('input'));
  key(dom, title, 'Escape');
  assert.equal(title.textContent, 'Hello world');
  assert.deepEqual(channel.restored, [[51, 'title', 'Hello world']]);
  assert.deepEqual(channel.sent.at(-1), { type: 'field-revert', contentId: 51, field: 'title' });
  assert.equal(title.getAttribute('contenteditable'), null);
});

test('Escape on a field edited in an earlier edit goes back to that value', () => {
  const { dom, channel, click, byId } = setup();
  click('t51');
  const title = byId('t51');
  title.textContent = 'First';
  title.dispatchEvent(new dom.window.Event('input'));
  key(dom, title, 'Enter');
  click('t51');
  title.textContent = 'Second';
  title.dispatchEvent(new dom.window.Event('input'));
  key(dom, title, 'Escape');
  assert.equal(title.textContent, 'First');
  assert.deepEqual(channel.sent.at(-1), { type: 'field-input', contentId: 51, field: 'title', value: 'First', format: 'RAW' });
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
  assert.deepEqual(channel.editingLog, []);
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
  channel.emit(envelope('abcdefgh12345678', { type: 'error', code: 'PUBLISH_FROM_PAGE_OFF', message: 'Publish from the page is off' }) as EditorMessage);
  assert.equal(overlay.statusText, 'Error: Publish from the page is off');
  discard?.click();
  assert.deepEqual(channel.sent.at(-1), { type: 'discard-request' });
  channel.connected = false;
  publish?.click();
  assert.equal(overlay.statusText, 'Not connected to the editor');
  overlay.channel = null;
  publish?.click();
  assert.equal(overlay.statusText, 'Not connected to the editor');
});

test('removing the overlay stops it: clicks no longer edit, and a running edit ends', () => {
  const { overlay, channel, click, byId } = setup({ tagName: 'exp-live-edit-x' });
  click('t51');
  overlay.remove();
  assert.equal(byId('t51').getAttribute('contenteditable'), null);
  assert.deepEqual(channel.editingLog.at(-1), null);
  const sent = channel.sent.length;
  click('t51');
  assert.equal(byId('t51').getAttribute('contenteditable'), null);
  assert.equal(channel.sent.length, sent);
});
