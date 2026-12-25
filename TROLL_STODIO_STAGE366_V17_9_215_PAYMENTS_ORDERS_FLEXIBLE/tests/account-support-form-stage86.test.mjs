import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../account.html', import.meta.url), 'utf8');
const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('support priority values match the backend enum and preserve High/Low choices', () => {
  const select = html.match(/<select[^>]*id="supportPriority"[^>]*>([\s\S]*?)<\/select>/)?.[1] || '';
  assert.match(select, /<option value="normal">Normal<\/option>/);
  assert.match(select, /<option value="high">High<\/option>/);
  assert.match(select, /<option value="low">Low<\/option>/);
  assert.doesNotMatch(select, /<option>High<\/option>|<option>Low<\/option>/);
  assert.match(server, /\['low','normal','high','urgent'\]\.includes\(b\.priority\)/);
});

test('support form normalizes priority and trims description before submission', () => {
  assert.match(html, /priority:String\(\$\("#supportPriority"\)\.value\|\|"normal"\)\.trim\(\)\.toLowerCase\(\)/);
  assert.match(html, /description:\$\("#supportDescription"\)\.value\.trim\(\)/);
});
