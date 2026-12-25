import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('hamburger remains visible when primary navigation is consolidated on desktop and mobile', () => {
  assert.match(html, /\.site-header \.menu-toggle\{display:grid!important\}/);
  assert.match(html, /\.site-header \.nav,\.category-strip\{display:none!important\}/);
  assert.match(html, /@media\(max-width:760px\)/);
});

test('hamburger control is connected to its menu and updates expanded state', () => {
  assert.match(html, /id="menuToggle"[^>]*aria-controls="megaMenu"[^>]*aria-expanded="false"/);
  assert.match(html, /\$\("#menuToggle"\)\.onclick=\(\)=>\{const menu=\$\("#megaMenu"\);const open=menu\.classList\.toggle\("open"\);\$\("#menuToggle"\)\.setAttribute\("aria-expanded",String\(open\)\);\}/);
});

test('the hamburger menu keeps core routes and removes the obsolete Club page entry', () => {
  for (const route of ['home','games','packs','news','tutorials','free-content','support','profile','library','orders','account','admin']) {
    assert.match(html, new RegExp(`data-page=\"${route}\"`), `missing hamburger route: ${route}`);
  }
  assert.doesNotMatch(html,/id=\"page-club\"|href=\"\/club\.html\"/);
  const menu = html.match(/<div class="mega" id="megaMenu"[\s\S]*?<\/div>\s*<\/header>/)?.[0] || '';
  assert.doesNotMatch(menu, /data-page="vip"/);
  assert.doesNotMatch(menu, /data-page="incentive-plans"/);
  assert.match(html, /id="page-vip"/);
  assert.match(html, /id="page-incentive-plans"/);
  assert.match(html, /data-owner-link/);
  assert.match(html, /nav\.mobile-bottom\{display:none!important\}/);
});
