/**
 * @exponentialcms/layouts/edit: live edit of a page built with Exponential Layouts. The overlay in the page sends
 * field edits to the editor window over postMessage (exact origins both ways), the editor writes them as drafts and
 * sends patches back, the page re-renders without a reload, and the Publish button publishes.
 *
 *   // editor window
 *   const session = createEditSession({ writer });
 *   const bridge = createEditorBridge({ window, frame: () => iframe.contentWindow, pageOrigin, session });
 *   // page in the frame
 *   const bridge = createPageBridge({ window, parent: window.parent, editorOrigin, live });
 *   defineLiveEditElement(window);
 */

export { checkOrigin, envelope, FIELD_FORMATS, MAX_FIELDS, MAX_STRING, newChannel, parseEditorMessage, parsePageMessage, PROTOCOL } from './protocol.js';
export type { DraftState, FieldFormat, EditorMessage, EditorMessageBody, EditTarget, PageMessage, PageMessageBody } from './protocol.js';
export { createEditorBridge, createLocalChannel, createPageBridge } from './bridge.js';
export type { EditorBridge, EditorBridgeOptions, ListenTarget, LiveEditChannel, MessageEventLike, PageBridge, PageBridgeOptions, PostTarget } from './bridge.js';
export { ConcurrentEditError, createEditSession, PublishError } from './session.js';
export { editableFields, NOT_FIELDS } from './fields.js';
export type { EditableFields } from './fields.js';
export type { DraftWriter, EditSession, EditSessionOptions, PendingField } from './session.js';
export { defineLiveEditElement } from './overlay.js';
export type { LiveEditElement, LiveEditElementOptions, OverlayWindow } from './overlay.js';
export { detectKernelPieces, KERNEL_PIECES, KernelPieceMissingError, requireKernelPiece } from './kernel.js';
export type { KernelPieceName, KernelPieces } from './kernel.js';
