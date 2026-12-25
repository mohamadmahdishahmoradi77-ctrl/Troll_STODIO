import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('Contact & Support keeps tickets as the primary support path', () => {
  assert.match(html, /ticket form is the primary contact path/);
  assert.match(html, /Create a Support Ticket/);
  assert.match(html, /continue the conversation from your account/);
});

test('Contact & Support exposes all four confirmed pack-delivery contacts', () => {
  for (const href of [
    'https://t.me/Jinx_xe',
    'https://t.me/Thanos_XX',
    'https://rubika.ir/ZYRON_X',
    'https://rubika.ir/VEXOR_XXX',
  ]) {
    assert.ok(html.includes(`href="${href}"`), `Missing contact URL: ${href}`);
  }
});

test('external pack-delivery links open safely in a new tab', () => {
  const section = html.slice(html.indexOf('contact:`'), html.indexOf('\n};', html.indexOf('contact:`')));
  assert.equal((section.match(/target="_blank"/g) || []).length, 4);
  assert.equal((section.match(/rel="noopener noreferrer"/g) || []).length, 4);
});
