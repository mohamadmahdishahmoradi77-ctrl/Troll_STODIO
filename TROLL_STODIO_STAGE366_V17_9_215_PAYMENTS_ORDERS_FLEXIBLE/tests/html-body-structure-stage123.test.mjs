import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pages = ['index.html','account.html','admin.html','owner.html'];


test('index scripts all precede the closing body tag', () => {
  const s = fs.readFileSync(path.join(root,'index.html'),'utf8').toLowerCase();
  assert.ok(s.lastIndexOf('<script') < s.indexOf('</body>'), 'no script tag may appear after </body>');
  assert.ok(s.lastIndexOf('</script>') < s.indexOf('</body>'), 'all scripts must close before </body>');
});
