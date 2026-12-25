import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const page of ['index.html','account.html']) {
  const source = fs.readFileSync(path.join(root,page),'utf8');
  test(page+' does not retain the obsolete local-preview admin renderer/editor', () => {
    assert.doesNotMatch(source, /function renderAdmin\(\)\{/);
    assert.doesNotMatch(source, /function contentForm\(type,item\)\{/);
    assert.doesNotMatch(source, /Save in preview|Changes here are local to this preview/);
    assert.match(source, /renderAdmin\s*=\s*async function\s*\(/);
    assert.match(source, /contentForm\s*=\s*function\s*\(/);
    assert.match(source, /gtApi\("\/admin\/content\/"\+type|gtApi\('\/admin\/content\/'\+type/);
  });
}
