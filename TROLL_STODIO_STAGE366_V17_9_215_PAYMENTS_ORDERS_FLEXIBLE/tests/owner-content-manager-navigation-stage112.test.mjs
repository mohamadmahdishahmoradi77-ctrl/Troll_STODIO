import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const owner = readFileSync(new URL('../owner.html', import.meta.url), 'utf8');
const admin = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');

test('owner console provides a direct path to the standalone content manager', () => {
  assert.match(owner, /href="admin\.html"[^>]*>Content manager<\/a>/);
});

test('content manager exposes return navigation only after owner role is verified', () => {
  assert.match(admin, /<a\b(?=[^>]*id="ownerConsoleLink")(?=[^>]*href="owner\.html")(?=[^>]*hidden)[^>]*>/);
  assert.match(admin, /if\(user\.role==='owner'\)\{permissions=new Set\(\[[^\]]*\]\);\$\('#ownerConsoleLink'\)\.hidden=false;\}/);
});
