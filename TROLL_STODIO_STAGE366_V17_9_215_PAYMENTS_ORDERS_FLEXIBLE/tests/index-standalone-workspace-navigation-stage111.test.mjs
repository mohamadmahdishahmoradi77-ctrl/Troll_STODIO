import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('index routes account-only navigation to the standalone account page', () => {
  assert.match(html, /Stage 111: route account\/admin navigation to their dedicated workspaces/);
  assert.match(html, /const accountRoutes = new Set\(\['profile','library','orders','account'\]\)/);
  assert.match(html, /window\.location\.assign\('account\.html#' \+ \(signedIn \? target : 'login'\)\)/);
});

test('index routes administrator navigation to the role-appropriate standalone page', () => {
  assert.match(html, /if \(role === 'owner'\) \{\s*window\.location\.assign\('owner\.html'\)/);
  assert.match(html, /else if \(role === 'admin'\) \{\s*window\.location\.assign\('admin\.html'\)/);
  assert.match(html, /window\.location\.assign\('index\.html#login'\)/);
  assert.match(html, /event\.stopImmediatePropagation\(\)/);
});

test('legacy page markup is intentionally retained until feature coverage is verified', () => {
  for (const id of ['page-profile','page-library','page-orders','page-account','page-admin']) {
    assert.ok(html.includes(`id="${id}"`), `${id} retained as migration compatibility surface`);
  }
});
