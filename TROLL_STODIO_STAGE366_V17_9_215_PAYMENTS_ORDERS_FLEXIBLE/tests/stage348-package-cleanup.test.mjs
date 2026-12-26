import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('historical standalone HTML and handoff copies are absent from the active package', () => {
  for (const relative of [
    'STANDALONE_HTML',
    'handoff/STAGE128_STANDALONE_HTML',
    'handoff/STAGE129_STANDALONE_HTML',
    'handoff',
    'docs/developer-archive',
  ]) assert.equal(fs.existsSync(path.join(root, relative)), false, `${relative} should be archived outside the active project`);
});

test('the active package contains exactly the six supported root HTML pages', () => {
  const html = fs.readdirSync(root).filter(name => name.toLowerCase().endsWith('.html')).sort();
  assert.deepEqual(html, ['account.html', 'admin.html', 'club.html', 'index.html', 'owner.html', 'vip.html']);
});
