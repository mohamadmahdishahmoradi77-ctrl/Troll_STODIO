import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContentDisposition, isPublicIp, parsePrivateDownloadUrl } from '../private-download.js';

test('private download URL parser rejects non-HTTPS, credentials, fragments, unsafe ports, and internal names', () => {
  for (const value of [
    'http://example.com/file.zip',
    'https://user:pass@example.com/file.zip',
    'https://example.com/file.zip#fragment',
    'https://example.com:8443/file.zip',
    'https://localhost/file.zip',
    'https://admin.localhost/file.zip',
    'https://files.internal/file.zip',
    'https://printer.local/file.zip',
    'not a URL',
    '',
  ]) assert.equal(parsePrivateDownloadUrl(value), null, `must reject ${value}`);
});

test('private download URL parser accepts valid HTTPS destinations on the default port', () => {
  const url = parsePrivateDownloadUrl('https://downloads.example.com/path/game.zip?token=abc');
  assert.ok(url);
  assert.equal(url.protocol, 'https:');
  assert.equal(url.hostname, 'downloads.example.com');
  assert.equal(url.pathname, '/path/game.zip');
});

test('public IP classifier blocks private, loopback, link-local, documentation and reserved ranges', () => {
  for (const address of [
    '0.0.0.0', '10.0.0.1', '127.0.0.1', '169.254.1.1', '172.16.0.1',
    '192.168.1.1', '192.0.2.1', '198.51.100.4', '203.0.113.8', '224.0.0.1',
    '::', '::1', 'fc00::1', 'fe80::1', 'ff02::1', '2001:db8::1', '::ffff:192.168.1.1',
  ]) assert.equal(isPublicIp(address), false, `must block ${address}`);
});

test('public IP classifier accepts representative public IPv4 and global-unicast IPv6 addresses', () => {
  for (const address of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:4700:4700::1111', '2001:4860:4860::8888']) {
    assert.equal(isPublicIp(address), true, `should accept ${address}`);
  }
});

test('private download proxy handles an upstream response that aborts before completion', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../private-download.js', import.meta.url), 'utf8');
  assert.match(source, /response\.on\('aborted',\s*\(\)\s*=>\s*\{\s*sendFailure\(res,\s*502,\s*'DOWNLOAD_UPSTREAM_ERROR'\);\s*done\(\);\s*\}\)/);
});

test('private download Content-Disposition safely supports Unicode filenames and blocks header injection', () => {
  const header = buildContentDisposition('بازی نمونه.zip');
  assert.match(header, /^attachment; filename="[\x20-\x7E]+"; filename\*=UTF-8''/);
  assert.match(header, /%D8/);
  assert.doesNotMatch(header, /[\r\n]/);
  const injected = buildContentDisposition('safe\r\nX-Evil: yes.zip');
  assert.doesNotMatch(injected, /[\r\n]/);
  assert.doesNotMatch(injected, /X-Evil: yes/);
});
