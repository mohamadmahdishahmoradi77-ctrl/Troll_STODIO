import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const owner = await readFile(new URL('../owner.html', import.meta.url), 'utf8');

test('scheduled and owner-triggered badge evaluations share one in-process promise lock', () => {
  assert.match(server, /let blueBadgeAutomationPromise=null/);
  assert.match(server, /async function runBlueBadgeAutomationOnce\(\)\{if\(blueBadgeAutomationPromise\)return blueBadgeAutomationPromise/);
  assert.match(server, /runBlueBadgeAutomationOnce\(\)/);
  assert.match(server, /setInterval\(runScheduledBadgeAutomation,15\*60\*1000\)/);
});

test('owner UI reports system reviews created during immediate evaluation', () => {
  assert.match(owner, /Number\(result\.reviewRequired\|\|0\)\+' sent for owner review\.'/);
});
