import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const deletionRoute = source.slice(source.indexOf("app.delete('/api/auth/account'"), source.indexOf("app.post('/api/auth/forgot'"));
for (const fragment of [
  'DELETE FROM user_restrictions WHERE user_id=?',
  'UPDATE user_moderation_events SET actor_user_id=NULL WHERE actor_user_id=?',
  'DELETE FROM user_moderation_events WHERE user_id=?',
  'DELETE FROM push_subscriptions WHERE user_id=?',
  'UPDATE analytics_events SET user_id=NULL WHERE user_id=?',
  'DELETE FROM owner_report_messages WHERE report_id IN (SELECT id FROM owner_reports WHERE admin_user_id=?)',
  'DELETE FROM owner_report_messages WHERE sender_user_id=?',
  'DELETE FROM owner_reports WHERE admin_user_id=?',
]) assert.ok(deletionRoute.includes(fragment), `account deletion must handle: ${fragment}`);
console.log('Account deletion cleanup tests passed: restrictions, moderation history, push subscriptions, analytics, and owner reports are handled.');
