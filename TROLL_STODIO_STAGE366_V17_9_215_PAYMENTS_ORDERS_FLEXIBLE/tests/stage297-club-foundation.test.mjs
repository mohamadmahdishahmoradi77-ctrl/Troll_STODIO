import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=(p)=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
test('club economy schema keeps XP and Coins in separate ledgers',()=>{
 const db=read('../db.js');
 for(const t of ['club_profiles','club_xp_ledger','club_coin_wallets','club_coin_ledger','club_level_rules','club_badge_families','club_store_items','club_store_orders','club_store_order_events']) assert.match(db,new RegExp(`CREATE TABLE IF NOT EXISTS ${t}\\b`));
});
test('club dashboard exposes read-only account history endpoints',()=>{
 const server=read('../server.js');
 for(const route of ['/api/club/summary','/api/club/store','/api/club/orders']) assert.ok(server.includes(route));
 assert.match(server,/app\.get\('\/api\/club\/summary',requireAuth/);
});
test('club backend remains while the legacy public Club page is removed and VIP remains independent',()=>{
 const index=read('../index.html'),server=read('../server.js');
 assert.doesNotMatch(index,/href="\/club\.html"/);
 assert.doesNotMatch(index,/id="page-club"/);
 assert.match(server,/app\.get\(\['\/club','\/club\.html'\]/);
 assert.match(index,/href="\/vip\.html"/);
 assert.equal(fs.existsSync(new URL('../club.html',import.meta.url)),true);
 assert.ok(fs.existsSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url)));
 assert.ok(fs.existsSync(new URL('../vip.html',import.meta.url)));
});
test('level curve remains configurable and not silently finalized',()=>{
 const db=read('../db.js');assert.match(db,/club_level_rules \(level INTEGER PRIMARY KEY, xp_required BIGINT NOT NULL, title VARCHAR\(120\), is_active INTEGER NOT NULL DEFAULT 0/);
});
test('incentive XP and Coins rewards are owner-configured and idempotent',()=>{
 const server=read('../server.js');
 assert.match(server,/\['custom','vip','blue_badge','xp_coins'\]/);
 assert.match(server,/incentive:\$\{participationId\}:xp/);
 assert.match(server,/incentive:\$\{participationId\}:coins/);
 assert.match(server,/ON CONFLICT\(idempotency_key\) DO NOTHING/);
 assert.match(server,/OWNER_ONLY_REWARD_CONFIGURATION/);
});
test('club store purchase is transactional, stock-aware, idempotent and does not expose download URLs',()=>{
 const server=read('../server.js');
 assert.match(server,/app\.post\('\/api\/club\/store\/:id\/purchase',requireAuth/);
 assert.match(server,/balance=balance-\?,updated_at=CURRENT_TIMESTAMP WHERE user_id=\? AND balance>=\?/);
 assert.match(server,/club-store:\$\{id\}:purchase/);
 assert.match(server,/CLUB_PURCHASE_LIMIT_REACHED/);
 assert.match(server,/grantPackContentEntitlements\(tx,req\.user\.id,item\.catalog_id,id\)/);
 assert.match(server,/app\.patch\('\/api\/admin\/club\/orders\/:id',requireAuth,requireClubOrderAccess/);
});
test('owner-only controls configure levels, badge families and published catalogue rewards',()=>{
 const server=read('../server.js');
 assert.match(server,/app\.put\('\/api\/admin\/club\/levels',requireOwner/);
 assert.match(server,/app\.put\('\/api\/admin\/club\/badge-families\/:key',requireOwner/);
 assert.match(server,/app\.post\('\/api\/admin\/club\/store-items',requireOwner/);
 assert.match(server,/CATALOGUE_ITEM_NOT_PUBLISHED/);
});
test('level 50 grants the permanent blue badge once through a unique automation key',()=>{
 const server=read('../server.js');
 assert.match(server,/ensureClubLevel50BadgeTx\(tx,userId/);
 assert.match(server,/club-level-50:\$\{userId\}/);
 assert.match(server,/club_level_50_auto_granted/);
 assert.match(server,/blue_badge_awarded_at/);
});
test('owner console exposes Club rules, family artwork references, catalogue, orders and XP/Coins reward form',()=>{
 const owner=read('../owner.html');
 for(const id of ['section-club','clubLevelRules','clubFamilyForm','clubStoreItemForm','clubStoreOrdersTable','incentiveClubRewardWrap','incentiveXpAmount','incentiveCoinsAmount'])assert.ok(owner.includes(id),`missing owner control ${id}`);
 assert.match(owner,/data-tab="club"/);
});
test('level-50 blue badge is exposed to account and review identity surfaces',()=>{
 const server=read('../server.js'),index=read('../index.html');
 assert.match(server,/app\.get\('\/api\/auth\/me',requireAuth,async/);
 assert.match(server,/decorateBlueBadgeFlags\(rows\)/);
 assert.match(index,/function gtIdentityHtml\(name,verified\)/);
 assert.match(index,/gtIdentityHtml\(r\.username,r\.blue_badge\)/);
});
test('ordinary activity no longer manufactures Club XP and account deletion cleans Club records',()=>{
 const server=read('../server.js');
 const start=server.indexOf("app.get('/api/profile/stats'");const stats=server.slice(start,server.indexOf('\n',start));
 assert.match(stats,/club_profiles/);assert.doesNotMatch(stats,/\*5/);
 for(const table of ['club_store_orders','club_xp_ledger','club_coin_ledger','club_coin_wallets','club_profiles'])assert.ok(server.includes(`DELETE FROM ${table}`));
});
test('migration 032 guards index creation for repeatable MySQL upgrades',()=>{
 const migration=read('../migrations/032_club_economy_foundation.sql');
 assert.match(migration,/information_schema\.statistics/);
 assert.match(migration,/PREPARE gt_stage032_stmt/);
});
test('Club leaderboard ranks by XP only and dashboard exposes achievements/family progress',()=>{
 const server=read('../server.js'),club=read('fixtures/club-legacy-stage358.fixture');
 assert.match(server,/api\/club\/leaderboard/);
 assert.match(server,/ORDER BY p\.xp_balance DESC/);
 assert.match(server,/badge_family:currentFamily/);
 assert.match(club,/id="achievements"/);assert.match(club,/id="leaderboard"/);
});
test('administrative user, ticket, order, badge and delivery records include Blue Badge identity state',()=>{
 const server=read('../server.js'),owner=read('../owner.html');
 assert.match(server,/api\/admin\/users[\s\S]*decorateBlueBadgeFlags/);
 assert.match(server,/api\/admin\/tickets[\s\S]*decorateBlueBadgeFlags/);
 assert.match(server,/api\/admin\/orders[\s\S]*decorateBlueBadgeFlags/);
 assert.match(server,/api\/admin\/access\/blue-badge-grants[\s\S]*decorateBlueBadgeFlags/);
 assert.match(owner,/ownerIdentityHtml\(u\.username,u\.blue_badge\)/);
});
test('Blue Badge state is propagated to additional admin history and media identities',()=>{
 const server=read('../server.js');
 assert.match(server,/api\/admin\/images[\s\S]*decorateBlueBadgeFlags/);
 assert.match(server,/api\/admin\/broken-links[\s\S]*decorateBlueBadgeFlags/);
 assert.match(server,/api\/admin\/access\/vip-grants[\s\S]*decorateBlueBadgeFlags/);
 assert.match(server,/api\/admin\/access\/admins[\s\S]*decorateBlueBadgeFlags/);
 assert.match(server,/api\/admin\/audit[\s\S]*decorateBlueBadgeFlags/);
});
test('ticket and owner-report conversation messages carry Blue Badge identity metadata',()=>{
 const server=read('../server.js'),index=read('../index.html');
 assert.match(server,/api\/tickets\/:id[\s\S]*sender_username[\s\S]*decorateBlueBadgeFlags/);
 assert.match(server,/api\/admin\/owner-reports\/:id[\s\S]*sender_user_id[\s\S]*decorateBlueBadgeFlags/);
 assert.match(index,/gtIdentityHtml\(m\.sender_username\|\|'User',m\.blue_badge\)/);
});
test('ticket lists and owner-report lists render verified user names',()=>{
 const index=read('../index.html'),owner=read('../owner.html'),server=read('../server.js');
 assert.match(index,/gtIdentityHtml\(t\.username\|\|"User",t\.blue_badge\)/);
 assert.match(owner,/ownerIdentityHtml\(r\.admin_username,r\.blue_badge\)/);
 assert.match(server,/api\/admin\/owner-reports[\s\S]*decorateBlueBadgeFlags/);
});
