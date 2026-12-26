import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
import { normalizeBadgeCriteria, badgeCriteriaMet } from '../blue-badge-automation.js';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const owner = await readFile(new URL('../owner.html', import.meta.url), 'utf8');

test('automatic badge criteria accept only supported nonnegative integer thresholds and optional duration', () => {
  assert.deepEqual(normalizeBadgeCriteria({ minAccountDays: 30, minReviews: 2, durationDays: 30 }), { ok: true, value: { minAccountDays: 30, minReviews: 2, durationDays: 30 } });
  assert.equal(normalizeBadgeCriteria({}).error, 'BADGE_CRITERIA_REQUIRED');
  assert.equal(normalizeBadgeCriteria({ mysteryMetric: 3 }).error, 'UNSUPPORTED_BADGE_CRITERION');
  assert.equal(normalizeBadgeCriteria({ minReviews: -1 }).error, 'INVALID_BADGE_CRITERION_VALUE');
  assert.equal(normalizeBadgeCriteria({ minFavorites: 1, durationDays: 0 }).error, 'INVALID_BADGE_DURATION');
});

test('criteria evaluation requires every configured threshold and fails closed for empty criteria', () => {
  assert.equal(badgeCriteriaMet({ minAccountDays: 30, minReviews: 2 }, { minAccountDays: 40, minReviews: 2 }), true);
  assert.equal(badgeCriteriaMet({ minAccountDays: 30, minReviews: 2 }, { minAccountDays: 40, minReviews: 1 }), false);
  assert.equal(badgeCriteriaMet({}, { minAccountDays: 400 }), false);
  assert.equal(badgeCriteriaMet({ unknown: 1 }, { unknown: 99 }), false);
});

test('owner can trigger evaluation and runtime periodically evaluates automatic/hybrid plans', () => {
  assert.match(server, /app\.post\('\/api\/admin\/access\/blue-badge-automation\/run',requireOwner/);
  assert.match(server, /setInterval\(runScheduledBadgeAutomation,15\*60\*1000\)/);
  assert.match(server, /normalizeBadgeCriteria\(rawCriteria\)/);
  assert.match(owner, /runBadgeAutomation/);
  assert.doesNotMatch(owner, /Automatic eligibility evaluation against activity events is not yet wired up/);
});
