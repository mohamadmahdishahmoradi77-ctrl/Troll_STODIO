import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.match(html, /function refreshPackPlatformOptions\(\)/,
  'pack platform selector refresh function must exist');
assert.match(html, /vals\.map\(v=>`<option value="\$\{esc\(v\)\}">\$\{esc\(v\)\}<\/option>`\)/,
  'platform labels and values must use the existing HTML escaper');
assert.doesNotMatch(html, /\$\{attr\(v\)\}/,
  'platform renderer must not call the undefined attr() helper');
assert.match(html, /refreshPackPlatformOptions\(\);\s*gtBootstrap\(\);/,
  'bootstrap must still run after initial platform options are prepared');
assert.match(html, /site-header \.sign-in\{white-space:nowrap;flex-shrink:0;min-width:68px;/,
  'mobile sign-in button must stay on one line and not shrink');
assert.match(html, /@media\(max-width:980px\) and \(min-width:721px\)[\s\S]*?site-header \.sign-in\{white-space:nowrap;flex-shrink:0;min-width:68px;/,
  'tablet header must also keep the sign-in label on one line');
assert.match(html, /hero-art \.art-label\{left:16px;bottom:14px;max-width:calc\(100% - 135px\);font-size:8px;/,
  'hero caption must reserve space for mobile carousel controls');

console.log('Pack platform renderer regression test passed.');
