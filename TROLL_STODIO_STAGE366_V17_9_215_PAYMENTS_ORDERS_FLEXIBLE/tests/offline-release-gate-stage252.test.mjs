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

