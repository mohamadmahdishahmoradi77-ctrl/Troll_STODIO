import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('public sanitizer removes private delivery URL fields before staff-role early return', () => {
  const start = server.indexOf('async function sanitizeContentForViewer');
  const end = server.indexOf('async function visibleContentPage', start);
  assert.ok(start >= 0 && end > start);
  const body = server.slice(start, end);
  const deletion = body.indexOf('delete out.link;');
  const staffReturn = body.indexOf("if(user?.status==='active'&&['owner','admin'].includes(user.role))return out;");
  assert.ok(deletion >= 0 && staffReturn > deletion, 'private URL fields must be stripped before owner/admin return');
  for (const field of ['link','download_url','delivery_url','file_url','private_url']) {
    assert.match(body, new RegExp(`delete out\.${field};`));
  }
});

test('dedicated admin content API remains separate for authorized staff management', () => {
  assert.match(server, /app\.get\('\/api\/admin\/content\/:type',requireAdmin/);
  assert.match(server, /app\.post\('\/api\/admin\/content\/:type',requireAdmin/);
});
