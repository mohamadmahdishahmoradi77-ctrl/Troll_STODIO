import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const owner = await readFile(new URL('../owner.html', import.meta.url), 'utf8');

function hasAuditAction(action) {
  return server.includes(`'${action}'`);
}

test('VIP and blue-badge plan/grant mutations have audit action records', () => {
  for (const action of ['CREATE_VIP_PLAN','UPDATE_VIP_PLAN','GRANT_VIP','REVOKE_VIP','CREATE_BLUE_BADGE_PLAN','UPDATE_BLUE_BADGE_PLAN','GRANT_BLUE_BADGE','REVOKE_BLUE_BADGE']) {
    assert.ok(hasAuditAction(action), `missing audit action ${action}`);
  }
});

test('incentive plan, review, delivery and automation actions are auditable', () => {
  for (const action of ['SUBMIT_INCENTIVE_PLAN','UPDATE_INCENTIVE_PLAN','RUN_INCENTIVE_AUTOMATION','REVIEW_INCENTIVE_REWARD_REQUEST','REVIEW_INCENTIVE_PARTICIPATION','MARK_INCENTIVE_REWARD_DELIVERED']) {
    assert.ok(hasAuditAction(action), `missing audit action ${action}`);
  }
});

test('sensitive owner operations record role, permission, moderation, order, delivery and backup actions', () => {
  for (const action of ['UPDATE_USER','SET_ADMIN_PERMISSIONS','WARN_USER','TEMP_BLOCK_USER','UNBLOCK_USER','UPDATE_ORDER','APPROVE_DELIVERY','REJECT_DELIVERY','CREATE_BACKUP','RESTORE_BACKUP','UPDATE_STATUS','SET_CONTENT_ACCESS']) {
    assert.ok(hasAuditAction(action), `missing audit action ${action}`);
  }
});

test('audit API is owner-only and owner UI renders the persisted metadata field safely', () => {
  assert.match(server, /app\.get\('\/api\/admin\/audit',requireOwner/);
  assert.match(server, /INSERT INTO audit_logs \(id,admin_user_id,action,entity_type,entity_id,metadata\)/);
  assert.match(owner, /const metadata=typeof a\.metadata==='string'\?a\.metadata:JSON\.stringify\(a\.metadata\|\|\{\}\)/);
  assert.match(owner, /esc\(metadata\)/);
});
