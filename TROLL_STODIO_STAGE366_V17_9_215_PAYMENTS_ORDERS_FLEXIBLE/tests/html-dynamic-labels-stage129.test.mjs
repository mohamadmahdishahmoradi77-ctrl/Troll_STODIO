import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pages = ['index.html', 'account.html'].map(name => [name, fs.readFileSync(path.join(root, name), 'utf8')]);
const controlIds = [
  'contentTitle', 'contentCategory', 'contentImage', 'contentImageFile', 'contentGenre', 'contentYear',
  'contentPack', 'contentPrice', 'contentOldPrice', 'contentStatus', 'contentDesc',
  'gtVipPlanName', 'gtVipPlanDescription', 'gtVipPlanDays', 'gtVipGrantUser', 'gtVipGrantPlan', 'gtVipGrantDays',
  'gtBadgePlanName', 'gtBadgePlanDescription', 'gtBadgePlanMethod', 'gtBadgePlanRenewal', 'gtBadgePlanLoss',
  'gtBadgePlanCriteria', 'gtBadgeGrantUser', 'gtBadgeGrantPlan', 'gtBadgeGrantDays',
  'gtCurrentPassword', 'gtNewPassword', 'gtOwnerReportMessage', 'gtOwnerReportStatus'
];

test('dynamic management and access forms label their controls in index and account pages', () => {
  for (const [page, source] of pages) {
    for (const id of controlIds) {
      assert.ok(source.includes(`<label for="${id}"`), `${page} is missing a label association for ${id}`);
    }
  }
});

test('dynamic owner service-message input has a matching generated label and id', () => {
  const owner = fs.readFileSync(path.join(root, 'owner.html'), 'utf8');
  assert.match(owner, /<label for="serviceMessage-\'\+esc\(x\.key\)\+\'">Public message<\/label><input id="serviceMessage-\'\+esc\(x\.key\)\+\'" data-service-message=/);
});
