import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const owner = fs.readFileSync(path.join(root, 'owner.html'), 'utf8');

test('owner user search has an accessible name independent of placeholder', () => {
  assert.match(owner, /id="userSearch"[^>]*aria-label="Search users by username or email"|aria-label="Search users by username or email"[^>]*id="userSearch"/);
});

test('owner moderation search has an accessible name independent of placeholder', () => {
  assert.match(owner, /id="moderationSearch"[^>]*aria-label="Search users for moderation by username or email"|aria-label="Search users for moderation by username or email"[^>]*id="moderationSearch"/);
});

test('owner VIP content selector has an accessible name', () => {
  assert.match(owner, /id="accessType"[^>]*aria-label="Content type for VIP access management"|aria-label="Content type for VIP access management"[^>]*id="accessType"/);
});
