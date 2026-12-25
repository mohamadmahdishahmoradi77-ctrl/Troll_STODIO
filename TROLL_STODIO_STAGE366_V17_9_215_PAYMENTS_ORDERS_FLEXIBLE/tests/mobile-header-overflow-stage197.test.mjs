import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('main index has narrow-screen safeguards for header actions', async () => {
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /@media\s*\(max-width:\s*720px\)\s*\{\s*\.site-header\s+\.header-actions\s*\{\s*gap:\s*6px\s*!important\s*;?\s*\}\s*\}/);
  assert.match(html, /@media\s*\(max-width:\s*340px\)\s*\{\s*\.site-header\s+#searchToggle\s*\{\s*display:\s*none\s*;?\s*\}\s*\}/);
  assert.match(html, /id="searchToggle"/);
});
