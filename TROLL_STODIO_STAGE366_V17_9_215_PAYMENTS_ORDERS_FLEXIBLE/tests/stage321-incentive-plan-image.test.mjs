import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const server=read('../server.js'),db=read('../db.js'),owner=read('../owner.html'),club=read('fixtures/club-legacy-stage358.fixture'),account=read('../account.html'),migration=read('../migrations/036_incentive_plan_media_image.sql'),accountDeletion=read('../account-deletion.js');

test('incentive plan creation accepts only an existing uploaded media image ID',()=>{
 const start=server.indexOf("app.post('/api/admin/incentive-plans',requireAdmin");
 const end=server.indexOf("app.get('/api/admin/access/incentive-images'",start);
 const route=server.slice(start,end);
 assert.match(route,/imageId=req\.body\?\.image_id==null\|\|req\.body\?\.image_id===''\?null:clean\(req\.body\.image_id,191\)/);
 assert.match(route,/SELECT id FROM images WHERE id=\?/);
 assert.match(route,/INVALID_INCENTIVE_IMAGE/);
 assert.match(route,/participant_limit,reward_limit,image_id,created_by/);
});

test('incentive image picker endpoint is protected by the incentive-management permission',()=>{
 assert.match(server,/if\(p==='\/api\/admin\/access\/incentive-images'\) return 'incentive:manage'/);
 assert.match(server,/app\.get\('\/api\/admin\/access\/incentive-images',requireAdmin/);
 assert.match(server,/SELECT id,filename,COALESCE\(optimized_webp,path\) image_url,mime_type,size,created_at FROM images/);
});

test('plan image edits are validated and remain locked after the first participant',()=>{
 const start=server.indexOf("app.patch('/api/admin/access/incentive-plans/:id',requireAdmin");
 const end=server.indexOf("app.post('/api/admin/access/incentive-automation/run'",start);
 const route=server.slice(start,end);
 assert.match(route,/configKeys=\[[^\]]*'image_id'/);
 assert.match(route,/if\(req\.body\?\.image_id!==undefined\)/);
 assert.match(route,/updates\.push\('image_id=\?'\)/);
 assert.match(route,/PLAN_HAS_PARTICIPANTS_CONFIG_LOCKED/);
});

test('public and account history APIs join the uploaded media record for its optimized URL',()=>{
 assert.match(server,/LEFT JOIN images m ON m\.id=p\.image_id/);
 assert.match(server,/COALESCE\(m\.optimized_webp,m\.path\) image_url/);
 assert.match(server,/LEFT JOIN images media ON media\.id=i\.image_id/);
 assert.match(server,/COALESCE\(media\.optimized_webp,media\.path\) image_url/);
});

test('media deletion is blocked while an incentive plan references the image',()=>{
 const start=server.indexOf("app.delete('/api/admin/images/:id',requireOwner");
 const end=server.indexOf("app.get('/api/admin/dashboard'",start);
 const route=server.slice(start,end);
 assert.match(route,/SELECT COUNT\(\*\) count FROM incentive_plans WHERE image_id=\?/);
 assert.match(route,/MEDIA_IN_USE_BY_INCENTIVE_PLAN/);
});

test('account deletion preserves media files still referenced by incentive plans and public content',()=>{
 assert.match(accountDeletion,/id IN \(SELECT image_id FROM incentive_plans WHERE image_id IS NOT NULL\)/);
 assert.match(accountDeletion,/UPDATE images SET owner_id=NULL/);
 assert.match(accountDeletion,/DELETE FROM images WHERE owner_id=\?/);
 assert.match(accountDeletion,/games g WHERE g\.img/);
});

test('owner can select and preview a Media Library image when creating an incentive plan',()=>{
 assert.match(owner,/id="incentiveImage"/);
 assert.match(owner,/id="incentiveImagePreview"/);
 assert.match(owner,/api\('\/admin\/access\/incentive-images'\)/);
 assert.match(owner,/image_id:\$\('#incentiveImage'\)\.value\|\|null/);
 assert.match(owner,/imageRowsCache\.find/);
 assert.match(owner,/data-edit-incentive-image/);
 assert.match(owner,/id="incentiveEditImage"/);
 assert.match(owner,/id="saveIncentiveEditImage"/);
});

test('Club and account pages display the uploaded incentive plan cover',()=>{
 assert.match(club,/x\.image_url\?`<img src=/);
 assert.match(account,/p\.image_url\?'<img src=/);
});

test('runtime schemas and migration safely add the incentive image reference',()=>{
 assert.match(db,/reward_limit INTEGER, reward_count INTEGER NOT NULL DEFAULT 0, image_id VARCHAR\(191\)/);
 assert.match(db,/ALTER TABLE incentive_plans ADD COLUMN image_id VARCHAR\(191\) NULL/);
 assert.match(migration,/information_schema\.COLUMNS/);
 assert.match(migration,/COLUMN_NAME='image_id'/);
});
