import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const menuStart = html.indexOf('<div class="mega" id="megaMenu"');
const menuEnd = html.indexOf('</div>', html.indexOf('data-owner-link', menuStart));
const menu = html.slice(menuStart, menuEnd + 6);

 test('account-only menu links start hidden and are toggled only by signed-in state', () => {
  for (const page of ['profile', 'library', 'orders', 'account']) {
    const link = menu.match(new RegExp(`<a href="#${page}"[^>]*data-auth-only[^>]*>`));
    assert.ok(link, `missing auth-only link for ${page}`);
    assert.match(link[0], /\shidden(?:\s|>)/, `${page} should start hidden`);
  }
  assert.match(html, /const signedIn=!!gtToken&&!!gtUser/);
  assert.match(html, /document\.querySelectorAll\('\[data-auth-only\]'\)\.forEach\(el=>\{el\.hidden=!signedIn;\}\)/);
});

test('admin and owner navigation are role-scoped in the UI', () => {
  assert.match(menu, /data-page="admin" data-admin-only hidden/);
  assert.match(menu, /data-owner-link hidden/);
  assert.match(html, /const admin=signedIn&&\['owner','admin'\]\.includes\(role\)/);
  assert.ok(html.includes("ownerLink.hidden=!(signedIn&&role==='owner')"));
});

test('role navigation refresh is wired to profile updates and initial setup', () => {
  assert.match(html, /updateProfile=async function\(\)\{await priorUpdateProfile\(\);syncRoleNavigation\(\);\}/);
  assert.match(html, /refreshCatalogFilters\(\);syncRoleNavigation\(\);/);
});

test('legacy Club destination is removed while VIP remains a standalone destination', () => {
  assert.doesNotMatch(menu, /href="\/club\.html"/);
  assert.match(menu, /href="\/vip\.html"/);
  assert.doesNotMatch(html, /href="\/club\.html"|id="page-club"/);
  assert.match(html, /href="\/vip\.html"/);
});
