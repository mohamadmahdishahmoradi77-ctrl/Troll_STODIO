import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const guide=readFileSync(new URL('../CPANEL_DEPLOYMENT.md',import.meta.url),'utf8');
const checklist=readFileSync(new URL('../RELEASE_CHECKLIST.md',import.meta.url),'utf8');
test('cPanel guide documents supplemental migrations 014 and 015',()=>{
 assert.match(guide,/migrations\/014_incentive_grant_source_links\.sql/);
 assert.match(guide,/migrations\/015_incentive_reward_configuration\.sql/);
});
test('deployment guide warns against rerunning duplicate-column/index migrations after runtime bootstrap',()=>{
 assert.match(guide,/راه‌اندازی فعلی برنامه این ستون‌ها و شاخص‌های مربوط را به‌صورت سازگار ایجاد\/بررسی می‌کند/);
 assert.match(guide,/قابل اجرای مجدد نیستند/);
 assert.match(checklist,/Migrations `014_incentive_grant_source_links\.sql` and `015_incentive_reward_configuration\.sql` are one-time supplemental SQL only/);
});
