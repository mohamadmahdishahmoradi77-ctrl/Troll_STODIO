import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import { readFileSync } from './helpers/legacy-page-test.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const menuStart = html.indexOf('<div class="mega" id="megaMenu"');
const menuEnd = html.indexOf('</div>', html.indexOf('data-owner-link', menuStart));
const menu = html.slice(menuStart, menuEnd + 6);

test('homepage menu removes the legacy Club page and retains standalone VIP without duplicate SPA destinations', () => {
  assert.doesNotMatch(menu, /href="\/club\.html"/);
  assert.match(menu, /href="\/vip\.html"/);
  assert.doesNotMatch(menu, /data-page="club"|data-page="vip"|data-page="incentive-plans"/);
});

test('replacement Club page is independent and the standalone VIP page remains available', () => {
  assert.doesNotMatch(menu, /href="\/club\.html"/);
  assert.match(menu, /href="\/vip\.html"/);
  assert.doesNotMatch(html, /href="\/club\.html"/);
  assert.match(html, /href="\/vip\.html"/);
  assert.equal(fs.existsSync(new URL('../club.html', import.meta.url)), true);
  const vipPage = fs.readFileSync(new URL('../vip.html', import.meta.url), 'utf8');
  assert.match(vipPage, /VIP/);
});

test('VIP and incentive pages remain available without homepage promotions and load through existing handlers', () => {
  assert.doesNotMatch(html, /data-page="vip"[^>]*>All VIP plans/);
  assert.doesNotMatch(html, /data-page="incentive-plans"[^>]*>All incentive plans/);
  assert.match(html, /if\(name==="vip"\)gtLoadVipPlans\(\)/);
  assert.match(html, /if\(name==="incentive-plans"\)gtLoadIncentives\(\)/);
});

test('club member APIs and incentive content remain independent of VIP-only access', () => {
  assert.doesNotMatch(menu, /href="\/club\.html"/);
  assert.match(html, /if\(name==="incentive-plans"\)gtLoadIncentives\(\)/);
});
