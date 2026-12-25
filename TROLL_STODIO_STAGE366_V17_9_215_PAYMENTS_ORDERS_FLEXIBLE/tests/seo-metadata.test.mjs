import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
test('public index has a runtime SEO insertion point and stable social metadata',()=>{
 assert.match(index,/<!-- GT_DYNAMIC_SEO -->/);
 assert.match(index,/<meta name="description" content="Discover games, curated game packs, gaming news, and practical guides on TROLL STODIO\."/);
 assert.match(server,/function publicIndexHtml\(\)/);
 assert.match(server,/app\.get\('\/',servePublicIndex\)/);
 assert.match(server,/app\.get\('\/index\.html',servePublicIndex\)/);
 assert.match(server,/<meta property=.*og:type/s);
 assert.match(server,/application\/ld\+json/);
});
test('canonical and og:url are emitted only for a validated HTTPS APP_URL origin',()=>{
 assert.match(server,/u\.protocol==='https:'&&!u\.username&&!u\.password/);
 assert.match(server,/base\?'<link rel=.*canonical/s);
 assert.match(server,/base\?'<meta property=.*og:url/s);
 assert.ok(server.includes(".replace(/</g,'\\\\u003c')"));
});
