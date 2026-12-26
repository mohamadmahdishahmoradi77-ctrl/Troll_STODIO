import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const ownerPath = join(root, 'owner.html');
const owner = existsSync(ownerPath) ? readFileSync(ownerPath, 'utf8') : null;

test('owner console uses the selected GALAXY STUDIO Owner display label while retaining real session identity', { skip: !owner }, () => {
  assert.match(owner, /<title>GALAXY STUDIO Owner · Owner Console<\/title>/);
  assert.match(owner, /GALAXY STUDIO OWNER · OWNER CONTROL CENTER/);
  assert.match(owner, /GALAXY STUDIO Owner · Signed in as '\+\(user\.username\|\|user\.email\|\|'Owner'\)/);
});

test('all packaged index pages use GALAXY STUDIO as a brand descriptor, not a legal-company claim', () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : entry.name === 'index.html' ? [path] : [];
  });
  const pages = walk(root);
  assert.equal(pages.length, 1, 'Only the active root index.html is packaged; historical duplicate HTML variants were intentionally removed');
  assert.ok(pages[0].endsWith('index.html'), 'The remaining index page must be the active root index.html');
  for (const path of pages) {
    const html = readFileSync(path, 'utf8');
    assert.match(html, /GALAXY STUDIO/ , `Missing GALAXY STUDIO brand identity in ${path}`);
    assert.doesNotMatch(html, /STELLAR\s+GAME/i, `Legacy brand identity remains in ${path}`);
  }
});

const mainHtml = readFileSync(join(root, 'index.html'), 'utf8');
