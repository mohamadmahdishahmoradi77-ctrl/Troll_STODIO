import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const club=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');

test('Club summary derives current threshold, next threshold, remaining XP and progress from active rules',()=>{
 const start=server.indexOf("app.get('/api/club/summary',requireAuth");
 const end=server.indexOf("app.get('/api/club/store'",start);
 const route=server.slice(start,end);
 assert.match(route,/SELECT xp_required,title FROM club_level_rules WHERE level=\? AND is_active=1/);
 assert.match(route,/current_level_xp:currentLevelXp/);
 assert.match(route,/next_level_xp:nextLevelXp/);
 assert.match(route,/xp_to_next_level:nextLevelXp===null\?null:Math\.max\(0,nextLevelXp-xpBalance\)/);
 assert.match(route,/level_progress_percent:levelProgress/);
 assert.match(route,/Math\.max\(0,Math\.min\(100,/);
});

test('Club dashboard renders an accessible progress bar and uses server-derived level data',()=>{
 for(const id of ['levelTitle','levelProgressLabel','levelProgressBar','levelProgressHint'])assert.ok(club.includes(`id="${id}"`),`missing ${id}`);
 assert.match(club,/role="progressbar"/);
 assert.match(club,/d\.club\.level_progress_percent/);
 assert.match(club,/d\.club\.xp_to_next_level/);
});

test('Club progress remains unset rather than inventing progress before the owner configures levels',()=>{
 assert.match(server,/currentLevelRule\?\(levelRule\?Math\.max\(0,Math\.min\(100,/);
 assert.match(club,/Level progress will appear after the owner configures the Club level rules/);
});
