import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '..');

for (const file of ['index.html', 'account.html', 'admin.html', 'owner.html']) {
  test(`${file} has one closing html tag at end of document`, () => {
    const html = readFileSync(resolve(projectRoot, file), 'utf8');
    const closingTags = html.match(/<\/html\s*>/gi) ?? [];
    assert.equal(closingTags.length, 1, 'document should contain exactly one closing html tag');
    assert.match(html, /<\/html\s*>\s*$/i, 'closing html tag should be the final markup');
  });
}
