import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from './helpers/legacy-page-test.mjs';
const html=readFileSync(new URL('../club.html',import.meta.url),'utf8');
const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
test('Stage 363 applies the approved violet, pink and orange club palette',()=>{
 assert.match(html,/--accent:#b77aff/i); assert.match(html,/--pink:#ff65b5/i); assert.match(html,/--orange:#ff9a4d/i);
 assert.match(html,/--club-gradient:linear-gradient\(110deg,var\(--accent\) 0%,var\(--pink\) 54%,var\(--orange\) 100%\)/);
 assert.match(html,/CLUB VISUAL IDENTITY: VIOLET \/ PINK \/ ORANGE/);
 assert.match(html,/<meta name="theme-color" content="#171020">/);
});
test('Stage 363 preserves the seven sections, English LTR and official logo',()=>{
 for(const p of ['home','assets','progress','incentives','store','community','help']) assert.ok(html.includes(`data-page="${p}"`));
 assert.match(html,/<html lang="en">/); assert.match(html,/assets\/images\/logo\.jpg/); assert.doesNotMatch(html,/[\u0600-\u06FF]/);
});
test('Club theme remains compatible with the current release and service-worker cache',()=>{assert.equal(pkg.version,'17.9.214');assert.match(sw,/const CACHE='troll-stodio-v20';/);});
