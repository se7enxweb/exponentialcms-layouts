/**
 * The fields the editor accepts edits of: only (content, field) pairs present in the layout the editor read itself,
 * each with its write format. The page is not trusted to say what may be edited.
 */

import { walkBlocks, type Layout, type LayoutItem } from '../model.js';
import { fieldFormatOf } from '../render.js';
import type { FieldFormat } from './protocol.js';

/**
 * Keys of an item that are not fields of the content (they come from the content object or its location).
 *
 * @example
 * ```ts
 * import { NOT_FIELDS } from '@exponentialcms/layouts/edit';
 *
 * NOT_FIELDS.has('url');    // true: comes from the location, not a field
 * NOT_FIELDS.has('title');  // false
 * ```
 */
export const NOT_FIELDS: ReadonlySet<string> = new Set([
  'id', 'name', 'url', 'urlAlias', 'remoteId', 'classIdentifier', 'className', 'published', 'modified', 'language',
  'languages', 'mainLanguage', 'ownerId', 'ownerName', 'sectionId', 'location', 'mainLocation', 'locations', 'parent',
  'children', '__typename',
]);

const FIELD = /^[A-Za-z][A-Za-z0-9_-]{0,99}$/;

/**
 * The editable fields of a layout: `"<contentId>:<field>"` to its format.
 *
 * @example
 * ```ts
 * import { editableFields, type EditableFields } from '@exponentialcms/layouts/edit';
 *
 * const fields: EditableFields = editableFields(layout, { title: 'RAW', intro: 'TEXT' });
 * fields.get('51:title'); // 'RAW'
 * ```
 */
export type EditableFields = ReadonlyMap<string, FieldFormat>;

/**
 * The editable fields of the items of a layout: every key of an item that is a field (not `id`, `name`, `url` ...)
 * with a value a text edit can write (a string or number: `RAW`; a rich text value with `text`, `html` or `xml`:
 * `TEXT`). With `fields`, only those identifiers, with the formats given (a field that is `null` on the item is then
 * editable too).
 *
 * @example
 * ```ts
 * import { editableFields } from '@exponentialcms/layouts/edit';
 *
 * editableFields(layout);                                        // Map { '51:title' => 'RAW', '51:intro' => 'TEXT', ... }
 * editableFields(layout, { title: 'RAW', intro: 'TEXT' });       // only these two
 * ```
 */
export function editableFields<TItem extends LayoutItem>(layout: Layout<TItem>, fields?: Readonly<Record<string, FieldFormat>>): EditableFields {
  const out = new Map<string, FieldFormat>();
  for (const { block } of walkBlocks(layout)) {
    for (const item of block.items) {
      if (fields) {
        for (const [field, format] of Object.entries(fields)) {
          if (FIELD.test(field) && !NOT_FIELDS.has(field) && field in item) out.set(`${item.id}:${field}`, format);
        }
        continue;
      }
      for (const [field, value] of Object.entries(item)) {
        if (!FIELD.test(field) || NOT_FIELDS.has(field)) continue;
        const format = fieldFormatOf(value);
        if (format) out.set(`${item.id}:${field}`, format === 'text' ? 'TEXT' : 'RAW');
      }
    }
  }
  return out;
}
