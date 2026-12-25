import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('admin content editor sends type-specific fields and preserves existing IDs', () => {
  assert.match(html, /const body=\{\.\.\.\(item\?\.id\?\{id:item\.id\}:\{\}\),status,img:imageUrl\}/);
  assert.match(html, /if\(type==="games"\)\{[\s\S]*?body\.name=title/);
  assert.match(html, /id=\"contentPack\"/);
  assert.match(html, /id="contentPack" multiple/);
  assert.match(html, /body\.pack_ids=\[\.\.\.\$\("#contentPack"\)\.selectedOptions\]\.map\(option=>option\.value\)/);
  assert.match(html, /body\.pack=body\.pack_ids\[0\]\|\|""/);
  assert.match(html, /else if\(type==="packs"\)\{[\s\S]*?body\.name=title/);
  assert.match(html, /else if\(type==="news"\)\{[\s\S]*?body\.title=title/);
  assert.match(html, /else if\(type==="tutorials"\)\{[\s\S]*?body\.title=title/);
  assert.match(html, /result\.ok!==true\|\|!result\.id/);
});

test('admin content editor refreshes server data and edits cached admin rows', () => {
  assert.match(html, /gtAdminContentCache\[type\]=rows/);
  assert.match(html, /async function gtFetchAllAdminContent\(type\)/);
  assert.match(html, /gtFetchAllAdminContent\(type\)/);
  assert.match(html, /page=\"\+page\+\"&limit=100/);
  assert.match(html, /openContentModalFromRow\(type,id\)/);
  assert.match(html, /await renderAdmin\(\)/);
  assert.doesNotMatch(html, /const at=e\.target\.closest\(\"\[data-admin-tab\]\"\)/);
  assert.doesNotMatch(html, /document\.addEventListener\(\"click\",async e=>\{\s*const tab=e\.target\.closest\(\"\[data-admin-tab\]\"\)/);
  assert.match(html, /data-gt-order-save/);
  assert.match(html, /data-gt-delivery/);
  assert.match(html, /data-gt-review-save/);
  assert.match(html, /data-gt-image-delete/);
  assert.match(html, /data-gt-status-save/);
  assert.match(html, /data-gt-link-save/);
  assert.match(html, /data-gt-user-block/);
  assert.match(html, /data-gt-report-open/);
  assert.match(html, /gtOwnerReportReply/);
  assert.match(html, /Administrator accounts/);
});

test('backend generates IDs when creating content without an ID and retains IDs for updates', () => {
  assert.match(server, /contentId=`\$\{contentIdPrefix\[type\]\}-\$\{crypto\.randomUUID\(\)\}`/);
  assert.match(server, /if\(contentId\)\{[\s\S]*?UPDATE \$\{t\} SET/);
  assert.match(server, /if\(type==='games'&&packId&&!await db\.get\('SELECT id FROM packs WHERE id=\?'\,\[packId\]\)\)return send\(res,404,'PACK_NOT_FOUND'\)/);
  assert.match(server, /await db\.transaction\(async tx=>/);
  assert.match(server, /res\.status\(created\?201:200\)\.json\(\{ok:true,created,id,item\}\)/);
});
