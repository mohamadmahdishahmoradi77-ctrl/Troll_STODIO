import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
const script=await readFile(new URL('../scripts/offline-release-gate.mjs',import.meta.url),'utf8');
const pkg=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));

test('offline release gate explicitly separates structural readiness from live-environment blockers',()=>{
  assert.match(script,/offlineGatePassed/);
  assert.match(script,/liveEnvironmentVerified:false/);
  assert.match(script,/package-lock\.json absent/);
  assert.match(script,/node_modules absent/);
  assert.match(script,/MYSQL_URL/);
  assert.match(script,/ZARINPAL_MERCHANT_ID/);
  assert.match(script,/Secrets are never printed/);
});

test('project keeps deployment entrypoints, migration 021 and all named HTML pages',async()=>{
  for(const file of ['server.js','db.js','index.html','account.html','admin.html','owner.html','migrations/021_private_tutorial_downloads.sql']){
    const {access}=await import('node:fs/promises');
    await access(new URL('../'+file,import.meta.url));
  }
  assert.match(pkg.version,/^17\.9\.\d+$/);
  assert.equal(pkg.version, JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version);
});
