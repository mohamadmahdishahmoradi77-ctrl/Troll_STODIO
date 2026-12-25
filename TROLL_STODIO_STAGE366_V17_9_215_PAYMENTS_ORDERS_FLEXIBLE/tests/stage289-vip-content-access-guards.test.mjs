import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');

test('tutorial catalogue derives description from sanitized content and never re-adds raw restricted details',()=>{
 assert.match(server,/safe=await sanitizeContentForViewer\(req,'tutorials',full\);rows\.push\(\{\.\.\.safe,desc:safe\.description\|\|safe\.content\|\|''/);
 assert.doesNotMatch(server,/desc:full\.description\|\|full\.content/);
});
test('tutorial download availability is based on the download permission, not only a stored private URL',()=>{
 assert.match(server,/out\.download_available=Boolean\(row\.private_url&&await canAccessContent\(req,'tutorials',row,'download'\)\)/);
});
test('VIP pack content endpoint checks pack-level view permission and sanitizes pack metadata',()=>{
 assert.match(server,/SELECT id,name,short,description,img,price,status,access_level FROM packs WHERE id=\?/);
 assert.match(server,/if\(!\(await canAccessContent\(req,'packs',pack,'view'\)\)\)return send\(res,404,'PACK_NOT_FOUND'\)/);
 assert.match(server,/safePack=await sanitizeContentForViewer\(req,'packs',pack\)/);
});
test('pack games enforce view and download separately and sanitize restricted details',()=>{
 assert.match(server,/if\(!\(await canAccessContent\(req,'games',game,'view'\)\)\)continue/);
 assert.match(server,/downloadAllowed=await canDownloadGameForUser\(user,game,req\),safeGame=await sanitizeContentForViewer\(req,'games',game\)/);
});
test('pack tutorials enforce view and download separately and never return raw content after details are filtered',()=>{
 assert.match(server,/viewAllowed=await canAccessContent\(req,'tutorials',tutorial,'view'\),downloadAllowed=viewAllowed&&await canAccessContent\(req,'tutorials',tutorial,'download'\)/);
 assert.match(server,/safeTutorial=await sanitizeContentForViewer\(req,'tutorials',tutorial\)/);
 assert.match(server,/entry\.content=safeTutorial\.content\|\|''/);
 assert.doesNotMatch(server,/entry\.content=tutorial\.content/);
});
test('private game and tutorial download routes re-check current grant permissions at request time',()=>{
 assert.match(server,/canDownloadGameForUser\(req\.user,game,req\)/);
 assert.match(server,/canAccessContent\(req,'tutorials',tutorial,'download'\)/);
 assert.match(server,/res\.setHeader\('Cache-Control','no-store, private'\)/);
});
test('VIP permission reads are request-scoped and validate start and expiry windows without a persistent grant cache',()=>{
 assert.match(server,/async function viewerContentAccessContext\(req\)/);
 assert.match(server,/req\._gtViewerContentAccessContext/);
 assert.match(server,/vipGrantWindowActive\(row\.starts_at,row\.expires_at\)/);
 assert.match(server,/async function activeVipGrant\(userId,type,itemId,action\)/);
});
test('public content sanitization removes all stored delivery URL fields',()=>{
 assert.match(server,/delete out\.link;delete out\.download_url;delete out\.delivery_url;delete out\.file_url;delete out\.private_url/);
});
