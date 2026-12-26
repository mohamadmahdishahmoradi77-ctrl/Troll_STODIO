import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanupAccountReferences, redactAuditMetadata } from '../account-deletion.js';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),helper=read('account-deletion.js');
const start=server.indexOf("app.delete('/api/auth/account'");
const end=server.indexOf("app.post('/api/auth/forgot'",start);
const route=server.slice(start,end);

test('account deletion detaches images referenced by all public content and other user avatars',()=>{
 for(const tableOrField of ['games g WHERE g.img','packs p WHERE p.img','news n WHERE n.img','tutorials t WHERE t.img','free_content f WHERE f.thumbnail_url','club_badge_families b WHERE b.reference_image_url','users u WHERE u.id<>? AND u.avatar_url'])assert.ok(helper.includes(tableOrField),`missing image reference ${tableOrField}`);
 assert.match(helper,/UPDATE images SET owner_id=NULL/);
 assert.match(helper,/DELETE FROM images WHERE owner_id=\?/);
});

test('only unreferenced owned media files are returned for post-commit deletion',async()=>{
 const calls=[];
 const tx={all:async(sql,params)=>{calls.push({kind:'all',sql,params});return sql.includes('FROM images')?[{path:'/uploads/unreferenced.webp',optimized_webp:'/uploads/unreferenced.webp',optimized_avif:'/uploads/unreferenced.avif'}]:[]},run:async(sql,params)=>{calls.push({kind:'run',sql,params});return {changes:1}}};
 const rows=await cleanupAccountReferences(tx,'user-1','owner-1');
 assert.equal(rows.length,1);assert.equal(rows[0].path,'/uploads/unreferenced.webp');
 assert.equal(calls[0].kind,'all');assert.match(calls[0].sql,/NOT/);assert.deepEqual(calls[0].params,['user-1','user-1']);
 const preserve=calls.findIndex(x=>x.sql.startsWith('UPDATE images SET owner_id=NULL'));
 const remove=calls.findIndex(x=>x.sql==='DELETE FROM images WHERE owner_id=?');
 assert.ok(preserve>=0&&remove>preserve);
});

test('account deletion removes sessions, pack ownership and pack content entitlements',()=>{
 for(const sql of [
  'UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL',
  'DELETE FROM sessions WHERE user_id=?',
  'DELETE FROM pack_content_entitlements WHERE user_id=?',
  'DELETE FROM pack_ownership WHERE user_id=?'
 ])assert.ok(helper.includes(sql),`missing cleanup: ${sql}`);
});

test('creator and issuer records with NOT NULL identity columns are reassigned to the surviving owner',()=>{
 for(const pair of [['incentive_plans','created_by'],['vip_plans','created_by'],['blue_badge_plans','created_by'],['club_store_items','created_by'],['vip_grants','issued_by'],['blue_badge_grants','issued_by'],['admin_permission_profiles','configured_by'],['admin_permissions','granted_by']]){
  assert.match(helper,new RegExp(`\\['${pair[0]}','${pair[1]}'\\]`));
 }
 assert.match(route,/SELECT id FROM users WHERE role='owner' LIMIT 1/);
 assert.match(route,/cleanupAccountReferences\(tx,req\.user\.id,ownerRow\.id,\{username:u\.username,email:u\.email,userId:req\.user\.id\}\)/);
});

test('nullable creator and reviewer references are cleared rather than left dangling',()=>{
 for(const pair of [['incentive_plans','approved_by'],['incentive_participations','reviewed_by'],['blue_badge_requests','reviewed_by'],['user_restrictions','created_by'],['packs','created_by'],['free_content','created_by'],['game_downloads','created_by']]){
  assert.match(helper,new RegExp(`\\['${pair[0]}','${pair[1]}'\\]`));
 }
});

test('Rubika queued messages, delete confirmations and Telegram link codes are cleaned with their account link',()=>{
 assert.match(helper,/DELETE FROM rubika_bot_actions WHERE message_id IN/);
 assert.match(helper,/DELETE FROM rubika_bot_delete_confirmations WHERE chat_id IN/);
 assert.match(helper,/DELETE FROM rubika_bot_queue WHERE chat_id IN/);
 assert.match(helper,/DELETE FROM telegram_link_codes WHERE user_id=\?/);
});

