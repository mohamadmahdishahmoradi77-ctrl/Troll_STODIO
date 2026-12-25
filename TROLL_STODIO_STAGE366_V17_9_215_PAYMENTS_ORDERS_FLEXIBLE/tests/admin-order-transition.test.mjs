import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server=await readFile(new URL('../server.js',import.meta.url),'utf8');
test('admin order transitions are rechecked atomically against the current status',()=>{
 const start=server.indexOf('async function updateAdminOrderStatus(');
 const end=server.indexOf("app.patch('/api/admin/orders/:id'",start);
 const fn=server.slice(start,end);
 assert.match(fn,/await db\.transaction\(async tx=>/);
 assert.match(fn,/SELECT id,user_id,item_name,status,amount,item_type,gateway,ref_id FROM orders WHERE id=\?/);
 assert.match(fn,/WHERE id=\? AND status=\?/);
 assert.match(fn,/ORDER_STATUS_CONFLICT/);
 assert.match(fn,/const changed=Number\(update\?\.affectedRows\?\?update\?\.changes\?\?update\?\.rowCount\?\?0\)/);
});
