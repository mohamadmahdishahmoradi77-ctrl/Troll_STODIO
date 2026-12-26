import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from './helpers/legacy-page-test.mjs';
const html=readFileSync(new URL('../club.html',import.meta.url),'utf8');
const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
test('Stage 365 adds a data-driven member snapshot to the hero without fake metrics',()=>{assert.match(html,/function hero\(\)\{const c=summary\?\.club\|\|\{\}/);for(const key of ['c.level','c.level_title','c.xp','c.coins','c.blue_badge_awarded_at','c.level_progress_percent'])assert.ok(html.includes(key),key);assert.match(html,/hero-member-card/);assert.match(html,/aria-label="Level progress"/);});
test('Stage 365 retains member actions and responsive two-column-to-one-column hero',()=>{assert.match(html,/data-go="progress"/);assert.match(html,/data-go="incentives"/);assert.match(html,/grid-template-columns:minmax\(0,1\.2fr\) minmax\(270px,\.72fr\)/);assert.match(html,/\.hero-layout\{grid-template-columns:1fr/);});
test('Stage 365 advances app and service-worker versions',()=>{assert.equal(pkg.version,'17.9.214');assert.match(sw,/const CACHE='troll-stodio-v20';/);});
