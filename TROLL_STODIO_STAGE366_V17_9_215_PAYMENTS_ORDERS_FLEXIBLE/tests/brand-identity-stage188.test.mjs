import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const ownerPath = join(root, 'owner.html');
const owner = existsSync(ownerPath) ? readFileSync(ownerPath, 'utf8') : null;

test('owner console uses the selected TROLL STODIO Owner display label while retaining real session identity', { skip: !owner }, () => {
  assert.match(owner, /<title>TROLL STODIO Owner · Owner Console<\/title>/);
  assert.match(owner, /TROLL STODIO OWNER · OWNER CONTROL CENTER/);
  assert.match(owner, /TROLL STODIO Owner · Signed in as '\+\(user\.username\|\|user\.email\|\|'Owner'\)/);
});

test('all packaged index pages use TROLL STODIO as a brand descriptor, not a legal-company claim', () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : entry.name === 'index.html' ? [path] : [];
  });
  const pages = walk(root);
  assert.equal(pages.length, 1, 'Only the active root index.html is packaged; historical duplicate HTML variants were intentionally removed');
  assert.ok(pages[0].endsWith('index.html'), 'The remaining index page must be the active root index.html');
  for (const path of pages) {
    const html = readFileSync(path, 'utf8');
    assert.match(html, /TROLL STODIO/ , `Missing TROLL STODIO brand identity in ${path}`);
    assert.doesNotMatch(html, /GAME\s*TROLL/i, `Legacy brand identity remains in ${path}`);
  }
});

const mainHtml = readFileSync(join(root, 'index.html'), 'utf8');
test('Contact & Support uses branded clickable cards for all four existing external contacts', () => {
  const start = mainHtml.indexOf('contact:`');
  const end = mainHtml.indexOf("\n};", start);
  const section = mainHtml.slice(start, end);
  assert.match(section, /<h3>Other Ways to Contact Us<\/h3>/);
  assert.equal((section.match(/class="help-contact-card"/g) || []).length, 4);
  assert.equal((section.match(/target="_blank"/g) || []).length, 4);
  assert.equal((section.match(/rel="noopener noreferrer"/g) || []).length, 4);
  assert.match(section, /Create a Support Ticket/);
});
