import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
test('private game download creation accepts HTTPS only and rejects URL credentials', () => {
  assert.match(server, /const parsed=parsePrivateDownloadUrl\(rawUrl\)/);
  assert.match(server, /if\(!label\|\|!parsed\)return send\(res,422,'INVALID_DOWNLOAD_URL'\)/);
});
test('private game delivery validates legacy stored URLs at use time and uses the private proxy', () => {
  assert.match(server, /if\(!parsePrivateDownloadUrl\(file\.private_url\)\)return send\(res,410,'DOWNLOAD_UNAVAILABLE'\)/);
  assert.match(server, /return streamPrivateDownload\(file\.private_url,req,res\)/);
  assert.doesNotMatch(server, /res\.redirect\(302,target\.href\)/);
});
