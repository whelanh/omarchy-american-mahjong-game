import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../tools/build.mjs';

test('index.html carries the current engine and card (run node tools/build.mjs)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(build(html) === html, 'index.html is out of date: run node tools/build.mjs');
});
