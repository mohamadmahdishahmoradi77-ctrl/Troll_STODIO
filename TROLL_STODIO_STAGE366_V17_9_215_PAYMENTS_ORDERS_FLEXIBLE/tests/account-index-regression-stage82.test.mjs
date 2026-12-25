import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const account=fs.readFileSync(path.join(root,'account.html'),'utf8');

test('account-only router redirects storefront pages and falls back safely for unknown routes',()=>{
  assert.match(account,/if\(\['home','games','packs','news','tutorials'\]\.includes\(name\)\)\{\s*window\.location\.href='index\.html'/);
  assert.match(account,/name='account';\s*\}/);
  assert.doesNotMatch(account,/if\(!\$\('#page-'\+name\)\) name='home';/);
});

test('temporary API errors do not erase a stored account session',()=>{
  assert.match(account,/error\.status = response\.status/);
  assert.match(account,/if\(e\?\.status===401\|\|e\?\.status===403\)/);
  assert.match(account,/A temporary network\/server failure must not erase a valid session token/);
});

test('every local data-page target has a page or an explicit storefront route',()=>{
  const pages=new Set([...account.matchAll(/id="page-([^\"]+)"/g)].map(m=>m[1]));
  const targets=new Set([...account.matchAll(/data-page="([^\"]+)"/g)].map(m=>m[1]));
  for(const target of targets) assert.ok(pages.has(target)||['home','games','packs','news','tutorials'].includes(target),`unhandled target ${target}`);
});

test('stored-token startup race verifies the user before redirecting private account pages',()=>{
  assert.match(account,/const privateAccountPages=\['profile','library','orders','account'\]/);
  assert.match(account,/privateAccountPages\.includes\(name\)&&gtToken&&!gtUser/);
  assert.match(account,/gtApi\('\/auth\/me'\)\.then\(user=>\{gtUser=user;showPage\(requestedPage\);\}\)/);
});
