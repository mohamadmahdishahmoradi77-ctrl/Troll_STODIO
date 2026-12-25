import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('obsolete modal login route is removed and dedicated login remains authoritative', () => {
  assert.doesNotMatch(html, /id="loginForm"/);
  assert.match(html, /\$\('#dedicatedLoginForm'\)\.addEventListener\('submit'/);
});

test('dedicated login routes users by their verified role and opens profile for regular users', () => {
  assert.match(html, /await updateProfile\(\);toast\('Signed in successfully'\);window\.location\.assign\(gtUser\?\.role==='owner'\?'owner\.html':gtUser\?\.role==='admin'\?'admin\.html':'account\.html#profile'\)/);
});

test('account and profile entry buttons open the authenticated profile route', () => {
  assert.match(html, /\$\("#profileToggle"\)\.onclick=\(\)=>\{if\(gtToken&&gtUser\)window\.location\.assign\(gtUser\.role==="owner"\?"owner\.html":gtUser\.role==="admin"\?"admin\.html":"account\.html#profile"\);else signInModal\(\)\};/);
  assert.match(html, /if\(originalShowSignIn\)originalShowSignIn\.onclick=\(\)=>\{if\(gtToken&&gtUser\)window\.location\.assign\(gtUser\.role==='owner'\?'owner\.html':gtUser\.role==='admin'\?'admin\.html':'account\.html#profile'\);else signInModal\(\);\};/);
});

test('the public index retains login/register routes and storefront navigation', () => {
  for (const route of ['home', 'games', 'packs', 'news', 'tutorials', 'login', 'register']) {
    assert.match(html, new RegExp(`id="page-${route}"`), `missing public route ${route}`);
  }
});
