import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const forgot = source.slice(source.indexOf("app.post('/api/auth/forgot'"), source.indexOf("app.post('/api/auth/reset'"));
const reset = source.slice(source.indexOf("app.post('/api/auth/reset'"), source.indexOf("app.post('/api/", source.indexOf("app.post('/api/auth/reset'")+10));
const passwordChange = source.slice(source.indexOf("app.patch('/api/auth/password'"), source.indexOf("app.delete('/api/auth/account'"));

assert.match(forgot, /hashToken\(raw\)/, 'reset token must be stored as a hash');
assert.match(forgot, /30\*60\*1000/, 'reset token must expire after a limited period');
assert.match(forgot, /اگر ایمیل وجود داشته باشد/, 'forgot-password response must not reveal whether email exists');
assert.match(reset, /expires_at>CURRENT_TIMESTAMP/, 'expired reset tokens must be rejected');
assert.match(reset, /used_at IS NULL/, 'used reset tokens must be rejected');
assert.match(reset, /changed!==1/, 'reset token must be claimed once before password update');
assert.match(reset, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=\? AND revoked_at IS NULL/, 'password reset must revoke existing sessions');
assert.match(passwordChange, /bcrypt\.compare\(old,u\.password_hash\)/, 'password change must verify current password');
assert.match(passwordChange, /bcrypt\.hash\(nw,12\)/, 'new password must be hashed');
assert.match(passwordChange, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=\? AND revoked_at IS NULL/, 'password change must revoke existing sessions');
console.log('Authentication security contract passed: hashed and expiring reset tokens, generic response, one-time claim, session revocation, current-password verification and password hashing.');
