/** The mock site, clients and fake windows the tests share. */
import { apiKey, createClient, type ExponentialClient } from '@exponentialcms/client';
import { createMockServer, exampleSite, type MockServer } from '@exponentialcms/mock';
import type { MessageEventLike } from '../src/edit/index.js';

export const BASE = 'https://www.example.com';
export const EDITOR_ORIGIN = 'https://editor.example.com';
export const WRITE_KEY = 'expk_write_layouts';

/** The example site of the mock: layouts 2 (shared header and footer), 29 (front page) and 30 (news). */
export function mock(): MockServer {
  return createMockServer({ site: exampleSite(), keys: [{ key: WRITE_KEY, scopes: ['graphql:read', 'graphql:write'] }] });
}

export function clientOf(server: MockServer, key?: string): ExponentialClient {
  return createClient({ url: BASE, fetch: server.fetch, retry: { attempts: 1 }, ...(key ? { auth: apiKey(key) } : {}) });
}

/** A posted message, as a fake window records it. */
export interface Posted {
  data: unknown;
  targetOrigin: string;
}

/**
 * A fake window: listeners for "message", and postMessage that records what is posted and delivers it (cloned, in a
 * microtask, as a browser does) only when the target origin is this window's origin, with the origin and window of
 * the sender.
 */
export class FakeWindow {
  readonly listeners = new Set<(event: MessageEventLike) => void>();
  readonly posted: Posted[] = [];
  /** The window that calls postMessage on this one (the sender of what it receives). */
  sender: FakeWindow | undefined;

  constructor(readonly origin: string) {}

  addEventListener(_type: 'message', listener: (event: MessageEventLike) => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'message', listener: (event: MessageEventLike) => void): void {
    this.listeners.delete(listener);
  }

  postMessage(data: unknown, targetOrigin: string): void {
    this.posted.push({ data, targetOrigin });
    if (targetOrigin !== this.origin) return;
    const event = { data: structuredClone(data), origin: this.sender?.origin ?? 'null', source: this.sender };
    queueMicrotask(() => {
      for (const l of [...this.listeners]) l(event);
    });
  }

  /** Delivers a message as if `from` had sent it (for forged and foreign messages). */
  receive(data: unknown, origin: string, source: unknown): void {
    for (const l of [...this.listeners]) l({ data, origin, source });
  }
}

/** An editor window and a page window in its frame. */
export function windows(pageOrigin = BASE): { editor: FakeWindow; page: FakeWindow } {
  const editor = new FakeWindow(EDITOR_ORIGIN);
  const page = new FakeWindow(pageOrigin);
  editor.sender = page;
  page.sender = editor;
  return { editor, page };
}

/** Waits until queued messages and promises have run. */
export async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Manual timers for the session's debounce. */
export function manualTimers(): { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void; run: () => void; pending: () => number } {
  const jobs = new Map<number, () => void>();
  let next = 1;
  return {
    set: (fn) => {
      const id = next++;
      jobs.set(id, fn);
      return id;
    },
    clear: (handle) => {
      jobs.delete(handle as number);
    },
    run: () => {
      const list = [...jobs.values()];
      jobs.clear();
      for (const job of list) job();
    },
    pending: () => jobs.size,
  };
}