test('account cleanup is part of the same transaction and file deletion runs only after commit',()=>{
 const transactionAt=route.indexOf('await db.transaction(async(tx)=>');
 const cleanupAt=route.indexOf('cleanupAccountReferences(tx,req.user.id,ownerRow.id,{username:u.username,email:u.email,userId:req.user.id})');
 const userDeleteAt=route.indexOf('DELETE FROM users WHERE id=?');
 const fileDeleteAt=route.indexOf('fs.unlinkSync(target)');
 assert.ok(transactionAt>=0&&cleanupAt>transactionAt&&userDeleteAt>cleanupAt&&fileDeleteAt>userDeleteAt);
 assert.match(route,/if\(u\.role==='owner'\)return send\(res,403,'OWNER_ACCOUNT_PROTECTED'\)/);
});

test('cleanup helper refuses to delete the owner account or run without a surviving owner',async()=>{
 await assert.rejects(()=>cleanupAccountReferences({},'owner-1','owner-1'),/ACCOUNT_CLEANUP_OWNER_REQUIRED/);
 await assert.rejects(()=>cleanupAccountReferences({},'user-1',null),/ACCOUNT_CLEANUP_OWNER_REQUIRED/);
});


test('audit metadata redaction removes the deleted account ID, email and username recursively',()=>{
 const raw=JSON.stringify({user_id:'user-123',email:'person@example.test',username:'playerOne',reason:'Contact playerOne at person@example.test',nested:{actor:'user-123',other:'kept'}});
 const redacted=JSON.parse(redactAuditMetadata(raw,{userId:'user-123',email:'person@example.test',username:'playerOne'}));
 assert.equal(redacted.user_id,'[deleted]');assert.equal(redacted.email,'[deleted]');assert.equal(redacted.username,'[deleted]');
 assert.equal(redacted.reason,'Contact [deleted] at [deleted]');assert.equal(redacted.nested.actor,'[deleted]');assert.equal(redacted.nested.other,'kept');
});

test('audit log cleanup nulls deleted actor/subject IDs and redacts matching metadata before user deletion',async()=>{
 const calls=[];
 const tx={all:async(sql,params)=>{calls.push({kind:'all',sql,params});if(sql.includes('FROM images'))return [];return [{id:'audit-1',entity_id:'user-123',metadata:'{"email":"person@example.test"}'}]},run:async(sql,params)=>{calls.push({kind:'run',sql,params});return {changes:1}}};
 await cleanupAccountReferences(tx,'user-123','owner-1',{userId:'user-123',email:'person@example.test',username:'playerOne'});
 const auditQuery=calls.find(x=>x.kind==='all'&&x.sql.includes('FROM audit_logs'));
 assert.ok(auditQuery);assert.match(auditQuery.sql,/admin_user_id=\?/);assert.match(auditQuery.sql,/entity_id=\?/);assert.match(auditQuery.sql,/INSTR\(COALESCE\(metadata,''\),\?\)>0/);
 const auditUpdate=calls.find(x=>x.kind==='run'&&x.sql.startsWith('UPDATE audit_logs'));
 assert.ok(auditUpdate);assert.match(auditUpdate.sql,/admin_user_id=CASE WHEN admin_user_id=\?/);assert.match(auditUpdate.sql,/entity_id=CASE WHEN entity_id=\?/);
 assert.equal(JSON.parse(auditUpdate.params[2]).redacted,'account_deleted');
});

test('deleted account orders retain financial reconciliation fields but clear submitted and delivery PII',()=>{
 assert.match(route,/UPDATE orders SET user_id=NULL,customer_name=NULL,customer_contact=NULL,receipt=NULL,note=NULL,delivery_code=NULL,delivery_channel=NULL,vip_checkout_key=NULL/);
 assert.match(route,/approved_by=CASE WHEN approved_by=\? THEN NULL ELSE approved_by END/);
 assert.match(route,/delivery_reviewed_by=CASE WHEN delivery_reviewed_by=\? THEN NULL ELSE delivery_reviewed_by END/);
 assert.match(route,/q\.startsWith\('UPDATE orders'\)\? \[req\.user\.id,req\.user\.id,req\.user\.id\]/);
 assert.doesNotMatch(route,/SET[^']*authority=NULL|SET[^']*ref_id=NULL|SET[^']*amount=NULL/);
});
