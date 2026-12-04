/**
 * The postMessage protocol of live edit (`exponential-live-edit/1`) between the editor window and the page it shows
 * in a frame: typed messages, strict parsing (an unknown type, a mistyped field, an unknown key or an oversized value
 * drops the message), and exact origins. No message type has room for a token, key or password.
 */

/** The protocol name every message carries. */
export const PROTOCOL = 'exponential-live-edit/1';

/** The longest string a message may carry (64 KiB). */
export const MAX_STRING = 65_536;
/** The most fields one patch may carry. */
export const MAX_FIELDS = 200;

const CHANNEL = /^[A-Za-z0-9_-]{8,64}$/;
const FIELD = /^[A-Za-z][A-Za-z0-9_-]{0,99}$/;
const CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
const STATUS = new Set(['PUBLISHED', 'DRAFT', 'PENDING', 'CANCELLED', 'DONE', 'TRASHED', 'DELETED']);

/** How a field value is written: RAW (the datatype's string format) or TEXT (plain text into rich text). */
export type FieldFormat = 'RAW' | 'TEXT';
/** The formats a message may name. */
export const FIELD_FORMATS: readonly FieldFormat[] = ['RAW', 'TEXT'];

/** What the user pointed at in the page. */
export interface EditTarget {
  contentId?: number;
  field?: string;
  blockId?: number;
  /** The layout that owns the block (the shared layout for a linked zone). */
  layoutId?: number;
  /** The block belongs to a shared layout and is edited there. */
  shared?: boolean;
}

/** One draft written: its content, version and status (`DRAFT`, or what a workflow made of it). */
export interface DraftState {
  contentId: number;
  version: number;
  status: string;
}

interface Envelope {
  protocol: typeof PROTOCOL;
  channel: string;
}

/** A message from the page to the editor. */
export type PageMessage = Envelope &
  (
    | { type: 'ready'; layoutId?: number }
    | { type: 'select'; target: EditTarget }
    | { type: 'field-input'; contentId: number; field: string; value: string; format?: FieldFormat }
    | { type: 'field-revert'; contentId: number; field: string }
    | { type: 'publish-request' }
    | { type: 'discard-request' }
  );

/** A message from the editor to the page. */
export type EditorMessage = Envelope &
  (
    | { type: 'hello' }
    | { type: 'patch'; contentId: number; fields: Record<string, string> }
    | { type: 'saved'; draft: DraftState }
    | { type: 'published'; results: DraftState[] }
    | { type: 'discarded' }
    | { type: 'error'; code: string; message: string }
  );

/** A page message without its envelope (what a bridge's `send()` takes). */
export type PageMessageBody = PageMessage extends infer M ? (M extends Envelope ? Omit<M, keyof Envelope> : never) : never;
/** An editor message without its envelope. */
export type EditorMessageBody = EditorMessage extends infer M ? (M extends Envelope ? Omit<M, keyof Envelope> : never) : never;

type Shape = Record<string, (value: unknown) => boolean>;

const isId = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 2_147_483_647;
const isText = (v: unknown): boolean => typeof v === 'string' && v.length <= MAX_STRING;
const isField = (v: unknown): boolean => typeof v === 'string' && FIELD.test(v);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

function exact(value: unknown, shape: Shape, optional: readonly string[] = []): boolean {
  if (!isRecord(value)) return false;
  for (const key of Object.keys(value)) if (!(key in shape)) return false;
  for (const [key, check] of Object.entries(shape)) {
    if (!(key in value)) {
      if (optional.includes(key)) continue;
      return false;
    }
    if (!check(value[key])) return false;
  }
  return true;
}

const isTarget = (v: unknown): boolean =>
  exact(v, { contentId: isId, field: isField, blockId: isId, layoutId: isId, shared: (s) => typeof s === 'boolean' }, ['contentId', 'field', 'blockId', 'layoutId', 'shared']);

const isFields = (v: unknown): boolean => {
  if (!isRecord(v)) return false;
  const entries = Object.entries(v);
  return entries.length > 0 && entries.length <= MAX_FIELDS && entries.every(([k, val]) => FIELD.test(k) && isText(val));
};

const isDraft = (v: unknown): boolean => exact(v, { contentId: isId, version: isId, status: (s) => typeof s === 'string' && STATUS.has(s) });

