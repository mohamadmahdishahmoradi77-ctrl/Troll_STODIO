import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parsePrivateDownloadUrl, isPublicIp } from '../private-download.js';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('private download URLs reject insecure schemes, credentials, private hosts and nonstandard ports', () => {
  assert.equal(parsePrivateDownloadUrl('http://downloads.example/file.zip'), null);
  assert.equal(parsePrivateDownloadUrl('https://user:pass@downloads.example/file.zip'), null);
  assert.equal(parsePrivateDownloadUrl('https://127.0.0.1/file.zip'), null);
  assert.equal(parsePrivateDownloadUrl('https://192.168.1.20/file.zip'), null);
  assert.equal(parsePrivateDownloadUrl('https://localhost/file.zip'), null);
  assert.equal(parsePrivateDownloadUrl('https://downloads.example:8443/file.zip'), null);
  assert.ok(parsePrivateDownloadUrl('https://downloads.example/file.zip'));
});

test('IP validation blocks common private and reserved IPv4 and IPv6 ranges', () => {
  for (const ip of ['10.0.0.1','127.0.0.1','169.254.1.1','172.16.0.1','192.168.1.1','198.18.0.1','203.0.113.10']) assert.equal(isPublicIp(ip), false, ip);
  for (const ip of ['::','::1','fc00::1','fd00::1','fe80::1','ff02::1','2001:db8::1','2001:20::1','2002::1','3fff::1']) assert.equal(isPublicIp(ip), false, ip);
  assert.equal(isPublicIp('8.8.8.8'), true);
  assert.equal(isPublicIp('2001:4860:4860::8888'), true);
});

test('authorized download endpoint proxies bytes and does not issue a redirect containing the private URL', () => {
  const start = server.indexOf("app.get('/api/games/:id/downloads/:downloadId'");
  const end = server.indexOf("app.get('/api/profile/packs/purchased'", start);
  assert.ok(start >= 0 && end > start);
  const route = server.slice(start, end);
  assert.match(route, /streamPrivateDownload\(file\.private_url,req,res\)/);
  assert.doesNotMatch(route, /res\.redirect\(302,target\.href\)/);
});
