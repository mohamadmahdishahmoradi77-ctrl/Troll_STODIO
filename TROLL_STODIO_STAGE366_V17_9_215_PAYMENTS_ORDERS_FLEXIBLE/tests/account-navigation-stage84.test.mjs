import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const account=fs.readFileSync(path.join(root,'account.html'),'utf8');

test('sign-in and registration back links navigate directly to the storefront',()=>{
  const matches=[...account.matchAll(/<a class="auth-back" href="index\.html"(?: data-gt-return-site)?>← Back to TROLL STODIO<\/a>/g)];
  assert.equal(matches.length,2,'both authentication pages must have a working storefront link');
  assert.doesNotMatch(account,/<button class="auth-back" data-page="home">/);
});

test('mobile account navigation is hidden while the dedicated authentication screen is active',()=>{
  assert.match(account,/body\.auth-route-active header, body\.auth-route-active \.footer, body\.auth-route-active \.mobile-bottom \{ display:none !important; \}/);
});

test('initial route continues to prefer login unless an explicit supported route is requested',()=>{
  assert.match(account,/let target = raw \|\| 'login'/);
  assert.match(account,/if \(!supported\.has\(target\) \|\| !document\.getElementById\('page-' \+ target\)\) target = 'login'/);
});
