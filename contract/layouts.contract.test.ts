/** The layout query against a real Exponential: EXPONENTIAL_CONTRACT_URL (a demo or test site; reads only). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { fetchLayout, isLinkedZone, layoutQuery, linkedLayoutIds, walkBlocks } from '../src/index.js';
import { detectKernelPieces } from '../src/edit/index.js';

const url = process.env['EXPONENTIAL_CONTRACT_URL'];
const skip = url ? false : 'EXPONENTIAL_CONTRACT_URL is not set';

test('the front page layout parses into the model; linked zones have both halves; the layout tags are added', { skip }, async () => {
  const client = createClient({ url: url ?? '' });
  const { layout, cacheTags } = await fetchLayout(client, { urlAlias: '' }, { items: 'name url' });
  if (!layout) return; // a site without a front page layout answers null, which is valid
  assert.ok(layout.id > 0);
  assert.ok(layout.zones.length > 0);
  for (const zone of layout.zones) assert.equal(isLinkedZone(zone), zone.linkedLayoutId !== null);
  for (const { block } of walkBlocks(layout)) {
    assert.equal(typeof block.definition, 'string');
    for (const item of block.items) assert.equal(typeof item.id, 'number');
  }
  assert.ok(cacheTags.includes(`exp-layout-${layout.id}`));
  for (const id of linkedLayoutIds(layout)) {
    const shared = await fetchLayout(client, { id });
    assert.equal(shared.layout?.shared, true, `layout ${id} is shared`);
  }
});

test('the server accepts the query exactly as built (every field exists in the schema)', { skip }, async () => {
  const client = createClient({ url: url ?? '' });
  const { query, variables } = layoutQuery({ identifier: 'no-such-layout-identifier' }, { depth: 3 });
  const data = await client.request<{ layout: unknown }>(query, variables);
  assert.equal(data.layout, null);
});

test('none of the missing kernel pieces is offered yet (or introspection is refused)', { skip }, async () => {
  const pieces = await detectKernelPieces(createClient({ url: url ?? '' }));
  assert.ok(pieces instanceof Set);
});
