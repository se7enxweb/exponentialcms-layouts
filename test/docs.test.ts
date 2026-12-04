import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as core from '../src/index.js';
import * as react from '../src/react.js';
import * as vue from '../src/vue.js';
import * as svelte from '../src/svelte.js';
import * as astro from '../src/astro.js';
import * as edit from '../src/edit/index.js';

const exported = new Set([core, react, vue, svelte, astro, edit].flatMap((m) => Object.keys(m)));

/** The names in the first column of the README's API table and in the package shape of design.md. */
function namesIn(text: string): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(/`([A-Za-z][A-Za-z0-9]*)(?:\(|`)/g)) {
    const name = match[1] as string;
    if (/^[a-z]/.test(name) || /^[A-Z][a-z]/.test(name) || /^[A-Z_]+$/.test(name)) names.add(name);
  }
  return [...names];
}

test('every export the README\'s API table names exists', async () => {
  const readme = await readFile('README.md', 'utf8');
  const table = readme.slice(readme.indexOf('## API'), readme.indexOf('## What works today'));
  const rows = table.split('\n').filter((l) => l.startsWith('| `') || l.startsWith('| ./')).map((l) => l.split(' | ')[0] ?? '');
  const missing = namesIn(rows.join('\n')).filter((n) => !exported.has(n) && !['react', 'vue', 'svelte', 'astro', 'edit'].includes(n));
  assert.deepEqual(missing, []);
});

test('every function the package shape of design.md names exists', async () => {
  const design = await readFile('docs/design.md', 'utf8');
  const shape = design.slice(design.indexOf('## 3. Package shape'), design.indexOf('## 4.'));
  const missing = namesIn(shape).filter((n) => !exported.has(n) && !['react', 'vue', 'svelte', 'astro', 'edit', 'Layout', 'LayoutZone', 'LayoutBlock'].includes(n));
  assert.deepEqual(missing, []);
});