const base: Shape = { protocol: (v) => v === PROTOCOL, channel: (v) => typeof v === 'string' && CHANNEL.test(v), type: (v) => typeof v === 'string' };

const PAGE_SHAPES: Record<PageMessage['type'], { shape: Shape; optional?: string[] }> = {
  ready: { shape: { layoutId: isId }, optional: ['layoutId'] },
  select: { shape: { target: isTarget } },
  'field-input': { shape: { contentId: isId, field: isField, value: isText, format: (v) => typeof v === 'string' && (FIELD_FORMATS as readonly string[]).includes(v) }, optional: ['format'] },
  'field-revert': { shape: { contentId: isId, field: isField } },
  'publish-request': { shape: {} },
  'discard-request': { shape: {} },
};

const EDITOR_SHAPES: Record<EditorMessage['type'], { shape: Shape; optional?: string[] }> = {
  hello: { shape: {} },
  patch: { shape: { contentId: isId, fields: isFields } },
  saved: { shape: { draft: isDraft } },
  published: { shape: { results: (v) => Array.isArray(v) && v.length <= 500 && v.every(isDraft) } },
  discarded: { shape: {} },
  error: { shape: { code: (v) => typeof v === 'string' && CODE.test(v), message: (v) => typeof v === 'string' && v.length <= 2_000 } },
};

function parse<T>(data: unknown, shapes: Record<string, { shape: Shape; optional?: string[] }>): T | null {
  if (!isRecord(data) || typeof data['type'] !== 'string') return null;
  const spec = Object.prototype.hasOwnProperty.call(shapes, data['type']) ? shapes[data['type']] : undefined;
  if (!spec) return null;
  return exact(data, { ...base, ...spec.shape }, spec.optional ?? []) ? (data as T) : null;
}

/**
 * Reads a message the page sent; `null` for anything that is not exactly a page message of this protocol (unknown
 * type or key, mistyped or oversized value).
 *
 * @example
 * ```ts
 * import { parsePageMessage } from '@exponentialcms/layouts/edit';
 *
 * const message = parsePageMessage(event.data);
 * if (message?.type === 'field-input') session.setField(message.contentId, message.field, message.value);
 * ```
 */
export function parsePageMessage(data: unknown): PageMessage | null {
  return parse<PageMessage>(data, PAGE_SHAPES);
}

/**
 * Reads a message the editor sent; `null` for anything that is not exactly an editor message of this protocol.
 *
 * @example
 * ```ts
 * import { parseEditorMessage } from '@exponentialcms/layouts/edit';
 *
 * const message = parseEditorMessage(event.data);
 * if (message?.type === 'patch') live.apply(message);
 * ```
 */
export function parseEditorMessage(data: unknown): EditorMessage | null {
  return parse<EditorMessage>(data, EDITOR_SHAPES);
}

/**
 * Checks the origin of the other window and returns it: `https://host[:port]`, or `http://` for `localhost`,
 * `127.0.0.1` and `[::1]` (development). `*`, `null`, a path, a query, credentials or another scheme are refused,
 * so a message is never sent to, or accepted from, any origin but this one.
 *
 * @throws TypeError for an origin that is not exactly one.
 *
 * @example
 * ```ts
 * import { checkOrigin } from '@exponentialcms/layouts/edit';
 *
 * checkOrigin('https://www.example.com');   // 'https://www.example.com'
 * checkOrigin('*');                         // throws
 * ```
 */
export function checkOrigin(origin: string): string {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new TypeError(`live edit: "${origin}" is not an origin`);
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new TypeError(`live edit: the origin "${origin}" must be https (or http on localhost)`);
  }
  if (url.origin !== origin) throw new TypeError(`live edit: "${origin}" is not exactly an origin (scheme://host[:port], no path)`);
  return origin;
}

/**
 * A random channel id (16 bytes, base64url) for `hello`.
 *
 * @example
 * ```ts
 * import { newChannel } from '@exponentialcms/layouts/edit';
 *
 * newChannel(); // 'q2W0x...'
 * ```
 */
export function newChannel(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Wraps a body into a message of the protocol (the bridges do it for you).
 *
 * @example
 * ```ts
 * import { envelope } from '@exponentialcms/layouts/edit';
 *
 * frame.postMessage(envelope(channel, { type: 'hello' }), pageOrigin);
 * ```
 */
export function envelope<B extends object>(channel: string, body: B): B & Envelope {
  return { protocol: PROTOCOL, channel, ...body };
}
