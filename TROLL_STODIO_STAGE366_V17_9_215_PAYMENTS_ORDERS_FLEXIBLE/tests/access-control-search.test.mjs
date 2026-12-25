import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server=await readFile(new URL('../server.js',import.meta.url),'utf8');
test('global search applies access filtering before limiting visible results for every content type',()=>{
 assert.match(server,/if\(type==='all'\|\|type==='games'\)\{const r=await visibleContentPage\(req,'games'/);
 assert.match(server,/if\(type==='all'\|\|type==='packs'\)\{const r=await visibleContentPage\(req,'packs'/);
 assert.match(server,/if\(type==='all'\|\|type==='news'\)\{const r=await visibleContentPage\(req,'news'/);
 assert.match(server,/if\(type==='all'\|\|type==='tutorials'\)\{const r=await visibleContentPage\(req,'tutorials'/);
 assert.doesNotMatch(server,/SELECT id,name,short_description description,img,console,platform,genre,access_level FROM games WHERE status='published'.*LIMIT \?/s);
});
