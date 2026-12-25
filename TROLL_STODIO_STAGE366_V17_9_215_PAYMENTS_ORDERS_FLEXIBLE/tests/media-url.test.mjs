import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMediaUrl } from '../media-url.js';

test('media URL validator accepts safe upload paths and HTTP(S) links', () => {
  assert.equal(validateMediaUrl('/uploads/8f5d-image.webp'), '/uploads/8f5d-image.webp');
  assert.equal(validateMediaUrl('/uploads/8f5d-image.webp?v=2'), '/uploads/8f5d-image.webp?v=2');
  assert.equal(validateMediaUrl('https://example.com/game.zip'), 'https://example.com/game.zip');
  assert.equal(validateMediaUrl('http://example.com/game.zip'), 'http://example.com/game.zip');
  assert.equal(validateMediaUrl(''), '');
});

test('media URL validator rejects traversal, protocol-relative paths, credentials and unsafe schemes', () => {
  for (const value of [
    '/uploads/../server.js', '/uploads/..%2fserver.js', '/uploads/%2e%2e%2fserver.js',
    '//evil.example/file', 'javascript:alert(1)', 'file:///etc/passwd',
    'https://user:pass@example.com/file', 'https://@example.com/file',
    '/uploads/image.webp\nX-Injected: yes'
  ]) assert.equal(validateMediaUrl(value), null, `should reject ${JSON.stringify(value)}`);
});
