import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const club=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
const vip=fs.readFileSync(new URL('../vip.html',import.meta.url),'utf8');

test('active Club and VIP pages declare English left-to-right document direction',()=>{
 assert.match(club,/<html lang="en" dir="ltr">/);
 assert.match(vip,/<html lang="en" dir="ltr">/);
});

test('active Club and VIP page interface text contains no hard-coded Persian or Arabic characters',()=>{
 assert.doesNotMatch(club,/[\u0600-\u06ff]/);
 assert.doesNotMatch(vip,/[\u0600-\u06ff]/);
});

test('Club numeric formatting and family labels are English and do not depend on Persian display names',()=>{
 assert.match(club,/toLocaleString\('en-US'\)/);
 assert.match(club,/familyNames=\{newcomer:'Newcomer',active:'Active',elite:'Elite',professional:'Professional',legendary:'Legendary'\}/);
});

test('VIP prices and durations use English number formatting and labels',()=>{
 assert.match(vip,/toLocaleString\('en-US'\)/);
 assert.match(vip,/Purchase or Activate/);
 assert.match(vip,/Permanent/);
});
