import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('malformed or unexpected local storage values cannot crash initial state parsing', () => {
  assert.ok(html.includes('function readStoredJson(key,fallback){try{const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw)}catch(_){return fallback}}'));
  for (const key of ['favorites', 'orders', 'tickets', 'recent']) assert.ok(html.includes(`if(!Array.isArray(${key}))${key}=[]`));
  assert.ok(html.includes('if(profile===null||typeof profile!=="object"||Array.isArray(profile))profile=null'));
  assert.doesNotMatch(html, /JSON\.parse\(localStorage\.getItem\("gt_(?:favorites|orders|tickets|recent|profile)"/);
});

test('game/content cards support keyboard activation through one delegated handler', () => {
  assert.ok(html.includes('document.addEventListener("keydown",e=>{if(e.key!=="Enter"&&e.key!==" ")return;const card=e.target.closest?.("[data-open-item][role=button]");if(!card)return;e.preventDefault();'));
  assert.match(html, /<article class="card" tabindex="0" role="button"[^>]*data-open-item=/);
  assert.equal((html.match(/document\.addEventListener\("keydown",e=>/g) || []).length, 1);
});

test('index retains responsive layouts and reduced-motion support', () => {
  assert.match(html, /@media\(max-width:720px\)/);
  assert.match(html, /@media\(prefers-reduced-motion:reduce\)/);
  assert.match(html, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
});

test('route changes preserve browser back/forward navigation', () => {
  assert.match(html, /function syncPageHistory\(name\)\{[\s\S]*?history\.pushState\(null,"",target\)/);
  assert.doesNotMatch(html, /history\.replaceState\(null,["']{2},["']#['"]\+name\)/);
});

test('all navigation targets resolve to a page and search description exists', () => {
  const pageNames = new Set([...html.matchAll(/id="page-([^"]+)"/g)].map(m => m[1]));
  const navTargets = new Set([...html.matchAll(/data-page="([^"]+)"/g)].map(m => m[1]));
  for (const target of navTargets) assert.ok(pageNames.has(target), `missing page route: ${target}`);
  assert.match(html, /<meta name="description" content="Discover games, curated game packs, gaming news, and practical guides on TROLL STODIO\."\s*>/);
});

test('visible search and support controls have programmatic accessible names', () => {
  for (const [id, label] of [
    ['globalSearch', 'Search all content'], ['packSearch', 'Search packs'],
    ['newsSearch', 'Search news articles'], ['newsCategory', 'Filter news by category'],
    ['tutorialSearch', 'Search tutorials'], ['tutorialPlatform', 'Filter tutorials by platform'],
    ['supportSubject', 'Support request subject'], ['supportType', 'Support request type'],
    ['supportPriority', 'Support request priority'], ['supportDescription', 'Describe your support request']
  ]) {
    assert.ok(html.includes(`id="${id}" aria-label="${label}"`), `accessible name missing for ${id}`);
  }
});

test('only one hashchange handler is registered for SPA navigation', () => {
  assert.equal((html.match(/window\.addEventListener\(["']hashchange["']/g) || []).length, 1);
});
