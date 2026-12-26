import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),db=read('db.js'),club=read('tests/fixtures/club-legacy-stage358.fixture'),owner=read('owner.html'),migration=read('migrations/038_club_events.sql');
const regStart=server.indexOf("app.post('/api/club/events/:id/register',requireAuth");
const regEnd=server.indexOf("app.post('/api/club/events/:id/cancel'",regStart);
const registration=server.slice(regStart,regEnd);

test('Club events have runtime and migration schemas with unique per-user registrations',()=>{
 for(const table of ['club_events','club_event_registrations']){assert.match(db,new RegExp('CREATE TABLE IF NOT EXISTS '+table+'\\b'));assert.match(migration,new RegExp('CREATE TABLE IF NOT EXISTS '+table+'\\b'));}
 assert.match(migration,/UNIQUE KEY uq_club_event_user\(event_id,user_id\)/);
});
test('member event feed and registration endpoints require authentication',()=>{
 assert.match(server,/app\.get\('\/api\/club\/events',requireAuth/);
 assert.match(registration,/requireAuth/);
 assert.match(server,/app\.post\('\/api\/club\/events\/:id\/cancel',requireAuth/);
 assert.match(server,/registration_status/);
});
test('event registration reserves capacity atomically and safely handles concurrent duplicate joins',()=>{
 assert.match(registration,/participant_count=participant_count\+1/);
 assert.match(registration,/participant_limit IS NULL OR participant_count<participant_limit/);
 assert.match(registration,/registration_opens_at IS NULL OR registration_opens_at<=CURRENT_TIMESTAMP/);
 assert.match(registration,/registration_closes_at IS NULL OR registration_closes_at>=CURRENT_TIMESTAMP/);
 assert.match(registration,/ON CONFLICT\(event_id,user_id\) DO NOTHING/);
 assert.match(registration,/participant_count=CASE WHEN participant_count>0 THEN participant_count-1 ELSE 0 END/);
});
test('event cancellation is compare-and-set and releases one participant slot only once',()=>{
 const start=server.indexOf("app.post('/api/club/events/:id/cancel',requireAuth");
 const end=server.indexOf("app.get('/api/admin/club/events'",start);
 const route=server.slice(start,end);
 assert.match(route,/WHERE id=\? AND status='registered'/);
 assert.match(route,/participant_count=CASE WHEN participant_count>0 THEN participant_count-1 ELSE 0 END/);
});
test('only owner can create and edit events; publishing states and validation are server controlled',()=>{
 assert.match(server,/app\.post\('\/api\/admin\/club\/events',requireOwner/);
 assert.match(server,/app\.patch\('\/api\/admin\/club\/events\/:id',requireOwner/);
 assert.match(server,/INVALID_CLUB_EVENT_LIMIT/);
 assert.match(server,/INVALID_CLUB_EVENT_DATES/);
 assert.match(server,/CREATE_CLUB_EVENT/);
 assert.match(server,/UPDATE_CLUB_EVENT/);
});
test('Club page and owner console expose real event registration and owner management controls',()=>{
 assert.match(club,/\/api\/club\/events/);
 assert.match(club,/data-register-event/);
 assert.match(club,/data-cancel-event/);
 assert.match(owner,/id="clubEventForm"/);
 assert.match(owner,/data-edit-club-event/);
 assert.match(owner,/data-club-event-status/);
});
test('event registration records are backed up and removed when the member deletes their account',()=>{
 assert.match(server,/const BACKUP_TABLES=\[[\s\S]*?'club_events','club_event_registrations'/);
 const start=server.indexOf("app.delete('/api/auth/account'");
 const end=server.indexOf("app.post('/api/auth/forgot'",start);
 assert.match(server.slice(start,end),/DELETE FROM club_event_registrations WHERE user_id=\?/);
});
