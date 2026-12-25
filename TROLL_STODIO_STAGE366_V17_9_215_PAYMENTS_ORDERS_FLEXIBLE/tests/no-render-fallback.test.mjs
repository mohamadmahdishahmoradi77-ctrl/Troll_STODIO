import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const apiBase = html.match(/const GT_API_BASE = \(location\.protocol === "http:" \|\| location\.protocol === "https:"\)[\s\S]{0,180}?;/);
assert.ok(apiBase, 'same-origin API base declaration must exist');
assert.match(apiBase[0], /location\.origin \+ "\/api"/,
  'HTTP/HTTPS deployments must use their own same-origin /api endpoint');
assert.match(apiBase[0], /: "";/,
  'file:// preview must not fall back to an unrelated hosted API');
assert.doesNotMatch(html, /https?:\/\/[^"'\s]*onrender\.com/i,
  'frontend must not contain a hard-coded Render API fallback');

console.log('Zenith API target test passed: same-origin /api retained; no Render fallback.');
