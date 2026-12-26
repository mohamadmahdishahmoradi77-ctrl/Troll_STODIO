import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
test('CSP is emitted in report-only mode before inline script migration is complete',()=>{
 assert.match(server,/contentSecurityPolicy:\{reportOnly:true,directives:/);
 assert.match(server,/objectSrc:\[\"'none'\"\]/);
 assert.match(server,/baseUri:\[\"'self'\"\]/);
 assert.match(server,/frameAncestors:\[\"'self'\"\]/);
 assert.match(server,/scriptSrc:\[\"'self'\",\"'unsafe-inline'\",'https:'\]/);
});
test('CSP comments explicitly prohibit claiming enforcement before browser validation',()=>{
 assert.match(server,/Report-only first/);
 assert.match(server,/before enforcing a policy that could break authentication or administration/);
});
