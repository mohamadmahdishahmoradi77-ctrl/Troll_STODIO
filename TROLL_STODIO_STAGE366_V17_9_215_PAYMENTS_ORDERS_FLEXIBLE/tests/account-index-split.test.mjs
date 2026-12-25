import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const account=fs.readFileSync(path.join(root,'account.html'),'utf8');
const main=fs.readFileSync(path.join(root,'index.html'),'utf8');
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
const pages=[...account.matchAll(/\bid=["'](page-[^"']+)["']/g)].map(m=>m[1]);
test('account index retains only account-related pages',()=>{
  for(const id of ['page-account','page-profile','page-library','page-orders','page-support','page-login','page-register']) assert.ok(pages.includes(id),`${id} missing`);
  for(const id of ['page-home','page-games','page-detail','page-pack-detail','page-news','page-news-detail','page-tutorials','page-tutorial-detail','page-packs','page-admin']) assert.ok(!pages.includes(id),`${id} should not be in account index`);
  assert.equal(pages.length,7);
});
test('account navigation targets resolve locally or route back to the storefront',()=>{
  const targets=[...account.matchAll(/data-page=["']([^"']+)["']/g)].map(m=>m[1]);
  const ids=new Set(pages.map(id=>id.slice(5)));
  for(const target of targets) assert.ok(ids.has(target)||['home','games','packs','news','tutorials'].includes(target),`unhandled navigation target: ${target}`);
  assert.ok(account.includes('href="index.html"'));
});
test('account page keeps the reference design and no hidden storefront placeholder section',()=>{
  assert.ok(account.includes('--blue')&&main.includes('--blue'));
  assert.ok(account.includes('gt-logo-symbol')&&main.includes('gt-logo-symbol'));
  assert.ok(!account.includes('accountLegacyCompatibility'));
});
test('Express explicitly serves the new account index',()=>{
  assert.match(server,/app\.get\('\/account\.html',[^\n]*sendFile\(path\.join\(ROOT,'account\.html'\)\)/);
});

test('account index does not crash when storefront-only controls are absent',()=>{
  assert.match(account,/function renderCards\(target,items,type\)\{const host=\$\(target\);if\(!host\)return;/);
  assert.match(account,/function renderGames\(\)\{if\(!\$\(\"#gameSearch\"\)/);
  assert.match(account,/renderGames = async function\(\)\{\s*if\(!\$\(\"#gameSearch\"\)\|\|!\$\(\"#gamesGrid\"\)\)return;/);
  assert.match(account,/async function gtBootstrap\(\)\{\s*\/\/ This file is intentionally the account-only entry point/);
  assert.match(account,/if\(\$\(\"#favoriteBtn\"\)\)\$\(\"#favoriteBtn\"\)\.onclick=/);
  assert.doesNotMatch(account,/\$\(\"#adminContent\"\)\.addEventListener/);
});
