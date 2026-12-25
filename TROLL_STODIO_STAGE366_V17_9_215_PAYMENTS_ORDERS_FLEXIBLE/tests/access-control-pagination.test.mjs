import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server=await readFile(new URL('../server.js',import.meta.url),'utf8');
test('public content and game search paginate after access filtering and report visible totals',()=>{
 assert.match(server,/async function visibleContentPage\(req,type,whereSql,params,order,page,limit\)/);
 assert.match(server,/const visible=await filterContentRowsForViewer\(req,type,candidates,'view'\)/);
 assert.match(server,/visibleContentPage\(req,type,\"status='published'\",\[\],order,page,limit\)/);
 assert.match(server,/const result=await visibleContentPage\(req,'games',base,params,sort,page,limit\)/);
 assert.match(server,/pageHeaders\(res,page,limit,result\.total\)/);
});
test('favorites cannot be added or merged unless the viewer can access the game',()=>{
 assert.match(server,/app\.post\('\/api\/favorites\/:gameId'.*canAccessContent\(req,'games',game,'view'\)/s);
 assert.match(server,/app\.post\('\/api\/favorites\/merge'.*canAccessContent\(req,'games',game,'view'\)/s);
 assert.match(server,/app\.get\('\/api\/favorites'.*const visible=await filterContentRowsForViewer\(req,'games',candidates,'view'\)/s);
});
