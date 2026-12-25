import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');

test('saving the owner level curve recalculates every existing Club profile in the same transaction',()=>{
 const start=server.indexOf("app.put('/api/admin/club/levels',requireOwner");
 const end=server.indexOf("app.get('/api/admin/club/badge-families'",start);
 const route=server.slice(start,end);
 assert.match(route,/await db\.transaction\(async tx=>/);
 assert.match(route,/profilesToRecalculate=await tx\.all\('SELECT user_id,current_level,xp_balance FROM club_profiles'\)/);
 assert.match(route,/SELECT MAX\(level\) level FROM club_level_rules WHERE is_active=1 AND xp_required<=\?/);
 assert.match(route,/UPDATE club_profiles SET current_level=\?,updated_at=CURRENT_TIMESTAMP WHERE user_id=\?/);
 assert.match(route,/INSERT INTO club_level_history/);
 assert.match(route,/recalculated_existing_profiles:true/);
});

test('level-rule changes grant the permanent level-50 badge to newly eligible existing users',()=>{
 const start=server.indexOf("app.put('/api/admin/club/levels',requireOwner");
 const end=server.indexOf("app.get('/api/admin/club/badge-families'",start);
 const route=server.slice(start,end);
 assert.match(route,/SELECT user_id FROM club_profiles WHERE current_level>=50 OR blue_badge_awarded_at IS NOT NULL/);
 assert.match(route,/ensureClubLevel50BadgeTx\(tx,profile\.user_id/);
 const helperStart=server.indexOf('async function ensureClubLevel50BadgeTx');
 const helperEnd=server.indexOf('async function ',helperStart+20);
 const helper=server.slice(helperStart,helperEnd);
 assert.match(helper,/expires_at,issued_by,automation_key,plan_snapshot_json/);
 assert.match(helper,/club_level_50_auto_granted/);
 assert.match(helper,/ON CONFLICT\(automation_key\) DO NOTHING/);
});

test('recalculating below level 50 never revokes an already awarded Blue Badge',()=>{
 const start=server.indexOf("app.put('/api/admin/club/levels',requireOwner");
 const end=server.indexOf("app.get('/api/admin/club/badge-families'",start);
 const route=server.slice(start,end);
 assert.doesNotMatch(route,/DELETE FROM blue_badge_grants|UPDATE blue_badge_grants SET status='revoked'/);
 assert.match(route,/blue_badge_awarded_at IS NOT NULL/);
});
