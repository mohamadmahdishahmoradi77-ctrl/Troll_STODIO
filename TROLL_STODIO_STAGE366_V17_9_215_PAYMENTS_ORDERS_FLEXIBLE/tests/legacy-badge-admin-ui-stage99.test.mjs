import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const account = await readFile(new URL('../account.html', import.meta.url), 'utf8');

test('legacy owner/admin panels no longer claim automatic badge evaluation is unavailable', () => {
  for (const html of [index, account]) {
    assert.doesNotMatch(html, /Automatic criteria-based issuance is not enabled in this build/);
    assert.match(html, /value="automatic">Automatic eligibility/);
    assert.match(html, /value="hybrid">Automatic or request review/);
    assert.match(html, /id="gtBadgePlanCriteria"/);
    assert.match(html, /data-gt-badge-automation-run/);
  }
});

test('legacy panels send owner-selected criteria and can run the real automation endpoint', () => {
  for (const html of [index, account]) {
    assert.match(html, /criteria\};try\{await gtApi\('\/admin\/access\/blue-badge-plans'/);
    assert.match(html, /\/admin\/access\/blue-badge-automation\/run/);
    assert.match(html, /SYSTEM_ELIGIBILITY_LOST:/);
  }
});
