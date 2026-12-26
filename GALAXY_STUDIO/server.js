import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertProductionConfig,parseTrustProxy} from './runtime-config.js';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { setVapidDetails, sendNotification } from 'web-push';
import sharp from 'sharp';
import {db} from './db.js';
import {requestPayment, verifyPayment, getPaymentGatewayUrl, paymentErrorCode} from './zarinpal.js';
import {setupRubikaBot} from './rubika-bot.js';
import {setupTelegramBot} from './telegram-bot.js';
import {startZarinpalPayment} from './order-services.js';
import {validateBackupPayload} from './backup-validation.js';
import {resolveBackupFilePath} from './backup-path.js';
import {cleanupOrphanBackupFiles} from './backup-maintenance.js';
import {buildUploadAssetManifest,collectUploadAssetReferences} from './upload-asset-manifest.js';
import {createBackupBundle,loadManifestAssets,readBackupBundle} from './backup-bundle.js';
import {serializeBackupRows} from './backup-serialization.js';
import {assertStorageCapacity,readStorageStats} from './backup-storage.js';
import {acquireRestoreLock,prepareUploadRestoreStage,swapUploadRestoreStage,rollbackUploadRestore,discardUploadRestoreStage,finalizeUploadRestore,clearUploadRestoreJournal,recoverPendingUploadRestores} from './backup-restore-assets.js';
import {cleanupAccountReferences} from './account-deletion.js';
import {validateMediaUrl} from './media-url.js';
import {normalizeBadgeCriteria, runBlueBadgeAutomation} from './blue-badge-automation.js';
import {streamPrivateDownload, parsePrivateDownloadUrl} from './private-download.js';

assertProductionConfig(process.env);
const app=express();
const PORT=Number(process.env.PORT||3000); const ROOT=path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR=path.resolve(process.env.UPLOAD_DIR||path.join(ROOT,'uploads'));
const BACKUP_DIR=path.resolve(process.env.BACKUP_DIR||path.join(ROOT,'backups'));
const BACKUP_MIN_FREE_BYTES=Number(process.env.BACKUP_MIN_FREE_BYTES||128*1024*1024);
const TRUST_PROXY=parseTrustProxy(process.env.TRUST_PROXY);
app.set('trust proxy',TRUST_PROXY); app.use(helmet({
 crossOriginResourcePolicy:{policy:'cross-origin'},
 // Report-only first: current pages still contain inline scripts/styles. Collect browser
 // violations before enforcing a policy that could break authentication or administration.
 contentSecurityPolicy:{reportOnly:true,directives:{
  defaultSrc:["'self'"],
  baseUri:["'self'"],
  objectSrc:["'none'"],
  frameAncestors:["'self'"],
  formAction:["'self'",'https:'],
  imgSrc:["'self'",'data:','blob:','https:'],
  scriptSrc:["'self'","'unsafe-inline'",'https:'],
  styleSrc:["'self'","'unsafe-inline'",'https:'],
  fontSrc:["'self'",'data:','https:'],
  connectSrc:["'self'",'https:','wss:']
 }}
}));
app.use(express.json({limit:'1mb'})); app.use(express.urlencoded({extended:false,limit:'1mb'}));
app.use('/api',(req,res,next)=>{res.setHeader('Cache-Control','no-store');next()});
app.use((req,res,next)=>{if(req.path==='/'&&req.query?.reset){res.setHeader('Cache-Control','no-store, private, max-age=0');res.setHeader('Pragma','no-cache');}next()});
app.use('/uploads',express.static(UPLOAD_DIR,{index:false,dotfiles:'deny',maxAge:'1h'}));
function publicBaseUrl(){
 const rawBase=String(process.env.APP_URL||'').trim().replace(/\/+$/,'');
 try{const u=new URL(rawBase);if(u.protocol==='https:'&&!u.username&&!u.password)return u.origin;}catch{}
 return '';
}
function publicIndexHtml(){
 const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
 const base=publicBaseUrl();
 const escAttr=value=>String(value).replace(/&/g,'&amp;').replace(/\"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const metadata=[
  '<meta property=\"og:type\" content=\"website\">',
  '<meta property=\"og:site_name\" content=\"TROLL STODIO\">',
  '<meta property=\"og:title\" content=\"TROLL STODIO — Discover. Play. Explore.\">',
  '<meta property=\"og:description\" content=\"Discover games, curated game packs, gaming news, and practical guides on TROLL STODIO.\">',
  '<meta name=\"twitter:card\" content=\"summary_large_image\">',
  base?'<link rel=\"canonical\" href=\"'+escAttr(base+'/')+'\">':'',
  base?'<meta property=\"og:url\" content=\"'+escAttr(base+'/')+'\">':'',
  '<script type=\"application/ld+json\">'+JSON.stringify({'@context':'https://schema.org','@type':'WebSite',name:'TROLL STODIO',description:'Discover games, curated game packs, gaming news, and practical guides on TROLL STODIO.',...(base?{url:base+'/'}:{})}).replace(/</g,'\\u003c')+'</script>'
 ].filter(Boolean).join('\n');
 return html.replace('<!-- GT_DYNAMIC_SEO -->',metadata);
}
const servePublicIndex=(_req,res)=>res.type('html').send(publicIndexHtml());
app.get('/',servePublicIndex);
app.get('/index.html',servePublicIndex);
app.get('/account.html',(_req,res)=>res.sendFile(path.join(ROOT,'account.html')));
app.get('/admin.html',(_req,res)=>res.sendFile(path.join(ROOT,'admin.html')));
app.get('/owner.html',(_req,res)=>res.sendFile(path.join(ROOT,'owner.html')));
app.get('/gt-unified.js',(_req,res)=>res.sendFile(path.join(ROOT,'gt-unified.js')));
app.get('/manifest.webmanifest',(_req,res)=>res.type('application/manifest+json').sendFile(path.join(ROOT,'manifest.webmanifest')));
app.get('/sw.js',(_req,res)=>res.type('application/javascript').sendFile(path.join(ROOT,'sw.js')));
app.get('/robots.txt',(_req,res)=>{const base=publicBaseUrl();const sitemap=base?`Sitemap: ${base}/sitemap.xml\n`:'';res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\n${sitemap}`)});
app.get('/sitemap.xml',(_req,res)=>{const base=publicBaseUrl();if(!base)return res.status(503).type('text/plain').send('SITEMAP_BASE_URL_NOT_CONFIGURED');const escXml=v=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&apos;');res.type('application/xml').send(`<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n<url><loc>${escXml(base+'/')}</loc></url>\n</urlset>`)});
app.use('/assets',express.static(path.join(ROOT,'assets'),{index:false,dotfiles:'deny',maxAge:'1d'}));
const loginLimiter=rateLimit({windowMs:15*60*1000,max:10,standardHeaders:true,legacyHeaders:false});
const analyticsLimiter=rateLimit({windowMs:60*1000,max:60,standardHeaders:true,legacyHeaders:false});
const ANALYTICS_EVENT_NAMES=new Set(['page_view','content_view','search','download_request','vip_checkout_started','vip_checkout_completed','incentive_joined','incentive_reward_requested','blue_badge_requested','login_success','register_success']);
const ANALYTICS_META_KEYS=new Set(['content_type','content_id','search_length','result_count','source','duration_ms','status','category']);
const apiLimiter=rateLimit({windowMs:60*1000,max:180,standardHeaders:true,legacyHeaders:false}); app.use('/api',apiLimiter);
const imageUploadLimiter=rateLimit({windowMs:60*60*1000,max:20,standardHeaders:true,legacyHeaders:false});
const activePaymentLocks = new Set();
let notifyRubikaUser = async () => false;
let notifyRubikaSupportUser = async () => false;
const random=()=>crypto.randomBytes(32).toString('hex');
const SESSION_SECRET=String(process.env.SESSION_SECRET||'');
const legacyHashToken=t=>crypto.createHash('sha256').update(String(t)).digest('hex');
// Password-reset tokens are stored as one-way SHA-256 hashes; keep this separate from session HMACs.
const hashToken=legacyHashToken;
const hashSessionToken=t=>SESSION_SECRET?crypto.createHmac('sha256',SESSION_SECRET).update(t).digest('hex'):legacyHashToken(t);

const mailer=(process.env.SMTP_HOST&&process.env.SMTP_USER&&process.env.SMTP_PASS&&process.env.APP_URL)?nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:String(process.env.SMTP_SECURE||'false')==='true',auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}}):null;
const VAPID_PUBLIC_KEY=String(process.env.VAPID_PUBLIC_KEY||'').trim();
const VAPID_PRIVATE_KEY=String(process.env.VAPID_PRIVATE_KEY||'').trim();
const PUSH_ENABLED=Boolean(VAPID_PUBLIC_KEY&&VAPID_PRIVATE_KEY&&process.env.VAPID_SUBJECT);
if(PUSH_ENABLED)setVapidDetails(String(process.env.VAPID_SUBJECT),VAPID_PUBLIC_KEY,VAPID_PRIVATE_KEY);
function send(res,status,error){return res.status(status).json({error})}
async function expireTemporaryRestriction(userId){
 const restriction=await db.get('SELECT blocked_until FROM user_restrictions WHERE user_id=?',[userId]);
 if(!restriction||Date.parse(restriction.blocked_until)>Date.now())return false;
 await db.run("UPDATE users SET status='active',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='blocked'",[userId]);
 await db.run('DELETE FROM user_restrictions WHERE user_id=?',[userId]);
 await db.run('INSERT INTO user_moderation_events (id,user_id,actor_user_id,action,reason,duration_days) VALUES (?,?,?,?,?,?)',[crypto.randomUUID(),userId,null,'temp_block_expired','پایان خودکار مدت مسدودی',null]);
 return true;
}
const COOKIE_SESSION_NAME='gt_session';
const CSRF_COOKIE_NAME='gt_csrf';
function requestCookie(req,name){
 const header=String(req.headers.cookie||'');
 for(const part of header.split(';')){const i=part.indexOf('=');if(i<0)continue;const key=part.slice(0,i).trim();if(key!==name)continue;try{return decodeURIComponent(part.slice(i+1).trim())}catch{return part.slice(i+1).trim()}}
 return '';
}
function requestSessionToken(req){
 const header=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
 if(header&&header!=='__GT_COOKIE_SESSION__')return header;
 return requestCookie(req,COOKIE_SESSION_NAME);
}
function cookieSecurityAttributes(){return `Path=/; SameSite=Lax${process.env.NODE_ENV==='production'||String(process.env.APP_URL||'').startsWith('https://')?'; Secure':''}`}
function setAuthCookies(res,token,csrf){
 const attrs=cookieSecurityAttributes();
 const session=`${COOKIE_SESSION_NAME}=${encodeURIComponent(token)}; ${attrs}; HttpOnly; Max-Age=604800`;
 const csrfCookie=`${CSRF_COOKIE_NAME}=${encodeURIComponent(csrf)}; ${attrs}; Max-Age=604800`;
 res.setHeader('Set-Cookie',[session,csrfCookie]);
}
function clearAuthCookies(res){
 const attrs=cookieSecurityAttributes();
 res.setHeader('Set-Cookie',[`${COOKIE_SESSION_NAME}=; ${attrs}; HttpOnly; Max-Age=0`,`${CSRF_COOKIE_NAME}=; ${attrs}; Max-Age=0`]);
}
function csrfOriginIsSameOrigin(req){
 const origin=String(req.headers.origin||'').trim();
 if(!origin)return true;
 try{
  const parsed=new URL(origin);
  if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash)return false;
  const configured=String(process.env.APP_URL||'').trim();
  let expected='';
  if(configured){try{const base=new URL(configured);if(['http:','https:'].includes(base.protocol)&&!base.username&&!base.password)expected=base.origin;}catch{}}
  if(!expected){const protocol=String(req.protocol||(req.secure?'https':'http')).toLowerCase();const host=String(req.headers.host||'').trim();if(!['http','https'].includes(protocol)||!host)return false;expected=protocol+'://'+host;}
  return parsed.origin===expected;
 }catch{return false}
}
app.use('/api',(req,res,next)=>{
 const unsafe=!['GET','HEAD','OPTIONS'].includes(String(req.method||'GET').toUpperCase());
 if(!unsafe)return next();
 if(String(req.headers['sec-fetch-site']||'').toLowerCase()==='cross-site'||!csrfOriginIsSameOrigin(req))return send(res,403,'CSRF_ORIGIN_REJECTED');
 const sessionCookie=requestCookie(req,COOKIE_SESSION_NAME);
 if(!sessionCookie)return next(); // Legacy non-cookie API clients continue using explicit bearer tokens.
 const cookieToken=requestCookie(req,CSRF_COOKIE_NAME),headerToken=String(req.headers['x-csrf-token']||'');
 if(!cookieToken||!headerToken)return send(res,403,'CSRF_TOKEN_REQUIRED');
 const a=Buffer.from(cookieToken),b=Buffer.from(headerToken);
 if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return send(res,403,'CSRF_TOKEN_INVALID');
 return next();
});
async function sessionUser(req){
 const h=requestSessionToken(req); if(!h)return null;
 const sessionHash=hashSessionToken(h),legacyHash=legacyHashToken(h);
 const s=await db.get('SELECT user_id,expires_at FROM sessions WHERE id IN (?,?) AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1',[sessionHash,legacyHash]);
 if(!s)return null;
 const expires=Date.parse(s.expires_at);
 if(!Number.isFinite(expires)||expires<Date.now()){await db.run('UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE id IN (?,?)',[sessionHash,legacyHash]);return null}
 let user=await db.get('SELECT id,username,email,role,status,avatar_url,created_at FROM users WHERE id=?',[s.user_id]);
 if(user?.status==='blocked'&&await expireTemporaryRestriction(user.id))user=await db.get('SELECT id,username,email,role,status,avatar_url,created_at FROM users WHERE id=?',[s.user_id]);
 return user;
}
async function requireAuth(req,res,next){const u=await sessionUser(req);if(!u)return send(res,401,'UNAUTHORIZED');if(u.status!=='active')return send(res,403,'ACCOUNT_BLOCKED');req.user=u;req.token=requestSessionToken(req);next()}
const DEFAULT_ADMIN_PERMISSIONS = new Set(['content:read','tickets:read']);
const INCENTIVE_REVIEW_PERMISSION='incentive:requests:review';
function adminPermissionForRequest(req){
 const p=req.path, m=req.method.toUpperCase();
 if(p==='/api/admin/content' || /^\/api\/admin\/content\/[^/]+$/.test(p)) return m==='POST'?(String(req.body?.id||'').trim()?'content:edit':'content:create'):m==='GET'?'content:read':m==='PATCH'||m==='PUT'?'content:edit':'content:delete';
 if(p==='/api/admin/free-content' || /^\/api\/admin\/free-content\/[^/]+$/.test(p)) return m==='GET'?'content:read':m==='POST'?(String(req.body?.id||'').trim()?'content:edit':'content:create'):m==='PATCH'||m==='PUT'?'content:edit':'content:delete';
 if(/^\/api\/admin\/content\/[^/]+\/[^/]+$/.test(p)&&m==='DELETE')return 'content:delete';
 if(p==='/api/admin/incentive-plans' || /^\/api\/admin\/incentive-plans\/[^/]+$/.test(p)) return 'incentive:submit';
 if(p==='/api/admin/access/incentive-reward-requests' || /^\/api\/admin\/access\/incentive-reward-requests\/[^/]+\/review$/.test(p)) return 'incentive:requests:review';
 if(p==='/api/admin/access/incentive-plans' || /^\/api\/admin\/access\/incentive-plans\/[^/]+$/.test(p) || p==='/api/admin/access/incentive-participations') return 'incentive:manage';
 if(p==='/api/admin/access/incentive-images') return 'incentive:manage';
 if(p==='/api/admin/club/orders' || /^\/api\/admin\/club\/orders\/[^/]+$/.test(p)) return 'club:orders:read';
 if(p==='/api/admin/access/vip-plans' || /^\/api\/admin\/access\/vip-plans\/[^/]+$/.test(p)) return 'vip:manage';
 if(p==='/api/admin/access/vip-grants' || /^\/api\/admin\/access\/vip-grants\/[^/]+\/revoke$/.test(p)) return 'vip:grant';
 if(/^\/api\/admin\/games\/[^/]+\/downloads(?:\/[^/]+)?$/.test(p)) return m==='GET'?'content:read':m==='POST'?(String(req.body?.id||'').trim()?'content:edit':'content:create'):'content:delete';
 if(/^\/api\/admin\/packs\/[^/]+\/games$/.test(p)) return 'content:edit';
 if(p==='/api/admin/images/upload') return 'images:upload';
 if(p==='/api/admin/images') return 'images:read';
 if(p==='/api/admin/tickets' || /^\/api\/admin\/tickets\/[^/]+$/.test(p) || /^\/api\/admin\/tickets\/[^/]+\/messages$/.test(p)) return m==='GET'?'tickets:read':m==='POST'&&p.endsWith('/messages')?'tickets:reply':m==='PATCH'?'tickets:manage':'tickets:read';
 return null;
}
async function hasAdminPermission(userId,permission){
 const profile=await db.get('SELECT admin_user_id FROM admin_permission_profiles WHERE admin_user_id=?',[userId]);
 if(!profile)return DEFAULT_ADMIN_PERMISSIONS.has(permission);
 return !!await db.get('SELECT 1 FROM admin_permissions WHERE admin_user_id=? AND permission_key=?',[userId,permission]);
}
async function issueClubCurrencyRewardTx(tx,{participationId,userId,config,actorId=null}){
 const xp=Number(config?.xp_amount||0),coins=Number(config?.coins_amount||0);
 if(!Number.isSafeInteger(xp)||xp<0||xp>1000000000||!Number.isSafeInteger(coins)||coins<0||coins>1000000000||(!xp&&!coins))throw new Error('INVALID_CLUB_REWARD_CONFIG');
 await tx.run('INSERT INTO club_profiles (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING',[userId]);
 await tx.run('INSERT INTO club_coin_wallets (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING',[userId]);
 const now=new Date().toISOString();let xpLedgerId=null,coinLedgerId=null,xpBalanceAfter=null,coinBalanceAfter=null;
 if(xp>0){
  const key=`incentive:${participationId}:xp`,ledgerId=crypto.randomUUID();
  const inserted=await tx.run('INSERT INTO club_xp_ledger (id,user_id,amount,source_type,source_id,idempotency_key,note) VALUES (?,?,?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING',[ledgerId,userId,xp,'incentive',participationId,key,'پاداش طرح تشویقی']);
  if(Number(inserted?.affectedRows??inserted?.changes??inserted?.rowCount??0)>0){
   await tx.run('UPDATE club_profiles SET xp_balance=xp_balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?',[xp,userId]);
   xpBalanceAfter=Number((await tx.get('SELECT xp_balance FROM club_profiles WHERE user_id=?',[userId]))?.xp_balance||0);
   const rule=await tx.get('SELECT level FROM club_level_rules WHERE is_active=1 AND xp_required<=? ORDER BY level DESC LIMIT 1',[xpBalanceAfter]);
   if(rule){const previousLevel=Number((await tx.get('SELECT current_level FROM club_profiles WHERE user_id=?',[userId]))?.current_level||1),newLevel=Number(rule.level);await tx.run('UPDATE club_profiles SET current_level=? WHERE user_id=?',[newLevel,userId]);if(newLevel!==previousLevel){const historyId=crypto.randomUUID(),key=`incentive:${participationId}:level:${previousLevel}:${newLevel}`;await tx.run('INSERT INTO club_level_history (id,user_id,previous_level,new_level,xp_balance,source_type,source_id,idempotency_key,actor_id,note) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING',[historyId,userId,previousLevel,newLevel,xpBalanceAfter,'incentive',participationId,key,actorId,'Level recalculated after incentive XP reward']);}if(newLevel>=50)await ensureClubLevel50BadgeTx(tx,userId,{actorId:null,awardedAt:now});}
  }else xpBalanceAfter=Number((await tx.get('SELECT xp_balance FROM club_profiles WHERE user_id=?',[userId]))?.xp_balance||0);
  xpLedgerId=(await tx.get('SELECT id FROM club_xp_ledger WHERE idempotency_key=?',[key]))?.id||null;
 }
 if(coins>0){
  const key=`incentive:${participationId}:coins`,ledgerId=crypto.randomUUID();
  const inserted=await tx.run('INSERT INTO club_coin_ledger (id,user_id,amount,balance_after,transaction_type,source_type,source_id,idempotency_key,note) VALUES (?,?,?,0,?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING',[ledgerId,userId,coins,'credit','incentive',participationId,key,'پاداش طرح تشویقی']);
  if(Number(inserted?.affectedRows??inserted?.changes??inserted?.rowCount??0)>0){
   await tx.run('UPDATE club_coin_wallets SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?',[coins,userId]);
   coinBalanceAfter=Number((await tx.get('SELECT balance FROM club_coin_wallets WHERE user_id=?',[userId]))?.balance||0);
   await tx.run('UPDATE club_coin_ledger SET balance_after=? WHERE idempotency_key=?',[coinBalanceAfter,key]);
  }
  const coinRow=await tx.get('SELECT id,balance_after FROM club_coin_ledger WHERE idempotency_key=?',[key]);coinLedgerId=coinRow?.id||null;if(coinBalanceAfter===null&&coinRow)coinBalanceAfter=Number(coinRow.balance_after||0);
 }
 return {xp_amount:xp,coins_amount:coins,xp_ledger_id:xpLedgerId,coin_ledger_id:coinLedgerId,xp_balance_after:xpBalanceAfter,coin_balance_after:coinBalanceAfter,actor_id:actorId,issued_at:now};
}
async function recordIncentiveRewardEvent(tx,{participationId,actorId=null,eventType,fromStatus=null,toStatus=null,note=null,metadata=null}){
 if(!participationId||!eventType)return null;
 const eventId=crypto.randomUUID();
 await tx.run('INSERT INTO incentive_reward_events (id,participation_id,actor_id,event_type,from_status,to_status,note,metadata_json) VALUES (?,?,?,?,?,?,?,?)',[eventId,participationId,actorId,eventType,fromStatus,toStatus,note||null,metadata?JSON.stringify(metadata):null]);
 return eventId;
}
async function hasExplicitAdminPermission(userId,permission){
 const profile=await db.get('SELECT admin_user_id FROM admin_permission_profiles WHERE admin_user_id=?',[userId]);
 return Boolean(profile&&await db.get('SELECT 1 FROM admin_permissions WHERE admin_user_id=? AND permission_key=?',[userId,permission]));
}
async function requireAdmin(req,res,next){await requireAuth(req,res,async()=>{if(!['admin','owner'].includes(req.user.role))return send(res,403,'FORBIDDEN');if(req.user.role==='admin'){const permission=adminPermissionForRequest(req);if(!permission||!(await hasAdminPermission(req.user.id,permission)))return send(res,403,'ADMIN_PERMISSION_REQUIRED')}next()})}
async function requireOwner(req,res,next){await requireAuth(req,res,()=>{if(req.user.role!=='owner')return send(res,403,'OWNER_ONLY');next()})}
async function requireOwnerOrAdmin(req,res,next){await requireAuth(req,res,()=>{if(!['owner','admin'].includes(req.user.role))return send(res,403,'ADMIN_ONLY');next()})}
function validateEmail(e){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e||''))}

function clean(s,max=5000){return String(s??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').slice(0,max)}
function parseOptionalIsoDate(value){if(value===null||value==='')return null;const date=new Date(value);return Number.isNaN(date.getTime())?false:date.toISOString()}
function pageParams(req,defaultLimit=24,maxLimit=100){const page=Math.max(1,Math.min(100000,Number.parseInt(req.query.page,10)||1));const limit=Math.max(1,Math.min(maxLimit,Number.parseInt(req.query.limit,10)||defaultLimit));return {page,limit,offset:(page-1)*limit}}
function pageHeaders(res,page,limit,total){res.set({'X-Page':String(page),'X-Per-Page':String(limit),'X-Total-Count':String(total),'X-Total-Pages':String(Math.max(1,Math.ceil(total/limit)))});return res}
async function audit(admin,action,type,id,meta={}){await db.run('INSERT INTO audit_logs (id,admin_user_id,action,entity_type,entity_id,metadata) VALUES (?,?,?,?,?,?)',[crypto.randomUUID(),admin,action,type,id,JSON.stringify(meta).slice(0,5000)])}
let blueBadgeAutomationPromise=null;
async function runBlueBadgeAutomationOnce(){if(blueBadgeAutomationPromise)return blueBadgeAutomationPromise;blueBadgeAutomationPromise=runBlueBadgeAutomation({db,audit,recordEvent:recordBlueBadgeEvent,queueNotification,queueOwnerNotifications:queueBadgeOwnerNotifications,syncLedger:(tx,id,status)=>syncIncentiveLedgerGrantStatus(tx,'blue_badge',id,status,null)}).finally(()=>{blueBadgeAutomationPromise=null});return blueBadgeAutomationPromise}
async function queueNotification(tx,{userId,type,title,body,eventKey}){
 if(!userId||!eventKey)return false;
 const setting=type==='support'?'support_notifications':type==='order'?'order_notifications':'content_notifications';
 const userSettings=await tx.get(`SELECT COALESCE(${setting},1) enabled FROM user_settings WHERE user_id=?`,[userId]);
 if(userSettings&&Number(userSettings.enabled)===0)return false;
 const stableKey=crypto.createHash('sha256').update(String(eventKey)).digest('hex');
 const result=await tx.run('INSERT INTO notifications (id,user_id,type,title,body,event_key) VALUES (?,?,?,?,?,?) ON CONFLICT(event_key) DO NOTHING',[crypto.randomUUID(),userId,type,title,body||'',stableKey]);
 return Number(result?.affectedRows??result?.changes??result?.rowCount??0)>0;
}
async function recordBlueBadgeEvent(tx,{grantId=null,requestId=null,userId,planId=null,actorId=null,eventType,fromStatus=null,toStatus=null,note=null,metadata=null}){
 if(!userId||!eventType)return null;const id=crypto.randomUUID();
 await tx.run('INSERT INTO blue_badge_events (id,grant_id,request_id,user_id,plan_id,actor_id,event_type,from_status,to_status,note,metadata_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)',[id,grantId,requestId,userId,planId,actorId,eventType,fromStatus,toStatus,note||null,metadata?JSON.stringify(metadata):null]);return id;
}
async function ensureClubLevel50BadgeTx(tx,userId,{actorId=null,awardedAt=new Date().toISOString()}={}){
 const profile=await tx.get('SELECT current_level,blue_badge_awarded_at FROM club_profiles WHERE user_id=?',[userId]);if(!profile)return false;
 const automationKey=`club-level-50:${userId}`,existing=await tx.get('SELECT id,status,expires_at,revoked_at,created_at FROM blue_badge_grants WHERE automation_key=?',[automationKey]);
 if(existing){
  const needsRestore=existing.status!=='active'||existing.revoked_at||existing.expires_at!==null;
  if(needsRestore){await tx.run("UPDATE blue_badge_grants SET status='active',expires_at=NULL,revoked_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?",[existing.id]);await recordBlueBadgeEvent(tx,{grantId:existing.id,userId,actorId,eventType:'club_level_50_auto_restored',fromStatus:existing.status,toStatus:'active',metadata:{source:'club_level_50',permanent:true,automatic:true,restored_at:awardedAt}});await queueNotification(tx,{userId,type:'badge',title:'نشان آبی دائمی TROLL STODIO بازیابی شد',body:'نشان آبی دائمی سطح ۵۰ شما دوباره فعال شد.',eventKey:`club:blue-badge-restored:${userId}`});}
  if(!profile.blue_badge_awarded_at)await tx.run('UPDATE club_profiles SET blue_badge_awarded_at=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?',[existing.created_at||awardedAt,userId]);return needsRestore;
 }
 if(Number(profile.current_level)<50&&!profile.blue_badge_awarded_at)return false;
 const effectiveAwardedAt=profile.blue_badge_awarded_at||awardedAt,id=crypto.randomUUID();
 const badge=await tx.run("INSERT INTO blue_badge_grants (id,user_id,source,status,expires_at,issued_by,automation_key,plan_snapshot_json) VALUES (?,?,?,'active',NULL,'system',?,?) ON CONFLICT(automation_key) DO NOTHING",[id,userId,'club_level_50',automationKey,JSON.stringify({source:'club_level_50',permanent:true,automatic:true,awarded_at:effectiveAwardedAt})]);
 const inserted=Number(badge?.affectedRows??badge?.changes??badge?.rowCount??0)>0;
 if(inserted){await tx.run('UPDATE club_profiles SET blue_badge_awarded_at=COALESCE(blue_badge_awarded_at,?),updated_at=CURRENT_TIMESTAMP WHERE user_id=?',[effectiveAwardedAt,userId]);await recordBlueBadgeEvent(tx,{grantId:id,userId,actorId,eventType:'club_level_50_auto_granted',fromStatus:null,toStatus:'active',metadata:{source:'club_level_50',permanent:true,automation_key:automationKey}});await queueNotification(tx,{userId,type:'badge',title:'نشان آبی TROLL STODIO دریافت شد',body:'با تکمیل سطح ۵۰ باشگاه، نشان آبی دائمی شما به‌صورت خودکار فعال شد.',eventKey:`club:blue-badge:${userId}`});}
 return inserted;
}
async function reconcileClubLevel50BadgesOnce(){const profiles=await db.all('SELECT user_id FROM club_profiles WHERE current_level>=50 OR blue_badge_awarded_at IS NOT NULL');let restored=0;for(const profile of profiles){const changed=await db.transaction(tx=>ensureClubLevel50BadgeTx(tx,profile.user_id,{actorId:null}));if(changed)restored++;}return {checked:profiles.length,restored};}
async function queueBadgeOwnerNotifications(tx,title,body,eventKey){
 const owners=await tx.all("SELECT id FROM users WHERE role='owner' AND status='active'");for(const owner of owners)await queueNotification(tx,{userId:owner.id,type:'content',title,body,eventKey:`${eventKey}:owner:${owner.id}`});
}
async function notify(userId,type,title,body){
  if(!userId)return;
  const setting=type==='support'?'support_notifications':type==='order'?'order_notifications':'content_notifications';
  const u=await db.get(`SELECT COALESCE(${setting},1) enabled FROM user_settings WHERE user_id=?`,[userId]);
  if(u && Number(u.enabled)===0)return;
  await db.run('INSERT INTO notifications (id,user_id,type,title,body) VALUES (?,?,?,?,?)',[crypto.randomUUID(),userId,type,title,body||'']);
  if(PUSH_ENABLED){const subs=await db.all('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=?',[userId]);for(const s of subs){try{await sendNotification({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},JSON.stringify({title,body:body||'',type,url:'/'}));}catch(e){if(e?.statusCode===404||e?.statusCode===410)await db.run('DELETE FROM push_subscriptions WHERE id=?',[s.id]);}}}
}
async function queueIncentiveReviewers(tx,planTitle,message,eventKey){
 const owners=await tx.all("SELECT id FROM users WHERE role='owner' AND status='active'");
 for(const owner of owners)await queueNotification(tx,{userId:owner.id,type:'incentive',title:'نیاز به بررسی: '+planTitle,body:message,eventKey:`${eventKey}:owner:${owner.id}`});
 const admins=await tx.all("SELECT id FROM users WHERE role='admin' AND status='active'");
 for(const admin of admins){const profile=await tx.get('SELECT admin_user_id FROM admin_permission_profiles WHERE admin_user_id=?',[admin.id]);const permitted=profile?Boolean(await tx.get('SELECT 1 FROM admin_permissions WHERE admin_user_id=? AND permission_key=?',[admin.id,INCENTIVE_REVIEW_PERMISSION])):DEFAULT_ADMIN_PERMISSIONS.has(INCENTIVE_REVIEW_PERMISSION);if(permitted)await queueNotification(tx,{userId:admin.id,type:'incentive',title:'نیاز به بررسی: '+planTitle,body:message,eventKey:`${eventKey}:admin:${admin.id}`});}
}
async function queueIncentiveOwners(tx,title,body,eventKey){
 const owners=await tx.all("SELECT id FROM users WHERE role='owner' AND status='active'");
 for(const owner of owners)await queueNotification(tx,{userId:owner.id,type:'incentive',title,body,eventKey:`${eventKey}:owner:${owner.id}`});
}
async function queueIncentiveGrantConfigFailure(tx,{participationId,actorId=null,source='unknown',reason='configuration_error'}){
 const prior=await tx.get("SELECT id FROM incentive_reward_events WHERE participation_id=? AND event_type='grant_failed' LIMIT 1",[participationId]);if(prior)return false;
 const row=await tx.get('SELECT p.user_id,i.title FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.id=?',[participationId]);if(!row)return false;
 const failureStatus=source==='automation'?'in_progress':source==='claim'?'approved_ready_to_claim':'pending_review';const eventId=await recordIncentiveRewardEvent(tx,{participationId,actorId,eventType:'grant_failed',fromStatus:failureStatus,toStatus:failureStatus,metadata:{source,reason}});
 await queueNotification(tx,{userId:row.user_id,type:'incentive',title:'صدور پاداش انجام نشد',body:'پیکربندی پاداش طرح «'+row.title+'» معتبر نیست؛ درخواست برای بررسی مالک یا مدیر مجاز ثبت شد.',eventKey:`incentive:grant-config-error:${participationId}:user`});
 await queueIncentiveReviewers(tx,row.title,'صدور پاداش طرح «'+row.title+'» به‌دلیل پیکربندی نامعتبر انجام نشد و نیاز به بررسی دارد.',`incentive:grant-config-error:${participationId}:reviewers`);
 return Boolean(eventId);
}
async function notifyAll(type,title,body){
  const setting=type==='support'?'support_notifications':type==='order'?'order_notifications':'content_notifications';
  const users=await db.all(`SELECT u.id FROM users u LEFT JOIN user_settings s ON s.user_id=u.id WHERE u.status='active' AND COALESCE(s.${setting},1)<>0`);
  const rows=users.map(u=>[crypto.randomUUID(),u.id,type,title,body||'']);
  for(let i=0;i<rows.length;i+=500){
    const batch=rows.slice(i,i+500);
    if(!batch.length)continue;
    const values=batch.map(()=>'(?,?,?,?,?)').join(',');
    const params=batch.flat();
    await db.run(`INSERT INTO notifications (id,user_id,type,title,body) VALUES ${values}`,params);
  }
}

async function awardAchievement(userId,code){const a=await db.get('SELECT id FROM achievements WHERE code=?',[code]);if(!a)return;await db.run('INSERT INTO user_achievements (user_id,achievement_id) VALUES (?,?) ON CONFLICT DO NOTHING',[userId,a.id]);}
async function recordGameView(userId,gameId){if(!userId)return;await db.run('INSERT INTO recently_viewed (user_id,game_id,viewed_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id,game_id) DO UPDATE SET viewed_at=CURRENT_TIMESTAMP',[userId,gameId]);const c=await db.get('SELECT COUNT(*) count FROM recently_viewed WHERE user_id=?',[userId]);if(Number(c?.count||0)>=10)await awardAchievement(userId,'explorer');}
async function initStatus(){for(const k of ['api','database','login','content','orders','support'])await db.run("INSERT INTO site_status (`key`,status,message) VALUES (?, 'operational','') ON CONFLICT(`key`) DO NOTHING",[k])}
await initStatus();
async function ensureOwner(){
 const configuredUsername=clean(process.env.OWNER_USER||process.env.ADMIN_USER||'',191).trim();
 const email=clean(process.env.OWNER_EMAIL||process.env.ADMIN_EMAIL||'admin@gametroll.local',191).trim().toLowerCase();
 const password=String(process.env.OWNER_PASSWORD||process.env.ADMIN_PASSWORD||'');
 const owners=await db.all("SELECT id,username,status FROM users WHERE role='owner' ORDER BY created_at ASC,id ASC");
 // Fail closed instead of silently demoting owner accounts during startup.
 if(owners.length>1)throw new Error('Multiple owner accounts exist. Resolve owner roles manually before starting TROLL STODIO; no owner was changed automatically.');
 if(owners.length===1){
   if(configuredUsername&&owners[0].username!==configuredUsername){
     console.warn(`Configured OWNER_USER/ADMIN_USER (${configuredUsername}) differs from the existing owner account (${owners[0].username}); keeping the existing database owner unchanged.`);
   }
   if(owners[0].status!=='active'){
     await db.run("UPDATE users SET status='active',updated_at=CURRENT_TIMESTAMP WHERE id=? AND role='owner'",[owners[0].id]);
     console.warn(`Restored active status for protected owner account: ${owners[0].username}`);
   }
   return;
 }
 const username=configuredUsername||'admin';
 const u=await db.get('SELECT id,role,email FROM users WHERE username=?',[username]);
 if(u){
   if(u.role==='owner')return;
   if(u.role==='admin'){
     await db.run("UPDATE users SET role='owner',updated_at=CURRENT_TIMESTAMP WHERE id=?",[u.id]);
     console.warn(`Configured owner account promoted to owner: ${username}`);return;
   }
   if(process.env.NODE_ENV==='production')throw new Error(`OWNER_USER exists but is not an admin/owner: ${username}`);
   return;
 }
 if(!password){const message='No owner account exists. Set OWNER_USER, OWNER_EMAIL and OWNER_PASSWORD (or legacy ADMIN_* variables) before first startup.';if(process.env.NODE_ENV==='production')throw new Error(message);console.warn(message);return}
 const emailOwner=await db.get('SELECT id FROM users WHERE email=?',[email]);
 if(emailOwner)throw new Error(`OWNER_EMAIL is already in use: ${email}`);
 const id=crypto.randomUUID();
 await db.run('INSERT INTO users (id,username,email,password_hash,role) VALUES (?,?,?,?,?)',[id,username,email,await bcrypt.hash(password,12),'owner']);
 console.log(`Initial owner created: ${username}`);
}
await ensureOwner();

app.get('/api/health',async(_q,r)=>{try{await db.get('SELECT 1 as ok');r.json({ok:true,service:'TROLL STODIO API',database:'operational',time:new Date().toISOString()})}catch(e){r.status(503).json({ok:false,database:'down'})}});
app.get('/api/status',async(_q,r)=>{const keys=['api','database','login','content','orders','support'];const out={};for(const k of keys){const x=await db.get('SELECT status,message,updated_at FROM site_status WHERE `key`=?',[k]);out[k]=x||{status:k==='database'?'operational':'operational'}}r.json(out)});

// Full-page ticket URLs are served by the SPA. The ticket ID is validated by the API, not by this route.
app.get(['/ticket/:id','/admin/ticket/:id'],(_req,res)=>res.sendFile(path.join(ROOT,'index.html')));

app.post('/api/auth/register',loginLimiter,async(req,res)=>{const username=clean(req.body?.username,50).trim(),email=clean(req.body?.email,200).trim().toLowerCase(),password=String(req.body?.password||'');if(!/^[a-zA-Z0-9_\-]{3,30}$/.test(username)||!validateEmail(email)||password.length<8)return send(res,422,'INVALID_INPUT');if(await db.get('SELECT id FROM users WHERE username=? OR email=?',[username,email]))return send(res,409,'USER_EXISTS');const id=crypto.randomUUID();await db.run('INSERT INTO users (id,username,email,password_hash) VALUES (?,?,?,?)',[id,username,email,await bcrypt.hash(password,12)]);await db.run('INSERT INTO user_settings (user_id) VALUES (?)',[id]);res.status(201).json({ok:true,id})});
app.post('/api/auth/login',loginLimiter,async(req,res)=>{const identity=clean(req.body?.identity,200).trim(),password=String(req.body?.password||'');const candidate=await db.get('SELECT id FROM users WHERE username=? OR email=?',[identity,identity.toLowerCase()]);if(candidate)await expireTemporaryRestriction(candidate.id);const u=await db.get('SELECT * FROM users WHERE username=? OR email=?',[identity,identity.toLowerCase()]);if(!u||u.status!=='active'||!(await bcrypt.compare(password,u.password_hash)))return send(res,401,'INVALID_LOGIN');const t=random(),csrf=random();await db.run('INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)',[hashSessionToken(t),u.id,new Date(Date.now()+1000*60*60*24*7).toISOString()]);setAuthCookies(res,t,csrf);if(['admin','owner'].includes(u.role))await audit(u.id,'LOGIN_ADMIN','user',u.id);const user={id:u.id,username:u.username,email:u.email,role:u.role,avatar_url:u.avatar_url,created_at:u.created_at};res.json({ok:true,...(req.get('x-gt-auth-mode')==='cookie'?{}:{token:t}),user})});
app.post('/api/auth/logout',requireAuth,async(req,res)=>{await db.run('UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE id IN (?,?)',[hashSessionToken(req.token),legacyHashToken(req.token)]);clearAuthCookies(res);res.json({ok:true})});
app.get('/api/auth/me',requireAuth,async(req,res)=>res.json({...req.user,blue_badge:await activeBlueBadge(req.user.id)}));
app.patch('/api/auth/profile',requireAuth,async(req,res)=>{const username=clean(req.body?.username,50).trim(),email=clean(req.body?.email,200).trim().toLowerCase(),avatar=validateMediaUrl(clean(req.body?.avatar_url,500));if(username&&!/^[a-zA-Z0-9_\-]{3,30}$/.test(username))return send(res,422,'INVALID_USERNAME');if(email&&!validateEmail(email))return send(res,422,'INVALID_EMAIL');if(avatar===null)return send(res,422,'INVALID_AVATAR_URL');try{await db.run('UPDATE users SET username=COALESCE(?,username),email=COALESCE(?,email),avatar_url=COALESCE(?,avatar_url),updated_at=CURRENT_TIMESTAMP WHERE id=?',[username||null,email||null,avatar||null,req.user.id]);res.json(await db.get('SELECT id,username,email,role,status,avatar_url,created_at FROM users WHERE id=?',[req.user.id]))}catch(e){if(String(e.message).includes('UNIQUE'))return send(res,409,'USER_EXISTS');throw e}});
app.patch('/api/auth/password',requireAuth,async(req,res)=>{const old=String(req.body?.old_password||''),nw=String(req.body?.new_password||''),u=await db.get('SELECT password_hash FROM users WHERE id=?',[req.user.id]);if(nw.length<8||!(await bcrypt.compare(old,u.password_hash)))return send(res,422,'INVALID_PASSWORD');await db.run('UPDATE users SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[await bcrypt.hash(nw,12),req.user.id]);await db.run('UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL',[req.user.id]);clearAuthCookies(res);res.json({ok:true})});
app.delete('/api/auth/account',requireAuth,async(req,res)=>{const p=String(req.body?.password||''),u=await db.get('SELECT password_hash,role,status,username,email FROM users WHERE id=?',[req.user.id]);if(!u)return send(res,404,'NOT_FOUND');if(!(await bcrypt.compare(p,u.password_hash)))return send(res,403,'INVALID_PASSWORD');if(u.role==='owner')return send(res,403,'OWNER_ACCOUNT_PROTECTED');if(u.role==='admin'&&u.status==='active'){const r=await db.get("SELECT COUNT(*) count FROM users WHERE role='admin' AND status='active'");if(Number(r?.count||0)<=1)return send(res,409,'LAST_ADMIN');}let imageRows=[];await db.transaction(async(tx)=>{await tx.run('UPDATE incentive_plans SET participant_count=CASE WHEN participant_count>(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=incentive_plans.id AND p.user_id=?) THEN participant_count-(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=incentive_plans.id AND p.user_id=?) ELSE 0 END WHERE id IN (SELECT plan_id FROM incentive_participations WHERE user_id=?)',[req.user.id,req.user.id,req.user.id]);await tx.run("UPDATE incentive_plans SET reward_count=CASE WHEN reward_count>(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=incentive_plans.id AND p.user_id=? AND p.reward_slot_reserved_at IS NOT NULL) THEN reward_count-(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=incentive_plans.id AND p.user_id=? AND p.reward_slot_reserved_at IS NOT NULL) ELSE 0 END WHERE id IN (SELECT plan_id FROM incentive_participations WHERE user_id=? AND reward_slot_reserved_at IS NOT NULL)",[req.user.id,req.user.id,req.user.id]);await tx.run("UPDATE club_store_items SET inventory=inventory+(SELECT COUNT(*) FROM club_store_orders o WHERE o.item_id=club_store_items.id AND o.user_id=? AND o.status IN ('pending','preparing','in_delivery') AND (o.inventory_reserved=1 OR o.inventory_reserved IS NULL)) WHERE inventory IS NOT NULL AND id IN (SELECT item_id FROM club_store_orders WHERE user_id=? AND status IN ('pending','preparing','in_delivery') AND (inventory_reserved=1 OR inventory_reserved IS NULL))",[req.user.id,req.user.id]);const ownerRow=await tx.get("SELECT id FROM users WHERE role='owner' LIMIT 1");if(!ownerRow?.id)throw new Error('OWNER_ACCOUNT_MISSING');imageRows=await cleanupAccountReferences(tx,req.user.id,ownerRow.id,{username:u.username,email:u.email,userId:req.user.id});const qs=['DELETE FROM review_reports WHERE user_id=?','DELETE FROM review_reports WHERE review_id IN (SELECT id FROM reviews WHERE user_id=?)','DELETE FROM pack_review_reports WHERE user_id=?','DELETE FROM pack_review_reports WHERE review_id IN (SELECT id FROM pack_reviews WHERE user_id=?)','DELETE FROM favorites WHERE user_id=?','DELETE FROM ratings WHERE user_id=?','DELETE FROM pack_ratings WHERE user_id=?','DELETE FROM reviews WHERE user_id=?','DELETE FROM pack_reviews WHERE user_id=?','DELETE FROM notifications WHERE user_id=?','DELETE FROM password_resets WHERE user_id=?','DELETE FROM user_achievements WHERE user_id=?','DELETE FROM club_store_order_events WHERE order_id IN (SELECT id FROM club_store_orders WHERE user_id=?)','UPDATE club_store_order_events SET actor_user_id=NULL WHERE actor_user_id=?','DELETE FROM club_store_orders WHERE user_id=?','DELETE FROM club_event_registrations WHERE user_id=?','DELETE FROM club_level_history WHERE user_id=?','DELETE FROM club_xp_ledger WHERE user_id=?','DELETE FROM club_coin_ledger WHERE user_id=?','DELETE FROM club_coin_wallets WHERE user_id=?','DELETE FROM club_profiles WHERE user_id=?','DELETE FROM recently_viewed WHERE user_id=?','DELETE FROM ticket_messages WHERE ticket_id IN (SELECT id FROM tickets WHERE user_id=?)','DELETE FROM ticket_messages WHERE user_id=?','DELETE FROM tickets WHERE user_id=?','DELETE FROM broken_links WHERE user_id=?','UPDATE orders SET user_id=NULL,customer_name=NULL,customer_contact=NULL,receipt=NULL,note=NULL,delivery_code=NULL,delivery_channel=NULL,vip_checkout_key=NULL,approved_by=CASE WHEN approved_by=? THEN NULL ELSE approved_by END,delivery_reviewed_by=CASE WHEN delivery_reviewed_by=? THEN NULL ELSE delivery_reviewed_by END WHERE user_id=?','UPDATE games SET created_by=NULL WHERE created_by=?','UPDATE news SET created_by=NULL WHERE created_by=?','UPDATE tutorials SET created_by=NULL WHERE created_by=?','DELETE FROM user_settings WHERE user_id=?','DELETE FROM admin_permissions WHERE admin_user_id=?','DELETE FROM admin_permission_profiles WHERE admin_user_id=?','DELETE FROM incentive_reward_events WHERE participation_id IN (SELECT id FROM incentive_participations WHERE user_id=?)','UPDATE incentive_reward_events SET actor_id=NULL WHERE actor_id=?','DELETE FROM incentive_reward_grants WHERE participation_id IN (SELECT id FROM incentive_participations WHERE user_id=?)','DELETE FROM incentive_participations WHERE user_id=?','DELETE FROM vip_grants WHERE user_id=?','DELETE FROM blue_badge_events WHERE user_id=?','UPDATE blue_badge_events SET actor_id=NULL WHERE actor_id=?','DELETE FROM blue_badge_grants WHERE user_id=?','DELETE FROM blue_badge_requests WHERE user_id=?','DELETE FROM user_restrictions WHERE user_id=?','UPDATE user_moderation_events SET actor_user_id=NULL WHERE actor_user_id=?','DELETE FROM user_moderation_events WHERE user_id=?','DELETE FROM push_subscriptions WHERE user_id=?','UPDATE analytics_events SET user_id=NULL WHERE user_id=?','DELETE FROM owner_report_messages WHERE report_id IN (SELECT id FROM owner_reports WHERE admin_user_id=?)','DELETE FROM owner_report_messages WHERE sender_user_id=?','DELETE FROM owner_reports WHERE admin_user_id=?','DELETE FROM rubika_bot_links WHERE user_id=?','DELETE FROM rubika_link_codes WHERE user_id=?','DELETE FROM telegram_bot_links WHERE user_id=?','DELETE FROM telegram_link_codes WHERE user_id=?','DELETE FROM users WHERE id=?'];for(const q of qs){const n=q.startsWith('UPDATE orders')? [req.user.id,req.user.id,req.user.id] : q.startsWith('UPDATE audit_logs')? [req.user.id] : [req.user.id];await tx.run(q,n)}});for(const row of imageRows){const filesToDelete=[row.path,row.optimized_webp,row.optimized_avif].filter(Boolean).map(value=>{const rel=String(value).replace(/^\/?uploads[\/]/,'');return path.join(UPLOAD_DIR,path.basename(rel))});for(const target of new Set(filesToDelete)){try{if(path.dirname(target)===UPLOAD_DIR&&fs.existsSync(target))fs.unlinkSync(target)}catch(err){console.error('Account image cleanup failed:',err.message)}}}clearAuthCookies(res);res.json({ok:true})});
app.post('/api/auth/forgot',loginLimiter,async(req,res)=>{const email=clean(req.body?.email,200).toLowerCase();const u=await db.get('SELECT id FROM users WHERE email=?',[email]);if(u){const raw=random();await db.run('UPDATE password_resets SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL',[u.id]);await db.run('INSERT INTO password_resets (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)',[crypto.randomUUID(),u.id,hashToken(raw),new Date(Date.now()+30*60*1000).toISOString()]);if(mailer){const base=String(process.env.APP_URL||'').replace(/\/$/,'');const link=base+'/?reset='+encodeURIComponent(raw);try{await mailer.sendMail({from:process.env.MAIL_FROM||process.env.SMTP_USER,to:email,subject:'TROLL STODIO | بازیابی رمز عبور',text:`برای تنظیم رمز جدید از این لینک استفاده کنید: ${link}`,html:`<p>برای تنظیم رمز جدید TROLL STODIO:</p><p><a href="${link}">تنظیم رمز جدید</a></p><p>این لینک ۳۰ دقیقه اعتبار دارد.</p>`})}catch(e){console.error('Password reset email failed:',e.message)}}}res.json({ok:true,message:'اگر ایمیل وجود داشته باشد، لینک بازیابی ارسال می‌شود.'})});
app.post('/api/auth/reset',loginLimiter,async(req,res)=>{
 const token=String(req.body?.token||''),password=String(req.body?.password||'');
 if(password.length<8)return send(res,422,'INVALID_PASSWORD');
 if(!/^[a-f0-9]{64}$/i.test(token))return send(res,400,'INVALID_RESET_TOKEN');
 const passwordHash=await bcrypt.hash(password,12);
 // Consume the one-time token conditionally in the same transaction as the password update.
 const reset=await db.transaction(async tx=>{
  const x=await tx.get('SELECT id,user_id FROM password_resets WHERE token_hash=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP',[hashToken(token)]);
  if(!x)return false;
  const claimed=await tx.run('UPDATE password_resets SET used_at=CURRENT_TIMESTAMP WHERE id=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP',[x.id]);
  const changed=Number(claimed?.affectedRows??claimed?.changes??claimed?.rowCount??0);
  if(changed!==1)return false;
  await tx.run('UPDATE users SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[passwordHash,x.user_id]);
  await tx.run('UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL',[x.user_id]);
  return true;
 });
 if(!reset)return send(res,400,'INVALID_RESET_TOKEN');
 res.json({ok:true});
});

function tableFor(type){return {games:'games',packs:'packs',news:'news',tutorials:'tutorials'}[type]}
app.get('/api/content/:type',async(req,res)=>{
 const type=req.params.type,t=tableFor(type);if(!t)return send(res,404,'UNKNOWN_CONTENT_TYPE');
 const {page,limit}=pageParams(req,24,100),order=t==='news'||t==='tutorials'?'COALESCE(published_at,created_at) DESC, created_at DESC':'created_at DESC';
 if(type==='tutorials'){
  const total=Number((await db.get("SELECT COUNT(*) count FROM tutorials WHERE status='published'"))?.count||0);
  const candidates=await db.all("SELECT id,title,category,img,published_at,status,access_level,access_mode,created_at FROM tutorials WHERE status='published' ORDER BY COALESCE(published_at,created_at) DESC,created_at DESC LIMIT ? OFFSET ?",[limit,(page-1)*limit]);
  const user=await sessionUser(req),rows=[];
  for(const candidate of candidates){const allowed=await canAccessContent(req,'tutorials',candidate,'view');if(allowed){const full=await db.get('SELECT * FROM tutorials WHERE id=?',[candidate.id]),safe=await sanitizeContentForViewer(req,'tutorials',full);rows.push({...safe,desc:safe.description||safe.content||'',owned:candidate.access_mode==='pack'});}else{rows.push({...candidate,desc:'Purchase an associated pack to access this guide.',locked:true,owned:false});}}
  return pageHeaders(res,page,limit,total).json(rows);
 }
 const result=await visibleContentPage(req,type,"status='published'",[],order,page,limit);let rows=result.rows;
 if(t==='games'){const user=await sessionUser(req);rows=await Promise.all(rows.map(async x=>{const memberships=await db.all('SELECT pack_id FROM pack_games WHERE game_id=?',[x.id]);const owned=Boolean(user&&memberships.length&&(await Promise.all(memberships.map(m=>userOwnsPack(user.id,m.pack_id)))).some(Boolean));return {...x,desc:x.short_description||x.description,owned}}));}
 if(t==='packs')rows=rows.map(x=>({...x,old:x.old_price,desc:x.description}));
 pageHeaders(res,page,limit,result.total).json(rows)
});
app.get('/api/games/search',async(req,res)=>{
  const q=clean(req.query.q,100).trim();
  const consoleName=clean(req.query.console,100).trim();
  const platform=clean(req.query.platform,100).trim();
  const genre=clean(req.query.genre,100).trim();
  const pack=clean(req.query.pack,100).trim();
  const version=clean(req.query.version,100).trim();
  const year=Number(req.query.year);
  const yearFrom=Number(req.query.year_from);
  const yearTo=Number(req.query.year_to);
  const page=Math.max(1,Number(req.query.page)||1);
  const limit=Math.min(48,Math.max(1,Number(req.query.limit)||24));
  const sortMap={new:'created_at DESC',old:'created_at ASC',alpha:'name ASC',year:'year DESC',year_old:'year ASC'};
  const sort=sortMap[String(req.query.sort||'new')]||sortMap.new;
  const where=["status='published'"]; const params=[];
  if(q){where.push("(LOWER(name) LIKE LOWER(?) OR LOWER(COALESCE(tags,'')) LIKE LOWER(?) OR LOWER(COALESCE(short_description,'')) LIKE LOWER(?) OR LOWER(COALESCE(description,'')) LIKE LOWER(?) OR LOWER(COALESCE(console,'')) LIKE LOWER(?) OR LOWER(COALESCE(platform,'')) LIKE LOWER(?) OR LOWER(COALESCE(genre,'')) LIKE LOWER(?))"); const z='%'+q+'%'; params.push(z,z,z,z,z,z,z)}
  for(const [v,col] of [[consoleName,'console'],[platform,'platform'],[genre,'genre'],[pack,'pack'],[version,'version']]) if(v){where.push(`${col} LIKE ?`);params.push('%'+v+'%')}
  if(Number.isInteger(year)&&year>0){where.push('year=?');params.push(year)}
  if(Number.isInteger(yearFrom)&&yearFrom>0){where.push('year>=?');params.push(yearFrom)}
  if(Number.isInteger(yearTo)&&yearTo>0){where.push('year<=?');params.push(yearTo)}
  const base=where.join(' AND ');
  const result=await visibleContentPage(req,'games',base,params,sort,page,limit);
  const items=result.rows,total=result.total;
  res.json({items,total,page,limit,pages:Math.max(1,Math.ceil(total/limit)),sort,filters:{q,console:consoleName,platform,genre,pack,version,year:Number.isInteger(year)&&year>0?year:null,year_from:Number.isInteger(yearFrom)&&yearFrom>0?yearFrom:null,year_to:Number.isInteger(yearTo)&&yearTo>0?yearTo:null}});
});
app.get('/api/games/filters',async(_req,res)=>{
  const [consoles,platforms,genres,years,packs]=await Promise.all([
    db.all("SELECT DISTINCT console value FROM games WHERE status='published' AND access_level='public' AND COALESCE(console,'')<>'' ORDER BY console"),
    db.all("SELECT DISTINCT platform value FROM games WHERE status='published' AND access_level='public' AND COALESCE(platform,'')<>'' ORDER BY platform"),
    db.all("SELECT DISTINCT genre value FROM games WHERE status='published' AND access_level='public' AND COALESCE(genre,'')<>'' ORDER BY genre"),
    db.all("SELECT DISTINCT year value FROM games WHERE status='published' AND access_level='public' AND year IS NOT NULL ORDER BY year DESC"),
    db.all("SELECT p.id value,p.name label FROM packs p WHERE p.status='published' AND p.access_level='public' ORDER BY p.created_at DESC")
  ]);
  res.json({consoles:consoles.map(x=>x.value),platforms:platforms.map(x=>x.value),genres:genres.map(x=>x.value),years:years.map(x=>x.value),packs});
});
app.get('/api/search',async(req,res)=>{
  const q=clean(req.query.q,100).trim(); const type=['games','packs','news','tutorials'].includes(req.query.type)?req.query.type:'all'; const limit=Math.min(20,Math.max(1,Number(req.query.limit)||8));
  const like='%'+q+'%'; const out={games:[],packs:[],news:[],tutorials:[]};
  if(type==='all'||type==='games'){const r=await visibleContentPage(req,'games',"status='published' AND (name LIKE ? OR COALESCE(tags,'') LIKE ? OR COALESCE(description,'') LIKE ?)",[like,like,like],'created_at DESC',1,limit);out.games=r.rows.map(x=>({id:x.id,name:x.name,description:x.short_description||x.description,img:x.img,console:x.console,platform:x.platform,genre:x.genre,access_level:x.access_level}));}
  if(type==='all'||type==='packs'){const r=await visibleContentPage(req,'packs',"status='published' AND (name LIKE ? OR COALESCE(short,'') LIKE ? OR COALESCE(description,'') LIKE ?)",[like,like,like],'created_at DESC',1,limit);out.packs=r.rows.map(x=>({id:x.id,name:x.name,short:x.short,description:x.description,img:x.img,price:x.price,old_price:x.old_price,access_level:x.access_level}));}
  if(type==='all'||type==='news'){const r=await visibleContentPage(req,'news',"status='published' AND (title LIKE ? OR COALESCE(summary,'') LIKE ? OR LOWER(COALESCE(content,'')) LIKE LOWER(?))",[like,like,like],'COALESCE(published_at,created_at) DESC',1,limit);out.news=r.rows.map(x=>({id:x.id,title:x.title,summary:x.summary,content:x.content,img:x.img,published_at:x.published_at,access_level:x.access_level}));}
  if(type==='all'||type==='tutorials'){const r=await visibleContentPage(req,'tutorials',"status='published' AND (title LIKE ? OR COALESCE(category,'') LIKE ? OR COALESCE(content,'') LIKE ?)",[like,like,like],'COALESCE(published_at,created_at) DESC',1,limit);out.tutorials=r.rows.map(x=>({id:x.id,title:x.title,category:x.category,content:x.content,img:x.img,published_at:x.published_at,access_level:x.access_level}));}
  res.json(out);
});

app.post('/api/favorites/:gameId',requireAuth,async(req,res)=>{const gameId=clean(req.params.gameId,100).trim();const game=await db.get("SELECT id,access_level FROM games WHERE id=? AND status='published'",[gameId]);if(!game||!(await canAccessContent(req,'games',game,'view')))return send(res,404,'GAME_NOT_FOUND');await db.run('INSERT INTO favorites (user_id,game_id) VALUES (?,?) ON CONFLICT(user_id,game_id) DO NOTHING',[req.user.id,gameId]);await awardAchievement(req.user.id,'first_favorite');res.json({ok:true})});
app.delete('/api/favorites/:gameId',requireAuth,async(req,res)=>{await db.run('DELETE FROM favorites WHERE user_id=? AND game_id=?',[req.user.id,req.params.gameId]);res.json({ok:true})});
app.get('/api/favorites',requireAuth,async(req,res)=>{const {page,limit}=pageParams(req,24,100);const candidates=await db.all('SELECT g.id,g.access_level,f.created_at FROM games g JOIN favorites f ON f.game_id=g.id WHERE f.user_id=? ORDER BY f.created_at DESC',[req.user.id]);const visible=await filterContentRowsForViewer(req,'games',candidates,'view');const total=visible.length,ids=visible.slice((page-1)*limit,(page-1)*limit+limit).map(x=>String(x.id));const full=ids.length?await db.all(`SELECT g.* FROM games g WHERE g.id IN (${ids.map(()=>'?').join(',')})`,ids):[];const byId=new Map(full.map(x=>[String(x.id),x]));const rows=await Promise.all(ids.map(id=>byId.get(id)).filter(Boolean).map(x=>sanitizeContentForViewer(req,'games',x)));pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows))});
app.get('/api/favorites/status/:gameId',requireAuth,async(req,res)=>{const gameId=clean(req.params.gameId,100).trim();const row=await db.get('SELECT 1 FROM favorites WHERE user_id=? AND game_id=?',[req.user.id,gameId]);res.json({favorite:Boolean(row)})});
app.post('/api/favorites/merge',requireAuth,async(req,res)=>{const ids=[...new Set((Array.isArray(req.body?.game_ids)?req.body.game_ids:[]).slice(0,100).map(id=>clean(id,100).trim()).filter(Boolean))];let added=0;for(const id of ids){const game=await db.get("SELECT id,access_level FROM games WHERE id=? AND status='published'",[id]);if(game&&await canAccessContent(req,'games',game,'view')){await db.run('INSERT INTO favorites (user_id,game_id) VALUES (?,?) ON CONFLICT DO NOTHING',[req.user.id,id]);added++}}res.json({ok:true,count:added})});

app.get('/api/profile/orders',requireAuth,async(req,res)=>{const {page,limit,offset}=pageParams(req,20,100);const total=Number((await db.get('SELECT COUNT(*) count FROM orders WHERE user_id=?',[req.user.id]))?.count||0);const rows=await db.all('SELECT id,user_id,item_type,item_id,item_name,amount,status,gateway,ref_id,paid_at,approved_at,created_at,updated_at,delivery_status,delivery_code,delivery_channel,delivery_requested_at,delivery_reviewed_at FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?',[req.user.id,limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows))});
async function userOwnsPack(userId,packId){
 if(!userId||!packId)return false;
 return Boolean(await db.get('SELECT 1 FROM pack_ownership WHERE user_id=? AND pack_id=? LIMIT 1',[userId,packId])||await db.get("SELECT 1 FROM orders WHERE user_id=? AND item_type='pack' AND item_id=? AND status IN ('paid','completed') LIMIT 1",[userId,packId]));
}
async function grantPackContentEntitlements(tx,userId,packId,orderId){
 if(!userId||!packId||!orderId)return;
 await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT ?, 'game', pg.game_id, ?, ?, CURRENT_TIMESTAMP FROM pack_games pg WHERE pg.pack_id=? ON CONFLICT DO NOTHING",[userId,packId,orderId,packId]);
 await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT ?, 'tutorial', tp.tutorial_id, ?, ?, CURRENT_TIMESTAMP FROM tutorial_packs tp WHERE tp.pack_id=? ON CONFLICT DO NOTHING",[userId,packId,orderId,packId]);
}
async function canDownloadGameForUser(user,game,req=null){
 if(!user||user.status!=='active'||!game)return false;
 if(['owner','admin'].includes(user.role))return true;
 if(game.access_level==='vip')return req?canAccessContent(req,'games',game,'download'):false; // Preserve existing VIP permission checks.
 if(await db.get("SELECT 1 FROM pack_content_entitlements WHERE user_id=? AND content_type='game' AND content_id=? LIMIT 1",[user.id,game.id]))return true;
 const linked=await db.all("SELECT p.id,p.price,p.status FROM pack_games pg JOIN packs p ON p.id=pg.pack_id WHERE pg.game_id=?",[game.id]);
 const paid=linked.filter(p=>Number(p.price||0)>0);
 if(paid.length)return (await Promise.all(paid.map(p=>userOwnsPack(user.id,p.id)))).some(Boolean);
 if(game.access_mode==='pack')return false;
 return true;
}
app.get('/api/games/:id/downloads',requireAuth,async(req,res)=>{
 const game=await db.get("SELECT id,status,access_level FROM games WHERE id=?",[req.params.id]);
 if(!game||game.status!=='published'||!(await canDownloadGameForUser(req.user,game,req)))return send(res,404,'GAME_NOT_FOUND');
 const rows=await db.all("SELECT id,label FROM game_downloads WHERE game_id=? AND status='active' ORDER BY created_at,id",[game.id]);
 // Return opaque endpoint URLs only; never return the stored private URL itself.
 res.json(rows.map(row=>({id:row.id,label:row.label,download_url:`/api/games/${encodeURIComponent(game.id)}/downloads/${encodeURIComponent(row.id)}`})));
});
app.get('/api/games/:id/downloads/:downloadId',requireAuth,async(req,res)=>{
 const game=await db.get("SELECT id,status,access_level FROM games WHERE id=?",[req.params.id]);
 if(!game||game.status!=='published'||!(await canDownloadGameForUser(req.user,game,req)))return send(res,404,'DOWNLOAD_NOT_FOUND');
 const file=await db.get("SELECT private_url FROM game_downloads WHERE id=? AND game_id=? AND status='active'",[req.params.downloadId,game.id]);
 if(!file)return send(res,404,'DOWNLOAD_NOT_FOUND');
 if(!parsePrivateDownloadUrl(file.private_url))return send(res,410,'DOWNLOAD_UNAVAILABLE');
 res.setHeader('Cache-Control','no-store, private');return streamPrivateDownload(file.private_url,req,res);
});
app.get('/api/tutorials/:id/download',requireAuth,async(req,res)=>{
 const tutorial=await db.get("SELECT id,status,access_level,access_mode,private_url FROM tutorials WHERE id=?",[req.params.id]);
 if(!tutorial||tutorial.status!=='published'||!(await canAccessContent(req,'tutorials',tutorial,'download')))return send(res,404,'DOWNLOAD_NOT_FOUND');
 if(!tutorial.private_url||!parsePrivateDownloadUrl(tutorial.private_url))return send(res,404,'DOWNLOAD_NOT_FOUND');
 res.setHeader('Cache-Control','no-store, private');
 return streamPrivateDownload(tutorial.private_url,req,res);
});
app.get('/api/profile/packs/purchased',requireAuth,async(req,res)=>{const rows=await db.all("SELECT p.id,p.name,p.short,p.description,p.img,p.price,p.status,o.purchased_at,o.payment_order_id FROM pack_ownership o JOIN packs p ON p.id=o.pack_id WHERE o.user_id=? ORDER BY o.purchased_at DESC",[req.user.id]);res.json(rows)});
app.get('/api/profile/packs/:packId/ownership',requireAuth,async(req,res)=>{const packId=clean(req.params.packId,100).trim();const row=await db.get('SELECT 1 FROM pack_ownership WHERE user_id=? AND pack_id=? LIMIT 1',[req.user.id,packId])||await db.get("SELECT 1 FROM orders WHERE user_id=? AND item_type='pack' AND item_id=? AND status IN ('paid','completed') LIMIT 1",[req.user.id,packId]);res.json({owned:Boolean(row)})});
app.get('/api/profile/packs/:packId/delivery-order',requireAuth,async(req,res)=>{const packId=clean(req.params.packId,100).trim();const row=await db.get("SELECT id,item_name,status,created_at,paid_at,approved_at FROM orders WHERE user_id=? AND item_type='pack' AND item_id=? AND status IN ('paid','completed') ORDER BY created_at DESC LIMIT 1",[req.user.id,packId]);if(!row)return send(res,404,'ORDER_NOT_FOUND');res.json({id:row.id,item_name:row.item_name,status:row.status,purchased_at:row.paid_at||row.approved_at||row.created_at})});
app.get('/api/profile/tickets',requireAuth,async(req,res)=>{const {page,limit,offset}=pageParams(req,20,100);const total=Number((await db.get('SELECT COUNT(*) count FROM tickets WHERE user_id=?',[req.user.id]))?.count||0);const rows=await db.all('SELECT * FROM tickets WHERE user_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?',[req.user.id,limit,offset]);pageHeaders(res,page,limit,total).json(rows)});
app.post('/api/broken-links',requireAuth,async(req,res)=>{const gameId=clean(req.body?.game_id,100)||null,packId=clean(req.body?.pack_id,100)||null,reason=clean(req.body?.reason,2000);if(!reason)return send(res,422,'REASON_REQUIRED');let url=null;if(gameId){const item=await db.get('SELECT link FROM games WHERE id=?',[gameId]);if(!item)return send(res,404,'GAME_NOT_FOUND');url=clean(item.link,1000)||null;}if(packId){const item=await db.get('SELECT link FROM packs WHERE id=?',[packId]);if(!item)return send(res,404,'PACK_NOT_FOUND');url=clean(item.link,1000)||url;}const id='BL-'+crypto.randomBytes(5).toString('hex').toUpperCase();await db.run('INSERT INTO broken_links (id,user_id,game_id,pack_id,url,reason) VALUES (?,?,?,?,?,?)',[id,req.user.id,gameId,packId,url,reason]);await notify(req.user.id,'support','گزارش لینک ثبت شد','گزارش لینک خراب شما برای بررسی مدیریت ثبت شد.');res.status(201).json({ok:true,id})});
app.get('/api/profile/reviews',requireAuth,async(req,res)=>{const {page,limit,offset}=pageParams(req,20,100);const total=Number((await db.get('SELECT COUNT(*) count FROM reviews WHERE user_id=?',[req.user.id]))?.count||0);const rows=await db.all('SELECT * FROM reviews WHERE user_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?',[req.user.id,limit,offset]);pageHeaders(res,page,limit,total).json(rows)});
app.get('/api/notifications',requireAuth,async(req,res)=>{const {page,limit,offset}=pageParams(req,50,100);const total=Number((await db.get('SELECT COUNT(*) count FROM notifications WHERE user_id=?',[req.user.id]))?.count||0);const rows=await db.all('SELECT id,user_id,type,title,body,read_at,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?',[req.user.id,limit,offset]);pageHeaders(res,page,limit,total).json(rows)});
app.patch('/api/notifications/:id/read',requireAuth,async(req,res)=>{await db.run('UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?',[req.params.id,req.user.id]);res.json({ok:true})});
app.post('/api/notifications/read-all',requireAuth,async(req,res)=>{await db.run('UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE user_id=?',[req.user.id]);res.json({ok:true})});
app.get('/api/profile/achievements',requireAuth,async(req,res)=>{const rows=await db.all('SELECT a.code,a.name,a.description,a.icon,ua.created_at FROM user_achievements ua JOIN achievements a ON a.id=ua.achievement_id WHERE ua.user_id=? ORDER BY ua.created_at DESC',[req.user.id]);res.json(rows)});
app.get('/api/profile/stats',requireAuth,async(req,res)=>{const [f,o,r,a,v,club,wallet]=await Promise.all([db.get('SELECT COUNT(*) count FROM favorites WHERE user_id=?',[req.user.id]),db.get('SELECT COUNT(*) count FROM orders WHERE user_id=?',[req.user.id]),db.get('SELECT COUNT(*) count FROM reviews WHERE user_id=?',[req.user.id]),db.get('SELECT COUNT(*) count FROM user_achievements WHERE user_id=?',[req.user.id]),db.get('SELECT COUNT(*) count FROM recently_viewed WHERE user_id=?',[req.user.id]),db.get('SELECT xp_balance,current_level FROM club_profiles WHERE user_id=?',[req.user.id]),db.get('SELECT balance FROM club_coin_wallets WHERE user_id=?',[req.user.id])]);const xp=Number(club?.xp_balance||0),level=Number(club?.current_level||1),[currentRule,nextRule]=await Promise.all([db.get('SELECT xp_required FROM club_level_rules WHERE level=? AND is_active=1',[level]),db.get('SELECT xp_required FROM club_level_rules WHERE level=? AND is_active=1',[level+1])]);const levelBase=Number(currentRule?.xp_required||0),nextBase=nextRule?Number(nextRule.xp_required):null;res.json({favorites:Number(f?.count||0),orders:Number(o?.count||0),reviews:Number(r?.count||0),achievements:Number(a?.count||0),recentlyViewed:Number(v?.count||0),xp,level,coins:Number(wallet?.balance||0),levelXp:currentRule?Math.max(0,xp-levelBase):null,nextLevelXp:nextBase===null?null:Math.max(0,nextBase-levelBase)})});
app.get('/api/profile/recently-viewed',requireAuth,async(req,res)=>{const candidates=await db.all("SELECT g.id,g.access_level,v.viewed_at FROM recently_viewed v JOIN games g ON g.id=v.game_id WHERE v.user_id=? AND g.status='published' ORDER BY v.viewed_at DESC",[req.user.id]);const visible=await filterContentRowsForViewer(req,'games',candidates,'view');const ids=visible.slice(0,12).map(x=>String(x.id));const full=ids.length?await db.all(`SELECT * FROM games WHERE id IN (${ids.map(()=>'?').join(',')})`,ids):[];const byId=new Map(full.map(x=>[String(x.id),x]));res.json(await Promise.all(ids.map(id=>byId.get(id)).filter(Boolean).map(x=>sanitizeContentForViewer(req,'games',x))))});
app.post('/api/games/:id/view',requireAuth,async(req,res)=>{const g=await db.get("SELECT id,access_level FROM games WHERE id=? AND status='published'",[req.params.id]);if(!g||!(await canAccessContent(req,'games',g,'view')))return send(res,404,'NOT_FOUND');await recordGameView(req.user.id,g.id);res.json({ok:true})});
app.get('/api/settings/notifications',requireAuth,async(req,res)=>res.json(await db.get('SELECT * FROM user_settings WHERE user_id=?',[req.user.id])||{}));
app.patch('/api/settings/notifications',requireAuth,async(req,res)=>{const a=req.body||{};await db.run('INSERT INTO user_settings (user_id,support_notifications,order_notifications,content_notifications) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET support_notifications=EXCLUDED.support_notifications,order_notifications=EXCLUDED.order_notifications,content_notifications=EXCLUDED.content_notifications',[req.user.id,!!a.support_notifications,!!a.order_notifications,!!a.content_notifications]);res.json({ok:true})});

app.get('/api/push/public-key',requireAuth,async(_req,res)=>res.json({enabled:PUSH_ENABLED,publicKey:PUSH_ENABLED?VAPID_PUBLIC_KEY:null}));
app.post('/api/push/subscribe',requireAuth,async(req,res)=>{if(!PUSH_ENABLED)return send(res,503,'PUSH_NOT_CONFIGURED');const s=req.body?.subscription;if(!s?.endpoint||typeof s.endpoint!=='string'||s.endpoint.length>2000||!s?.keys?.p256dh||!s?.keys?.auth)return send(res,422,'INVALID_SUBSCRIPTION');const endpoint=clean(s.endpoint,2000);const endpointHash=crypto.createHash('sha256').update(endpoint).digest('hex');await db.run('INSERT INTO push_subscriptions (id,user_id,endpoint,endpoint_hash,p256dh,auth) VALUES (?,?,?,?,?,?) ON CONFLICT(endpoint_hash) DO UPDATE SET user_id=EXCLUDED.user_id,endpoint=EXCLUDED.endpoint,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,updated_at=CURRENT_TIMESTAMP',[crypto.randomUUID(),req.user.id,endpoint,endpointHash,clean(s.keys.p256dh,500),clean(s.keys.auth,500)]);res.json({ok:true});});
app.delete('/api/push/subscribe',requireAuth,async(req,res)=>{const endpoint=clean(req.body?.endpoint,2000);await db.run('DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?',[req.user.id,endpoint]);res.json({ok:true});});
app.post('/api/analytics/event',analyticsLimiter,async(req,res)=>{
 const name=clean(req.body?.name,80).trim().toLowerCase();if(!ANALYTICS_EVENT_NAMES.has(name))return send(res,422,'INVALID_EVENT_NAME');
 const rawMeta=req.body?.meta&&typeof req.body.meta==='object'&&!Array.isArray(req.body.meta)?req.body.meta:{},meta={};
 for(const [key,value] of Object.entries(rawMeta).slice(0,20)){if(!ANALYTICS_META_KEYS.has(key))continue;if(typeof value==='string')meta[key]=clean(value,120);else if(typeof value==='number'&&Number.isFinite(value))meta[key]=value;else if(typeof value==='boolean')meta[key]=value;}
 const uid=await sessionUser(req),page=clean(req.body?.page,300).split(/[?#]/)[0];
 await db.run('INSERT INTO analytics_events (id,user_id,event_name,page,meta) VALUES (?,?,?,?,?)',[crypto.randomUUID(),uid?.id||null,name,page.startsWith('/')?page:'',JSON.stringify(meta)]);res.json({ok:true});
});
app.get('/api/analytics/summary',requireOwner,async(req,res)=>{
 const days=Math.min(90,Math.max(1,Number(req.query.days)||30)),since=new Date(Date.now()-days*86400000).toISOString();
 const [events,users,orders,pendingVipOrdersNow,activeVip,vipGrants,incentivePlans,incentiveParts,incentiveRewards,incentivePendingDelivery,incentiveFailures,activeBadges,badgeRequests,badgeGrants,top]=await Promise.all([
  db.get('SELECT COUNT(*) count FROM analytics_events WHERE created_at>=?',[since]),
  db.get('SELECT COUNT(*) count FROM users WHERE created_at>=?',[since]),
  db.get("SELECT COUNT(*) total_orders,SUM(CASE WHEN status IN ('paid','completed') AND gateway<>'free' AND amount>0 AND ref_id IS NOT NULL THEN 1 ELSE 0 END) paid_orders,COALESCE(SUM(CASE WHEN status IN ('paid','completed') AND gateway<>'free' AND amount>0 AND ref_id IS NOT NULL THEN amount ELSE 0 END),0) revenue,SUM(CASE WHEN item_type='vip' AND gateway='free' AND status='completed' THEN 1 ELSE 0 END) free_vip_activations,SUM(CASE WHEN item_type='vip' AND status='pending' THEN 1 ELSE 0 END) pending_vip_orders,SUM(CASE WHEN item_type='vip' AND status IN ('cancelled','rejected') THEN 1 ELSE 0 END) failed_vip_orders,SUM(CASE WHEN item_type='vip' AND status IN ('paid','completed') AND gateway<>'free' AND amount>0 AND ref_id IS NOT NULL THEN 1 ELSE 0 END) vip_paid_orders,COALESCE(SUM(CASE WHEN item_type='vip' AND status IN ('paid','completed') AND gateway<>'free' AND amount>0 AND ref_id IS NOT NULL THEN amount ELSE 0 END),0) vip_revenue FROM orders WHERE created_at>=?",[since]),
  db.get("SELECT COUNT(*) count FROM orders WHERE item_type='vip' AND status='pending'"),
  db.all("SELECT starts_at,expires_at FROM vip_grants WHERE status='active' AND revoked_at IS NULL"),
  db.get("SELECT SUM(CASE WHEN created_at>=? THEN 1 ELSE 0 END) created_period,SUM(CASE WHEN status='revoked' AND revoked_at>=? THEN 1 ELSE 0 END) revoked_period,SUM(CASE WHEN status='expired' AND updated_at>=? THEN 1 ELSE 0 END) expired_period FROM vip_grants",[since,since,since]),
  db.get("SELECT COUNT(*) count FROM incentive_plans WHERE status='active'"),
  db.get("SELECT SUM(CASE WHEN status IN ('pending_review','needs_info') THEN 1 ELSE 0 END) pending_review,SUM(CASE WHEN status='completed' AND updated_at>=? THEN 1 ELSE 0 END) completed_period FROM incentive_participations",[since]),
  db.get("SELECT SUM(CASE WHEN event_type IN ('reward_issued','reward_claimed','custom_reward_delivered') THEN 1 ELSE 0 END) issued_period,SUM(CASE WHEN event_type='grant_revoked' THEN 1 ELSE 0 END) revoked_period,SUM(CASE WHEN event_type='grant_expired' THEN 1 ELSE 0 END) expired_period FROM incentive_reward_events WHERE created_at>=?",[since]),
  db.get("SELECT COUNT(*) count FROM incentive_reward_grants WHERE status='pending_delivery'"),
  db.get("SELECT COUNT(*) count FROM incentive_reward_events WHERE event_type='grant_failed' AND created_at>=?",[since]),
  db.all("SELECT starts_at,expires_at FROM blue_badge_grants WHERE status='active' AND revoked_at IS NULL"),
  db.get("SELECT SUM(CASE WHEN status IN ('pending','needs_info') THEN 1 ELSE 0 END) pending_now,SUM(CASE WHEN reviewed_at>=? THEN 1 ELSE 0 END) reviewed_period FROM blue_badge_requests",[since]),
  db.get("SELECT SUM(CASE WHEN created_at>=? THEN 1 ELSE 0 END) created_period,SUM(CASE WHEN status='revoked' AND revoked_at>=? THEN 1 ELSE 0 END) revoked_period,SUM(CASE WHEN status='expired' AND updated_at>=? THEN 1 ELSE 0 END) expired_period FROM blue_badge_grants",[since,since,since]),
  db.all('SELECT event_name,COUNT(*) count FROM analytics_events WHERE created_at>=? GROUP BY event_name ORDER BY count DESC LIMIT 10',[since])
 ]);
 const n=v=>Number(v||0);res.json({days,period_start:since,timezone:'UTC',database_timezone_verified:false,generated_at:new Date().toISOString(),events:n(events?.count),users:n(users?.count),orders:n(orders?.total_orders),paid_orders:n(orders?.paid_orders),revenue:n(orders?.revenue),free_vip_activations:n(orders?.free_vip_activations),pending_vip_orders:n(pendingVipOrdersNow?.count),failed_vip_orders:n(orders?.failed_vip_orders),vip_paid_orders:n(orders?.vip_paid_orders),vip_revenue:n(orders?.vip_revenue),vip_active:activeVip.filter(g=>vipGrantWindowActive(g.starts_at,g.expires_at)).length,vip_grants_created:n(vipGrants?.created_period),vip_revoked:n(vipGrants?.revoked_period),vip_expired:n(vipGrants?.expired_period),incentive_active_plans:n(incentivePlans?.count),incentive_pending_review:n(incentiveParts?.pending_review),incentive_completed:n(incentiveParts?.completed_period),incentive_rewards_issued:n(incentiveRewards?.issued_period),incentive_rewards_pending_delivery:n(incentivePendingDelivery?.count),incentive_rewards_revoked:n(incentiveRewards?.revoked_period),incentive_rewards_expired:n(incentiveRewards?.expired_period),incentive_grant_failures:n(incentiveFailures?.count),blue_badge_active:activeBadges.filter(g=>vipGrantWindowActive(g.starts_at,g.expires_at)).length,blue_badge_pending:n(badgeRequests?.pending_now),blue_badge_reviewed:n(badgeRequests?.reviewed_period),blue_badge_grants_created:n(badgeGrants?.created_period),blue_badge_revoked:n(badgeGrants?.revoked_period),blue_badge_expired:n(badgeGrants?.expired_period),top});
});

app.get('/api/orders/by-delivery-code/:code',requireAuth,async(req,res)=>{const code=clean(req.params.code,32).trim().toUpperCase();if(!/^GT-[A-Z0-9]{8}$/.test(code))return send(res,422,'INVALID_DELIVERY_CODE');const o=await db.get("SELECT id,item_name,amount,status,delivery_code,delivery_channel,delivery_status,delivery_requested_at,delivery_reviewed_at,ref_id,created_at FROM orders WHERE delivery_code=? AND user_id=? LIMIT 1",[code,req.user.id]);if(!o)return send(res,404,'DELIVERY_CODE_NOT_FOUND');res.json({payment_status:o.status,delivery_status:o.delivery_status,order:o});});
app.post('/api/orders',requireAuth,async(req,res)=>{
 const b=req.body||{},itemType=clean(b.item_type,30).trim(),itemId=clean(b.item_id,100).trim();
 if(itemType!=='pack'||!itemId)return send(res,422,'ITEM_REQUIRED');
 const item=await db.get("SELECT id,name,price,status,access_level FROM packs WHERE id=?",[itemId]);
 if(!item||item.status!=='published')return send(res,404,'PACK_NOT_FOUND');
 if(!(await canAccessContent(req,'packs',item,'view')))return send(res,403,'VIP_REQUIRED');
 if(await userOwnsPack(req.user.id,item.id))return send(res,409,'PACK_ALREADY_OWNED');
 const amount=Number(item.price);
 if(amount<0||!Number.isSafeInteger(amount))return send(res,422,'INVALID_ORDER_AMOUNT');
 if(amount===0){
  const id=crypto.randomUUID();
  await db.transaction(async tx=>{
   await tx.run("INSERT INTO orders (id,user_id,customer_name,customer_contact,item_type,item_id,item_name,amount,status,gateway,ref_id,paid_at,approved_at,receipt,note) VALUES (?,?,?,?,?,?,?,0,'completed','free','FREE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?,?)",[id,req.user.id,req.user.username,req.user.email,itemType,item.id,item.name,clean(b.receipt,500),clean(b.note,1000)]);
   await tx.run('INSERT INTO pack_ownership (user_id,pack_id,payment_order_id,purchased_at) VALUES (?,?,?,CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING',[req.user.id,item.id,id]);
   await grantPackContentEntitlements(tx,req.user.id,item.id,id);
  });
  await awardAchievement(req.user.id,'first_order');
  return res.status(201).json({ok:true,id,amount:0,item_name:item.name,free:true,owned:true});
 }
 const pending=await db.get("SELECT id,amount,item_name FROM orders WHERE user_id=? AND item_type='pack' AND item_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1",[req.user.id,item.id]);
 if(pending)return res.json({ok:true,id:pending.id,amount:Number(pending.amount),item_name:pending.item_name,existing:true});
 const id=crypto.randomUUID();
 await db.run('INSERT INTO orders (id,user_id,customer_name,customer_contact,item_type,item_id,item_name,amount,status,receipt,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)',[id,req.user.id,req.user.username,req.user.email,itemType,item.id,item.name,amount,'pending',clean(b.receipt,500),clean(b.note,1000)]);
 await awardAchievement(req.user.id,'first_order');res.status(201).json({ok:true,id,amount,item_name:item.name});
});

app.post('/api/vip-orders',requireAuth,async(req,res)=>{
 await expireAccessGrantsOnce();
 const planId=clean(req.body?.plan_id,191).trim();
 if(!planId)return send(res,422,'VIP_PLAN_REQUIRED');
 const plan=await db.get("SELECT id,name,description,default_duration_days,price_amount,permissions_json,version,reward_request_mode,reward_issuance_mode FROM vip_plans WHERE id=? AND status='active'",[planId]);
 if(!plan)return send(res,404,'VIP_PLAN_NOT_FOUND');
 const amount=Number(plan.price_amount||0),duration=plan.default_duration_days==null?null:Number(plan.default_duration_days);
 if(!Number.isSafeInteger(amount)||amount<0||amount>1000000000000)return send(res,422,'INVALID_VIP_PRICE');
 if(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>3650))return send(res,409,'INVALID_VIP_DURATION');
 let rawPermissions;try{rawPermissions=JSON.parse(plan.permissions_json||'{}')}catch{return send(res,409,'VIP_PLAN_CONFIGURATION_INVALID')}
 const checked=await validateVipPermissions(rawPermissions);if(!checked||checked.error)return send(res,409,'VIP_PLAN_CONFIGURATION_INVALID');
 const checkoutKey=String(req.user.id)+':'+String(plan.id)+(amount===0?':free':':paid');
 const pending=await db.get("SELECT id,amount,item_name FROM orders WHERE user_id=? AND item_type='vip' AND item_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1",[req.user.id,plan.id]);if(pending)return res.json({ok:true,id:pending.id,amount:Number(pending.amount),item_name:pending.item_name,existing:true});
 if(amount===0){const existingFree=await db.get("SELECT id,amount,item_name FROM orders WHERE vip_checkout_key=? AND item_type='vip' AND gateway='free' ORDER BY created_at DESC LIMIT 1",[checkoutKey]);if(existingFree){const grant=await db.get("SELECT id,status,starts_at,expires_at FROM vip_grants WHERE purchase_order_id=? ORDER BY created_at DESC LIMIT 1",[existingFree.id]);if(grant&&grant.status==='active'&&(!grant.expires_at||!Number.isFinite(Date.parse(grant.expires_at))||Date.parse(grant.expires_at)>Date.now()))return res.json({ok:true,id:existingFree.id,amount:0,item_name:existingFree.item_name,free:true,activated:true,starts_at:grant.starts_at,expires_at:grant.expires_at,existing:true});await db.run('UPDATE orders SET vip_checkout_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND vip_checkout_key=?',[existingFree.id,checkoutKey]);}}
 const active=await db.all("SELECT starts_at,expires_at FROM vip_grants WHERE user_id=? AND plan_id=? AND status='active' AND revoked_at IS NULL",[req.user.id,plan.id]);
 const now=Date.now(),malformedGrantWindow=active.some(g=>!Number.isFinite(Date.parse(g.starts_at))||(g.expires_at&&!Number.isFinite(Date.parse(g.expires_at))));if(malformedGrantWindow)return send(res,409,'VIP_GRANT_WINDOW_INVALID');const valid=active.filter(g=>!g.expires_at||Date.parse(g.expires_at)>now);
 if(valid.some(g=>!g.expires_at))return send(res,409,'VIP_PLAN_ALREADY_ACTIVE_PERMANENT');
 if(amount===0&&valid.length)return send(res,409,'VIP_PLAN_ALREADY_ACTIVE');
 const futureEnds=valid.map(g=>Date.parse(g.expires_at)).filter(t=>Number.isFinite(t)&&t>now);
 const startAt=new Date(futureEnds.length?Math.max(...futureEnds):now).toISOString();
 const expiresAt=duration===null?null:new Date(Date.parse(startAt)+duration*86400000).toISOString();
 const snapshot={snapshot_version:1,plan_version:Number(plan.version||1),plan_id:plan.id,plan_name:plan.name,description:plan.description,price_amount:amount,reward_request_mode:plan.reward_request_mode,reward_issuance_mode:plan.reward_issuance_mode,permissions:checked.permissions,duration_days:duration,starts_at:startAt,expires_at:expiresAt,captured_at:new Date().toISOString()};
 const id=crypto.randomUUID();
 if(amount===0){
  try{await db.transaction(async tx=>{
   await tx.run("INSERT INTO orders (id,user_id,customer_name,customer_contact,item_type,item_id,item_name,amount,status,gateway,authority,ref_id,paid_at,approved_at,entitlement_snapshot_json,vip_checkout_key) VALUES (?,?,?,?,?,?,?,0,'completed','free',NULL,'FREE',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?,?)",[id,req.user.id,req.user.username,req.user.email,'vip',plan.id,plan.name,JSON.stringify(snapshot),checkoutKey]);
   await tx.run("INSERT INTO vip_grants (id,user_id,plan_id,purchase_order_id,source,status,starts_at,expires_at,permissions_json,issued_by,plan_snapshot_json) VALUES (?,?,?,?,'free','active',?,?,?,'system',?)",[crypto.randomUUID(),req.user.id,plan.id,id,startAt,expiresAt,JSON.stringify(checked.permissions),JSON.stringify(snapshot)]);
   await queueNotification(tx,{userId:req.user.id,type:'order',title:'طرح رایگان VIP فعال شد',body:'دسترسی طرح «'+plan.name+'» در حساب شما فعال شد.',eventKey:`vip:free-activation:${id}`});
  });}catch(error){if(error?.code==='ER_DUP_ENTRY'||/unique constraint|duplicate entry/i.test(String(error?.message||''))){const existing=await db.get("SELECT id,item_name FROM orders WHERE vip_checkout_key=? AND gateway='free'",[checkoutKey]);if(existing){const grant=await db.get("SELECT starts_at,expires_at FROM vip_grants WHERE purchase_order_id=? AND status='active'",[existing.id]);if(grant)return res.json({ok:true,id:existing.id,free:true,activated:true,starts_at:grant.starts_at,expires_at:grant.expires_at,existing:true});}}console.error('Free VIP activation failed:',error?.message||error);return send(res,409,'VIP_ACTIVATION_CONFLICT')}
  return res.status(201).json({ok:true,id,free:true,activated:true,starts_at:startAt,expires_at:expiresAt});
 }
 try{await db.run('INSERT INTO orders (id,user_id,customer_name,customer_contact,item_type,item_id,item_name,amount,status,entitlement_snapshot_json,vip_checkout_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)',[id,req.user.id,req.user.username,req.user.email,'vip',plan.id,plan.name,amount,'pending',JSON.stringify(snapshot),checkoutKey]);}catch(error){if(error?.code==='ER_DUP_ENTRY'||/unique constraint|duplicate entry/i.test(String(error?.message||''))){const existing=await db.get("SELECT id,amount,item_name FROM orders WHERE user_id=? AND item_type='vip' AND item_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1",[req.user.id,plan.id]);if(existing)return res.json({ok:true,id:existing.id,amount:Number(existing.amount),item_name:existing.item_name,existing:true});}console.error('VIP order creation failed:',error?.message||error);return send(res,409,'VIP_ORDER_CREATE_CONFLICT')}
 res.status(201).json({ok:true,id,amount,item_name:plan.name,renewal:futureEnds.length>0,starts_at:startAt,expires_at:expiresAt});
});

// ---------------- ZarinPal payments ----------------
app.get('/api/payments/zarinpal/status', async (_req, res) => {
  const enabled = Boolean(String(process.env.ZARINPAL_MERCHANT_ID || '').trim());
  res.json({enabled, gateway:'zarinpal', currency:String(process.env.ZARINPAL_CURRENCY || 'toman').toLowerCase()});
});


function deliveryContacts(){
  return {
    telegram1:{name:process.env.DELIVERY_TELEGRAM_1_NAME||'@Jinx_xe',url:process.env.DELIVERY_TELEGRAM_1_URL||'https://t.me/Jinx_xe'},
    telegram2:{name:process.env.DELIVERY_TELEGRAM_2_NAME||'@Thanos_XX',url:process.env.DELIVERY_TELEGRAM_2_URL||'https://t.me/Thanos_XX'},
    rubika1:{name:process.env.DELIVERY_RUBIKA_1_NAME||'@ZYRON_X',url:process.env.DELIVERY_RUBIKA_1_URL||'https://rubika.ir/ZYRON_X'},
    rubika2:{name:(process.env.DELIVERY_RUBIKA_2_NAME||'@VEXOR_XXX').trim(),url:(process.env.DELIVERY_RUBIKA_2_URL||'https://rubika.ir/VEXOR_XXX').trim()}
  };
}
function makeDeliveryCode(){
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out='GT-';
  const bytes=crypto.randomBytes(8);
  for(let i=0;i<8;i++) out+=alphabet[bytes[i]%alphabet.length];
  return out;
}
app.get('/api/delivery/contacts', async (_req,res)=>res.json(deliveryContacts()));
app.post('/api/orders/:id/delivery-request', requireAuth, async (req,res)=>{
  const order=await db.get("SELECT id,status FROM orders WHERE id=? AND user_id=? AND item_type='pack' LIMIT 1",[clean(req.params.id,191).trim(),req.user.id]);
  if(!order)return send(res,404,'ORDER_NOT_FOUND');
  if(!['paid','completed'].includes(order.status))return send(res,409,'ORDER_NOT_PAID');
  return send(res,410,'IN_SITE_PACK_ACCESS_ONLY');
});
app.post('/api/orders/:id/delivery-channel', requireAuth, async (req,res)=>{
  const order=await db.get('SELECT id,item_type FROM orders WHERE id=? AND user_id=?',[clean(req.params.id,191).trim(),req.user.id]);
  if(!order)return send(res,404,'ORDER_NOT_FOUND');
  if(order.item_type==='pack')return send(res,410,'IN_SITE_PACK_ACCESS_ONLY');
  return send(res,410,'LEGACY_DELIVERY_DISABLED');
});
app.get('/api/orders/:id/delivery-status', requireAuth, async (req,res)=>{
  const o=await db.get("SELECT id,item_name,status,delivery_code,delivery_channel,delivery_status,delivery_requested_at,delivery_reviewed_at FROM orders WHERE id=? AND user_id=?",[req.params.id,req.user.id]);
  if(!o)return send(res,404,'ORDER_NOT_FOUND');
  res.json(o);
});

app.post('/api/orders/:id/pay', requireAuth, async (req, res) => {
  const result = await startZarinpalPayment({
    db, user: req.user, orderId: req.params.id, requestPayment, getPaymentGatewayUrl,
    paymentErrorCode, activePaymentLocks
  });
  return res.status(result.status).json(result.body);
});
app.get('/api/payments/zarinpal/callback', async (req, res) => {
  const authority = clean(req.query?.Authority, 100).trim();
  const status = clean(req.query?.Status, 30).trim().toUpperCase();
  const fail = (code='PAYMENT_FAILED') => res.redirect(`/?payment=failed&reason=${encodeURIComponent(code)}`);
  if (!authority) return fail('MISSING_AUTHORITY');

  const order = await db.get("SELECT * FROM orders WHERE gateway='zarinpal' AND authority=? LIMIT 1", [authority]);
  if (!order) return fail('ORDER_NOT_FOUND');
  if (['paid','completed'].includes(order.status)) return res.redirect(`/?payment=success&order=${encodeURIComponent(order.id)}`);
  if (status !== 'OK') {
    const cancelled=await db.run("UPDATE orders SET status='cancelled',vip_checkout_key=NULL,updated_at=CURRENT_TIMESTAMP,note=CONCAT(COALESCE(note,''), ?) WHERE id=? AND status='pending'", ['\nپرداخت در زرین‌پال لغو شد.', order.id]);
    if (order.user_id&&Number(cancelled?.affectedRows??cancelled?.changes??cancelled?.rowCount??0)>0) {
      await db.transaction(tx=>queueNotification(tx,{userId:order.user_id,type:'order',title:'پرداخت لغو شد',body:`پرداخت سفارش ${order.item_name || ''} تکمیل نشد.`,eventKey:`order:cancelled:${order.id}`}));
      await notifyRubikaUser(order.user_id, `پرداخت سفارش ${order.item_name || ''} لغو شد.\nکد سفارش: ${order.id}`).catch(err => console.error('Rubika payment cancellation notification failed', err?.message || err));
    }
    return fail('CANCELLED');
  }

  try {
    let vipPurchaseSnapshot=null;
    if(order.item_type==='vip'){
      let snapshot;try{snapshot=JSON.parse(order.entitlement_snapshot_json||'null')}catch{snapshot=null}
      if(!snapshot||snapshot.snapshot_version!==1||!snapshot.plan_id||!Number.isFinite(Date.parse(snapshot.starts_at)))throw new Error('VIP_PURCHASE_SNAPSHOT_INVALID');
      const duration=snapshot.duration_days==null?null:Number(snapshot.duration_days);
      if(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>3650))throw new Error('VIP_PURCHASE_DURATION_INVALID');
      const checked=await validateVipPermissions(snapshot.permissions);
      if(!checked||checked.error)throw new Error('VIP_PURCHASE_PERMISSIONS_INVALID');
      const startTime=Math.max(Date.now(),Date.parse(snapshot.starts_at));
      vipPurchaseSnapshot={plan_id:String(snapshot.plan_id),permissions:checked.permissions,starts_at:new Date(startTime).toISOString(),expires_at:duration===null?null:new Date(startTime+duration*86400000).toISOString(),plan_snapshot_json:JSON.stringify({...snapshot,permissions:checked.permissions,starts_at:new Date(startTime).toISOString(),expires_at:duration===null?null:new Date(startTime+duration*86400000).toISOString()})};
    }
    const verified = await verifyPayment({authority, amount:Number(order.amount)});
    if(!verified?.refId || !String(verified.refId).trim())throw new Error('ZARINPAL_REFERENCE_MISSING');
    // The payment transition and permanent ownership grant commit together.
    // Only the first pending callback may finalize the order; unique ownership keys
    // make retries/concurrent callbacks idempotent on MySQL, PostgreSQL and SQLite.
    const transition = await db.transaction(async tx => {
      const result = await tx.run("UPDATE orders SET status='paid',vip_checkout_key=NULL,ref_id=?,paid_at=CURRENT_TIMESTAMP,approved_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND gateway='zarinpal' AND authority=? AND status='pending'", [verified.refId, order.id, authority]);
      const changed = Number(result?.affectedRows ?? result?.changes ?? result?.rowCount ?? 0);
      if (changed === 1 && order.item_type === 'pack' && order.user_id) {
        await tx.run('INSERT INTO pack_ownership (user_id,pack_id,payment_order_id,purchased_at) VALUES (?,?,?,CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING', [order.user_id, order.item_id, order.id]);
        await grantPackContentEntitlements(tx,order.user_id,order.item_id,order.id);
      } else if (changed === 1 && order.item_type === 'vip' && order.user_id) {
        if(!vipPurchaseSnapshot)throw new Error('VIP_PURCHASE_SNAPSHOT_MISSING');
        await tx.run("INSERT INTO vip_grants (id,user_id,plan_id,purchase_order_id,source,status,starts_at,expires_at,permissions_json,issued_by,plan_snapshot_json) VALUES (?,?,?,?,'purchase','active',?,?,?,'system',?)",[crypto.randomUUID(),order.user_id,vipPurchaseSnapshot.plan_id,order.id,vipPurchaseSnapshot.starts_at,vipPurchaseSnapshot.expires_at,JSON.stringify(vipPurchaseSnapshot.permissions),vipPurchaseSnapshot.plan_snapshot_json]);
      }
      if(changed===1&&order.user_id){const vipRenewal=order.item_type==='vip'&&vipPurchaseSnapshot?.starts_at&&Date.parse(vipPurchaseSnapshot.starts_at)>Date.now()+1000;await queueNotification(tx,{userId:order.user_id,type:'order',title:order.item_type==='vip'?(vipRenewal?'تمدید VIP موفق':'خرید VIP موفق'):'پرداخت موفق',body:order.item_type==='vip'?(vipRenewal?`تمدید طرح VIP «${order.item_name||''}» تأیید شد و پس از پایان اعتبار فعلی فعال می‌شود.`:`خرید طرح VIP «${order.item_name||''}» تأیید شد و دسترسی آن ثبت شد.`):`پرداخت سفارش ${order.item_name||''} با موفقیت تأیید شد.`,eventKey:`order:paid:${order.id}`});}
      return changed;
    });
    const affectedRows = Number(transition || 0);
    if (affectedRows === 1) {
      if (order.user_id) {
        await notifyRubikaUser(order.user_id, order.item_type==='vip'?`✅ پرداخت VIP با موفقیت تأیید شد.\nطرح: ${order.item_name||''}\nکد سفارش: ${order.id}`:`✅ پرداخت سفارش با موفقیت تأیید شد.\nپک: ${order.item_name || ''}\nکد سفارش: ${order.id}\nپس از بررسی، وضعیت تحویل از بخش سفارش‌ها قابل پیگیری است.`).catch(err => console.error('Rubika payment success notification failed', err?.message || err));
      }
      return res.redirect(`/?payment=success&order=${encodeURIComponent(order.id)}&ref=${encodeURIComponent(verified.refId || '')}`);
    }
    // A repeated/concurrent callback may arrive after another process already finalized the order.
    const latest = await db.get('SELECT status,authority,ref_id FROM orders WHERE id=?',[order.id]);
    if (['paid','completed'].includes(latest?.status) && latest?.authority === authority) {
      return res.redirect(`/?payment=success&order=${encodeURIComponent(order.id)}&ref=${encodeURIComponent(latest.ref_id || verified.refId || '')}`);
    }
    return fail('ORDER_STATE_CHANGED');
  } catch (e) {
    console.error('ZarinPal verification failed', paymentErrorCode(e), e?.details || e?.message);
    if (order.user_id) {
      await db.transaction(tx=>queueNotification(tx,{userId:order.user_id,type:'order',title:'تأیید پرداخت ناموفق',body:`تأیید پرداخت سفارش ${order.item_name || ''} انجام نشد. از پشتیبانی کمک بگیرید.`,eventKey:`order:verify-failed:${order.id}`})).catch(err=>console.error('Payment failure notification queue failed',err?.message||err));
      await notifyRubikaUser(order.user_id, `⚠️ تأیید پرداخت سفارش ${order.item_name || ''} ناموفق بود.\nکد سفارش: ${order.id}\nبرای پیگیری از پشتیبانی کمک بگیر.`).catch(err => console.error('Rubika payment failure notification failed', err?.message || err));
    }
    return fail('VERIFY_FAILED');
  }
});

app.post('/api/tickets',requireAuth,async(req,res)=>{const b=req.body||{};if(!b.subject||!b.description)return send(res,422,'INVALID_TICKET');const gameId=clean(b.game_id,100)||null,packId=clean(b.pack_id,100)||null;if(gameId&&!(await db.get('SELECT id FROM games WHERE id=?',[gameId])))return send(res,404,'GAME_NOT_FOUND');if(packId&&!(await db.get('SELECT id FROM packs WHERE id=?',[packId])))return send(res,404,'PACK_NOT_FOUND');const id='GT-'+crypto.randomBytes(4).toString('hex').toUpperCase();await db.run('INSERT INTO tickets (id,user_id,subject,type,description,game_id,pack_id,priority,status) VALUES (?,?,?,?,?,?,?,?,?)',[id,req.user.id,clean(b.subject,200),clean(b.type,50),clean(b.description,5000),gameId,packId,['low','normal','high','urgent'].includes(b.priority)?b.priority:'normal','investigating']);res.status(201).json({ok:true,id})});
app.get('/api/tickets/:id',requireAuth,async(req,res)=>{const t=await db.get('SELECT * FROM tickets WHERE id=? AND user_id=?',[req.params.id,req.user.id]);if(!t)return send(res,404,'NOT_FOUND');t.messages=await decorateBlueBadgeFlags(await db.all('SELECT m.*,u.username sender_username FROM ticket_messages m LEFT JOIN users u ON u.id=m.user_id WHERE m.ticket_id=? ORDER BY m.created_at',[t.id]));res.json((await decorateBlueBadgeFlags([t]))[0])});
app.post('/api/tickets/:id/messages',requireAuth,async(req,res)=>{
  const ticketId=clean(req.params.id,100).trim();
  const t=await db.get('SELECT * FROM tickets WHERE id=? AND user_id=?',[ticketId,req.user.id]);
  if(!t)return send(res,404,'NOT_FOUND');
  if(t.status==='closed')return send(res,409,'TICKET_CLOSED');
  const m=clean(req.body?.message,5000).trim();
  if(!m)return send(res,422,'MESSAGE_REQUIRED');
  await db.run('INSERT INTO ticket_messages (id,ticket_id,user_id,is_admin,message) VALUES (?,?,?,?,?)',[crypto.randomUUID(),t.id,req.user.id,0,m]);
  await db.run("UPDATE tickets SET status='investigating',updated_at=CURRENT_TIMESTAMP WHERE id=?",[t.id]);
  res.status(201).json({ok:true,message_id:(await db.get('SELECT id FROM ticket_messages WHERE ticket_id=? ORDER BY created_at DESC LIMIT 1',[t.id])).id,status:'investigating'});
});

async function ownsGame(userId,gameId){
 if(!userId||!gameId)return false;
 return Boolean(await db.get("SELECT 1 FROM pack_content_entitlements WHERE user_id=? AND content_type='game' AND content_id=? LIMIT 1",[userId,gameId])
   ||await db.get("SELECT 1 FROM orders WHERE user_id=? AND status IN ('paid','completed') AND ((item_type='game' AND item_id=?) OR (item_type='pack' AND EXISTS (SELECT 1 FROM pack_games pg WHERE pg.pack_id=orders.item_id AND pg.game_id=?))) LIMIT 1",[userId,gameId,gameId]));
}
async function ownsPack(userId,packId){return userOwnsPack(userId,packId)}

app.get('/api/games/:id/access',async(req,res)=>{
  const g=await db.get('SELECT id,pack,access_level FROM games WHERE id=? AND status=\'published\'',[req.params.id]);
  if(!g)return send(res,404,'NOT_FOUND');
  if(!(await canAccessContent(req,'games',g,'view')))return send(res,404,'NOT_FOUND');
  const u=await sessionUser(req);
  if(!u)return res.json({owned:false,pack_id:g.pack||null,delivery_url:null});
  const owned=await ownsGame(u.id,g.id);
  const packId=g.pack||null;
  res.json({owned,pack_id:packId,delivery_url:null});
});

// Voting requires an authenticated account. Each account can keep one rating per item.
app.post('/api/games/:id/rating',requireAuth,async(req,res)=>{
  const rating=Number(req.body?.rating);if(!Number.isInteger(rating)||rating<1||rating>5)return send(res,422,'INVALID_RATING');
  const target=await db.get("SELECT id,access_level FROM games WHERE id=? AND status='published'",[req.params.id]);if(!target)return send(res,404,'NOT_FOUND');if(!(await canAccessContent(req,'games',target,'view')))return send(res,403,'VIP_REQUIRED');
  await db.run('INSERT INTO ratings (user_id,game_id,rating) VALUES (?,?,?) ON CONFLICT(user_id,game_id) DO UPDATE SET rating=EXCLUDED.rating,updated_at=CURRENT_TIMESTAMP',[req.user.id,req.params.id,rating]);res.json({ok:true});
});
app.get('/api/games/:id/rating',async(req,res)=>{const target=await db.get("SELECT id,access_level FROM games WHERE id=? AND status='published'",[req.params.id]);if(!target||!(await canAccessContent(req,'games',target,'view')))return send(res,404,'NOT_FOUND');const a=await db.get('SELECT AVG(rating) avg,COUNT(*) count FROM ratings WHERE game_id=?',[req.params.id]);const u=await sessionUser(req);const m=u?await db.get('SELECT rating FROM ratings WHERE game_id=? AND user_id=?',[req.params.id,u.id]):null;res.json({average:Number(a?.avg||0),count:Number(a?.count||0),mine:m?.rating||null})});
app.post('/api/packs/:id/rating',requireAuth,async(req,res)=>{const rating=Number(req.body?.rating);if(!Number.isInteger(rating)||rating<1||rating>5)return send(res,422,'INVALID_RATING');const target=await db.get("SELECT id,access_level FROM packs WHERE id=? AND status='published'",[req.params.id]);if(!target)return send(res,404,'NOT_FOUND');if(!(await canAccessContent(req,'packs',target,'view')))return send(res,403,'VIP_REQUIRED');await db.run('INSERT INTO pack_ratings (user_id,pack_id,rating) VALUES (?,?,?) ON CONFLICT(user_id,pack_id) DO UPDATE SET rating=EXCLUDED.rating,updated_at=CURRENT_TIMESTAMP',[req.user.id,req.params.id,rating]);res.json({ok:true})});
app.get('/api/packs/:id/contents',async(req,res)=>{
 const packId=clean(req.params.id,191).trim(),user=await sessionUser(req);
 if(user&&user.status!=='active')return send(res,403,'ACCOUNT_BLOCKED');
 const pack=await db.get('SELECT id,name,short,description,img,price,status,access_level FROM packs WHERE id=?',[packId]);
 if(!pack||!(pack.status==='published'||await userOwnsPack(user?.id,packId)))return send(res,404,'PACK_NOT_FOUND');
 if(!(await canAccessContent(req,'packs',pack,'view')))return send(res,404,'PACK_NOT_FOUND');
 const safePack=await sanitizeContentForViewer(req,'packs',pack),owned=Boolean(user&&await userOwnsPack(user.id,packId));
 const gameRows=await db.all("SELECT g.id,g.name,g.short_description,g.description,g.img,g.platform,g.console,g.genre,g.year,g.version,g.status,g.access_level FROM pack_games pg JOIN games g ON g.id=pg.game_id WHERE pg.pack_id=? AND g.status='published' ORDER BY g.name",[packId]);
 const games=[];for(const game of gameRows){if(!(await canAccessContent(req,'games',game,'view')))continue;const downloadAllowed=await canDownloadGameForUser(user,game,req),safeGame=await sanitizeContentForViewer(req,'games',game);games.push({...safeGame,owned:downloadAllowed,locked:!downloadAllowed});}
 const tutorialRows=await db.all("SELECT t.id,t.title,t.description,t.content,t.category,t.img,t.status,t.access_level,t.access_mode,t.private_url FROM tutorial_packs tp JOIN tutorials t ON t.id=tp.tutorial_id WHERE tp.pack_id=? AND t.status='published' ORDER BY t.title",[packId]);
 const tutorials=[];for(const tutorial of tutorialRows){const viewAllowed=await canAccessContent(req,'tutorials',tutorial,'view'),downloadAllowed=viewAllowed&&await canAccessContent(req,'tutorials',tutorial,'download'),safeTutorial=await sanitizeContentForViewer(req,'tutorials',tutorial),entry={id:tutorial.id,title:tutorial.title,category:tutorial.category,img:tutorial.img,owned:viewAllowed,locked:!viewAllowed,download_available:Boolean(downloadAllowed&&tutorial.private_url)};if(viewAllowed){entry.content=safeTutorial.content||'';entry.description=safeTutorial.description||'';}tutorials.push(entry);}
 const extras=[]; // no empty section: current schema has no separate paid pack-extra catalogue.
 res.json({pack:{...safePack,owned},games,tutorials,extras});
});
app.get('/api/packs/:id/rating',async(req,res)=>{const target=await db.get("SELECT id,access_level FROM packs WHERE id=? AND status='published'",[req.params.id]);if(!target||!(await canAccessContent(req,'packs',target,'view')))return send(res,404,'NOT_FOUND');const a=await db.get('SELECT AVG(rating) avg,COUNT(*) count FROM pack_ratings WHERE pack_id=?',[req.params.id]);const u=await sessionUser(req);const m=u?await db.get('SELECT rating FROM pack_ratings WHERE pack_id=? AND user_id=?',[req.params.id,u.id]):null;res.json({average:Number(a?.avg||0),count:Number(a?.count||0),mine:m?.rating||null})});

app.post('/api/games/:id/reviews',requireAuth,async(req,res)=>{const body=clean(req.body?.body,3000);if(body.length<2)return send(res,422,'INVALID_REVIEW');const target=await db.get("SELECT id,access_level FROM games WHERE id=? AND status='published'",[req.params.id]);if(!target)return send(res,404,'NOT_FOUND');if(!(await canAccessContent(req,'games',target,'view')))return send(res,403,'VIP_REQUIRED');const id=crypto.randomUUID();await db.run('INSERT INTO reviews (id,user_id,game_id,body) VALUES (?,?,?,?)',[id,req.user.id,req.params.id,body]);await awardAchievement(req.user.id,'first_review');res.status(201).json({ok:true,id,status:'pending'});});
app.patch('/api/reviews/:id',requireAuth,async(req,res)=>{const body=clean(req.body?.body,3000);if(body.length<2)return send(res,422,'INVALID_REVIEW');const r=await db.get('SELECT * FROM reviews WHERE id=? AND user_id=?',[req.params.id,req.user.id]);if(!r)return send(res,404,'NOT_FOUND');await db.run("UPDATE reviews SET body=?,status='pending',updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?",[body,r.id,req.user.id]);res.json({ok:true,status:'pending'})});
app.delete('/api/reviews/:id',requireAuth,async(req,res)=>{const r=await db.get('SELECT id FROM reviews WHERE id=? AND user_id=?',[req.params.id,req.user.id]);if(!r)return send(res,404,'NOT_FOUND');await db.run('DELETE FROM review_reports WHERE review_id=?',[r.id]);await db.run('DELETE FROM reviews WHERE id=? AND user_id=?',[r.id,req.user.id]);res.json({ok:true})});
app.get('/api/games/:id/reviews',async(req,res)=>{const target=await db.get("SELECT id,access_level FROM games WHERE id=? AND status='published'",[req.params.id]);if(!target||!(await canAccessContent(req,'games',target,'view')))return send(res,404,'NOT_FOUND');const {page,limit,offset}=pageParams(req,20,100);const total=Number((await db.get("SELECT COUNT(*) count FROM reviews WHERE game_id=? AND status='approved'",[req.params.id]))?.count||0);const rows=await db.all("SELECT r.id,r.user_id,r.body,r.status,r.created_at,r.updated_at,u.username FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.game_id=? AND r.status='approved' ORDER BY r.created_at DESC LIMIT ? OFFSET ?",[req.params.id,limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows))});
app.post('/api/reviews/:id/report',requireAuth,async(req,res)=>{const reason=clean(req.body?.reason,500);if(!reason)return send(res,422,'REASON_REQUIRED');const r=await db.get('SELECT id FROM reviews WHERE id=? AND status=\'approved\'',[req.params.id]);if(!r)return send(res,404,'NOT_FOUND');if(await db.get('SELECT id FROM review_reports WHERE review_id=? AND user_id=?',[r.id,req.user.id]))return send(res,409,'ALREADY_REPORTED');await db.run('INSERT INTO review_reports (id,review_id,user_id,reason) VALUES (?,?,?,?)',[crypto.randomUUID(),r.id,req.user.id,reason]);res.json({ok:true})});

app.post('/api/packs/:id/reviews',requireAuth,async(req,res)=>{const body=clean(req.body?.body,3000);if(body.length<2)return send(res,422,'INVALID_REVIEW');const target=await db.get("SELECT id,access_level FROM packs WHERE id=? AND status='published'",[req.params.id]);if(!target)return send(res,404,'NOT_FOUND');if(!(await canAccessContent(req,'packs',target,'view')))return send(res,403,'VIP_REQUIRED');const id=crypto.randomUUID();await db.run('INSERT INTO pack_reviews (id,user_id,pack_id,body) VALUES (?,?,?,?)',[id,req.user.id,req.params.id,body]);res.status(201).json({ok:true,id,status:'pending'});});
app.patch('/api/pack-reviews/:id',requireAuth,async(req,res)=>{const body=clean(req.body?.body,3000);if(body.length<2)return send(res,422,'INVALID_REVIEW');const r=await db.get('SELECT * FROM pack_reviews WHERE id=? AND user_id=?',[req.params.id,req.user.id]);if(!r)return send(res,404,'NOT_FOUND');await db.run("UPDATE pack_reviews SET body=?,status='pending',updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?",[body,r.id,req.user.id]);res.json({ok:true,status:'pending'})});
app.delete('/api/pack-reviews/:id',requireAuth,async(req,res)=>{const r=await db.get('SELECT id FROM pack_reviews WHERE id=? AND user_id=?',[req.params.id,req.user.id]);if(!r)return send(res,404,'NOT_FOUND');await db.run('DELETE FROM pack_review_reports WHERE review_id=?',[r.id]);await db.run('DELETE FROM pack_reviews WHERE id=? AND user_id=?',[r.id,req.user.id]);res.json({ok:true})});
app.get('/api/packs/:id/reviews',async(req,res)=>{const target=await db.get("SELECT id,access_level FROM packs WHERE id=? AND status='published'",[req.params.id]);if(!target||!(await canAccessContent(req,'packs',target,'view')))return send(res,404,'NOT_FOUND');const {page,limit,offset}=pageParams(req,20,100);const total=Number((await db.get("SELECT COUNT(*) count FROM pack_reviews WHERE pack_id=? AND status='approved'",[req.params.id]))?.count||0);const rows=await db.all("SELECT r.id,r.user_id,r.body,r.status,r.created_at,r.updated_at,u.username FROM pack_reviews r JOIN users u ON u.id=r.user_id WHERE r.pack_id=? AND r.status='approved' ORDER BY r.created_at DESC LIMIT ? OFFSET ?",[req.params.id,limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows))});
app.post('/api/pack-reviews/:id/report',requireAuth,async(req,res)=>{const reason=clean(req.body?.reason,500);if(!reason)return send(res,422,'REASON_REQUIRED');const r=await db.get('SELECT id FROM pack_reviews WHERE id=? AND status=\'approved\'',[req.params.id]);if(!r)return send(res,404,'NOT_FOUND');if(await db.get('SELECT id FROM pack_review_reports WHERE review_id=? AND user_id=?',[r.id,req.user.id]))return send(res,409,'ALREADY_REPORTED');await db.run('INSERT INTO pack_review_reports (id,review_id,user_id,reason) VALUES (?,?,?,?)',[crypto.randomUUID(),r.id,req.user.id,reason]);res.json({ok:true})});

const upload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>{fs.mkdirSync(UPLOAD_DIR,{recursive:true});cb(null,UPLOAD_DIR)},filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase())}),limits:{fileSize:5*1024*1024},fileFilter:(_r,f,cb)=>cb(null,['image/png','image/jpeg','image/webp','image/gif'].includes(f.mimetype))});
function imageDimensions(b,mime){
  if(mime==='image/png'&&b.length>=24)return {width:b.readUInt32BE(16),height:b.readUInt32BE(20)};
  if(mime==='image/gif'&&b.length>=10)return {width:b.readUInt16LE(6),height:b.readUInt16LE(8)};
  if(mime==='image/webp'&&b.length>=30){const kind=b.subarray(12,16).toString();if(kind==='VP8X')return {width:1+b[24]+(b[25]<<8)+(b[26]<<16),height:1+b[27]+(b[28]<<8)+(b[29]<<16)};if(kind==='VP8 '&&b.length>=30){const w=b.readUInt16LE(26)&0x3fff,h=b.readUInt16LE(28)&0x3fff;return {width:w,height:h}}if(kind==='VP8L'&&b.length>=25){const w=1+(((b[21]|(b[22]<<8))&0x3fff)),h=1+(((b[22]>>6|(b[23]<<2)|(b[24]<<10))&0x3fff));return {width:w,height:h}}}
  if(mime==='image/jpeg'&&b.length>4){let i=2;while(i+9<b.length){if(b[i]!==0xff){i++;continue}const marker=b[i+1];i+=2;if(marker===0xd8||marker===0xd9||marker===0x01||marker>=0xd0&&marker<=0xd7)continue;if(i+2>b.length)break;const len=b.readUInt16BE(i);if(len<2||i+len>b.length)break;if((marker>=0xc0&&marker<=0xc3)||(marker>=0xc5&&marker<=0xc7)||(marker>=0xc9&&marker<=0xcb)||(marker>=0xcd&&marker<=0xcf))return {width:b.readUInt16BE(i+5),height:b.readUInt16BE(i+3)};i+=len}}
  return null;
}
async function verifyImageFile(file){
  const b=fs.readFileSync(file.path);
  const ok=(file.mimetype==='image/png'&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
    (file.mimetype==='image/jpeg'&&b.subarray(0,3).equals(Buffer.from([255,216,255]))) ||
    (file.mimetype==='image/gif'&&(b.subarray(0,6).toString()==='GIF87a'||b.subarray(0,6).toString()==='GIF89a')) ||
    (file.mimetype==='image/webp'&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP');
  if(!ok)return {ok:false};
  const dimensions=imageDimensions(b,file.mimetype);
  if(!dimensions||!Number.isInteger(dimensions.width)||!Number.isInteger(dimensions.height)||dimensions.width<1||dimensions.height<1)return {ok:false};
  if(dimensions.width>4096||dimensions.height>4096||dimensions.width*dimensions.height>16000000)return {ok:false,tooLarge:true};
  return {ok:true,width:dimensions.width,height:dimensions.height};
}
async function optimizeUploadedImage(file,id){
 const dir=UPLOAD_DIR;fs.mkdirSync(dir,{recursive:true});const base=path.join(dir,id);const webpPath=base+'.webp',avifPath=base+'.avif';
 try {
  await sharp(file.path,{failOn:'error'}).rotate().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true}).webp({quality:82}).toFile(webpPath);
  await sharp(file.path,{failOn:'error'}).rotate().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true}).avif({quality:55}).toFile(avifPath);
  try{fs.unlinkSync(file.path)}catch{};return {webp:'/uploads/'+id+'.webp',avif:'/uploads/'+id+'.avif'};
 } catch(error) { for(const target of [webpPath,avifPath,file.path]){try{if(fs.existsSync(target))fs.unlinkSync(target)}catch{}} throw error; }
}
app.post('/api/images/upload',requireAuth,imageUploadLimiter,upload.single('image'),async(req,res)=>{
  if(!req.file)return send(res,422,'INVALID_IMAGE');
  const imageCheck=await verifyImageFile(req.file);if(!imageCheck.ok){try{fs.unlinkSync(req.file.path)}catch{};return send(res,422,imageCheck.tooLarge?'IMAGE_DIMENSIONS_TOO_LARGE':'INVALID_IMAGE_CONTENT')}
  const id=crypto.randomUUID(); const optimized=await optimizeUploadedImage(req.file,id);
  await db.run('INSERT INTO images (id,owner_id,filename,mime_type,size,path,optimized_webp,optimized_avif) VALUES (?,?,?,?,?,?,?,?)',[id,req.user.id,id+'.webp','image/webp',req.file.size,optimized.webp,optimized.webp,optimized.avif]);
  res.status(201).json({id,url:optimized.webp,webp_url:optimized.webp,avif_url:optimized.avif,mime_type:'image/webp',size:req.file.size});
});
app.post('/api/admin/images/upload',requireAdmin,imageUploadLimiter,upload.single('image'),async(req,res)=>{
  if(!req.file)return send(res,422,'INVALID_IMAGE');
  const imageCheck=await verifyImageFile(req.file);if(!imageCheck.ok){try{fs.unlinkSync(req.file.path)}catch{};return send(res,422,imageCheck.tooLarge?'IMAGE_DIMENSIONS_TOO_LARGE':'INVALID_IMAGE_CONTENT')}
  const id=crypto.randomUUID(); const optimized=await optimizeUploadedImage(req.file,id);
  await db.run('INSERT INTO images (id,owner_id,filename,mime_type,size,path,optimized_webp,optimized_avif) VALUES (?,?,?,?,?,?,?,?)',[id,req.user.id,id+'.webp','image/webp',req.file.size,optimized.webp,optimized.webp,optimized.avif]);
  await audit(req.user.id,'UPLOAD_IMAGE','image',id,{mime:'image/webp',size:req.file.size});
  res.status(201).json({id,url:optimized.webp,webp_url:optimized.webp,avif_url:optimized.avif,mime_type:'image/webp',size:req.file.size});
});
app.get('/api/admin/images',requireAdmin,async(req,res)=>{if(req.user.role==='admin'&&!(await hasAdminPermission(req.user.id,'images:read')))return send(res,403,'PERMISSION_DENIED');const q=clean(req.query.q,100).trim();const {page,limit,offset}=pageParams(req,50,100);const total=Number((await db.get('SELECT COUNT(*) count FROM images i WHERE i.filename LIKE ?',['%'+q+'%']))?.count||0);const rows=await db.all('SELECT i.*,u.username owner_username FROM images i LEFT JOIN users u ON u.id=i.owner_id WHERE i.filename LIKE ? ORDER BY i.created_at DESC LIMIT ? OFFSET ?',['%'+q+'%',limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows.map(r=>({...r,user_id:r.owner_id}))))});
app.delete('/api/admin/images/:id',requireOwner,async(req,res)=>{const x=await db.get('SELECT * FROM images WHERE id=?',[req.params.id]);if(!x)return send(res,404,'NOT_FOUND');const incentiveUse=Number((await db.get('SELECT COUNT(*) count FROM incentive_plans WHERE image_id=?',[req.params.id]))?.count||0);if(incentiveUse)return send(res,409,'MEDIA_IN_USE_BY_INCENTIVE_PLAN');const rel=String(x.path||'').replace(/^\/?/,'').replace(/^uploads[\/]/,'');const uploadRoot=path.resolve(UPLOAD_DIR);const file=path.resolve(path.join(uploadRoot,path.basename(rel)));try{if(file.startsWith(uploadRoot+path.sep)&&fs.existsSync(file))fs.unlinkSync(file);for(const ext of ['.webp','.avif']){const optimized=path.resolve(path.join(uploadRoot,x.id+ext));if(optimized.startsWith(uploadRoot+path.sep)&&fs.existsSync(optimized))fs.unlinkSync(optimized)}}catch{};await db.run('DELETE FROM images WHERE id=?',[req.params.id]);await audit(req.user.id,'DELETE_IMAGE','image',req.params.id);res.json({ok:true})});

app.get('/api/admin/dashboard',requireOwner,async(req,res)=>{
 const tables=['users','games','packs','news','tutorials','orders','tickets','reviews','notifications'];
 const counts=await Promise.all(tables.map(async t=>[t,Number((await db.get(`SELECT COUNT(*) count FROM ${t}`))?.count||0)]));
 const out=Object.fromEntries(counts); const dayStart=new Date();dayStart.setUTCHours(0,0,0,0); const weekAgo=new Date(Date.now()-7*86400000).toISOString();
 const [todaySales,todayRevenue,pendingOrders,deliveryRequests,openTickets,pendingReviews,newUsers,newOrders,todayFreeVip,trends,status]=await Promise.all([
  db.get("SELECT COUNT(*) count FROM orders WHERE created_at>=? AND status IN ('paid','completed') AND gateway<>'free' AND amount>0 AND ref_id IS NOT NULL",[dayStart.toISOString()]),
  db.get("SELECT COALESCE(SUM(amount),0) total FROM orders WHERE created_at>=? AND status IN ('paid','completed') AND gateway<>'free' AND amount>0 AND ref_id IS NOT NULL",[dayStart.toISOString()]),
  db.get("SELECT COUNT(*) count FROM orders WHERE status='pending'"),
  db.get("SELECT COUNT(*) count FROM orders WHERE delivery_code IS NOT NULL AND delivery_status='requested'"),
  db.get("SELECT COUNT(*) count FROM tickets WHERE status!='closed'"),db.get("SELECT COUNT(*) count FROM reviews WHERE status='pending'"),
  db.get('SELECT COUNT(*) count FROM users WHERE created_at>=?',[weekAgo]),db.get('SELECT COUNT(*) count FROM orders WHERE created_at>=?',[weekAgo]),db.get("SELECT COUNT(*) count FROM orders WHERE created_at>=? AND item_type='vip' AND gateway='free' AND status='completed'",[dayStart.toISOString()]),
  db.all('SELECT DATE(created_at) day, COUNT(*) count FROM users WHERE created_at>=? GROUP BY DATE(created_at) ORDER BY day',[weekAgo]),
  db.all('SELECT `key`,status,message,updated_at FROM site_status ORDER BY `key`')]);
 out.today_sales=Number(todaySales?.count||0);out.today_revenue=Number(todayRevenue?.total||0);out.today_free_vip_activations=Number(todayFreeVip?.count||0);out.pending_orders=Number(pendingOrders?.count||0);out.delivery_requests=Number(deliveryRequests?.count||0);out.open_tickets=Number(openTickets?.count||0);out.pending_reviews=Number(pendingReviews?.count||0);out.new_users_7d=Number(newUsers?.count||0);out.new_orders_7d=Number(newOrders?.count||0);out.user_trend=trends;out.site_status=status;res.json(out);
});
app.post('/api/admin/login',loginLimiter,async(req,res)=>{const u=await db.get("SELECT * FROM users WHERE username=? AND role IN ('admin','owner')",[clean(req.body?.username,50)]);if(!u||u.status!=='active'||!(await bcrypt.compare(String(req.body?.password||''),u.password_hash)))return send(res,401,'INVALID_LOGIN');const t=random();await db.run('INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)',[hashSessionToken(t),u.id,new Date(Date.now()+1000*60*60*8).toISOString()]);await audit(u.id,'LOGIN_ADMIN','user',u.id);res.json({ok:true,token:t,user:{id:u.id,username:u.username,role:u.role}})});

// Access-control foundations: all administrative changes are owner-only and audited.
const VIP_TYPES=new Set(['games','packs','news','tutorials']);
const VIP_ACTIONS=new Set(['view','details','download']);
function parseJsonObject(value,fallback={}){try{const v=typeof value==='string'?JSON.parse(value):value;return v&&typeof v==='object'&&!Array.isArray(v)?v:fallback}catch{return fallback}}
function normalizeVipPermissions(value){
 const src=parseJsonObject(value,{}),out={};
 for(const type of VIP_TYPES){const entry=parseJsonObject(src[type],{});const actions={};for(const action of VIP_ACTIONS)actions[action]=entry[action]===true;const ids=Array.isArray(entry.items)?[...new Set(entry.items.slice(0,500).map(x=>clean(x,191).trim()).filter(Boolean))]:[];out[type]={...actions,items:ids,all:entry.all===true};}
 return out;
}
function vipGrantWindowActive(startsAt,expiresAt,now=Date.now()){
 const start=Date.parse(startsAt);
 if(!Number.isFinite(start)||start>now)return false;
 if(expiresAt===null||expiresAt===undefined||expiresAt==='')return true;
 const end=Date.parse(expiresAt);
 return Number.isFinite(end)&&end>now;
}
// Keep the reward ledger synchronized with grant lifecycle changes without deleting issuance history.
async function syncIncentiveLedgerGrantStatus(tx,rewardKind,grantId,nextStatus,actorUserId,at=new Date().toISOString()){
 if(!['revoked','expired'].includes(nextStatus))return false;
 const ledger=await tx.get('SELECT id,participation_id,status,detail_json FROM incentive_reward_grants WHERE grant_id=? AND reward_kind=?',[grantId,rewardKind]);
 if(!ledger)return false;
 const detail=parseJsonObject(ledger.detail_json,{}),lifecycle=parseJsonObject(detail.grant_lifecycle,{});
 if(lifecycle.status===nextStatus)return false;
 detail.grant_lifecycle={...lifecycle,status:nextStatus,changed_at:at,changed_by:actorUserId||null,previous_ledger_status:ledger.status};
 await tx.run('UPDATE incentive_reward_grants SET status=?,detail_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[nextStatus,JSON.stringify(detail),ledger.id]);
 await tx.run("UPDATE incentive_participations SET reward_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND reward_status='issued'",[nextStatus,ledger.participation_id]);
 await recordIncentiveRewardEvent(tx,{participationId:ledger.participation_id,actorId:actorUserId,eventType:nextStatus==='revoked'?'grant_revoked':'grant_expired',fromStatus:ledger.status,toStatus:nextStatus,metadata:{reward_kind:rewardKind,grant_id:grantId,changed_at:at}});
 return true;
}
// Persist expiry as a lifecycle state while retaining the grant rows for owner history/audit.
async function expireAccessGrantsOnce(now=Date.now()){
 const result={vip:0,blue_badge:0};
 for(const [table,key,rewardKind] of [['vip_grants','vip','vip'],['blue_badge_grants','blue_badge','blue_badge']]){
  const rows=await db.all(`SELECT id,user_id,plan_id,request_id,purchase_order_id,expires_at,plan_snapshot_json FROM ${table} WHERE status='active' AND revoked_at IS NULL AND expires_at IS NOT NULL AND (source IS NULL OR source<>'club_level_50')`);
  for(const row of rows){const expires=Date.parse(row.expires_at);if(Number.isFinite(expires)&&expires<=now){const plan=table==='vip_grants'&&row.plan_id?await db.get('SELECT name FROM vip_plans WHERE id=?',[row.plan_id]):table==='blue_badge_grants'&&row.plan_id?await db.get('SELECT name FROM blue_badge_plans WHERE id=?',[row.plan_id]):null,savedPlanSnapshot=parseJsonObject(row.plan_snapshot_json,{}),planName=savedPlanSnapshot.plan_name||savedPlanSnapshot.name||plan?.name;const changed=await db.transaction(async tx=>{const updated=await tx.run(`UPDATE ${table} SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND revoked_at IS NULL`,[row.id]);if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))return false;await syncIncentiveLedgerGrantStatus(tx,rewardKind,row.id,'expired',null,new Date(now).toISOString());if(table==='vip_grants'&&row.purchase_order_id)await tx.run('UPDATE orders SET vip_checkout_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND gateway=\'free\'',[row.purchase_order_id]);if(table==='vip_grants'&&row.user_id)await queueNotification(tx,{userId:row.user_id,type:'order',title:'دسترسی VIP منقضی شد',body:`دسترسی طرح «${planName||'VIP'}» به پایان رسید.`,eventKey:`vip:expiry:${row.id}`});if(table==='blue_badge_grants'&&row.user_id){await recordBlueBadgeEvent(tx,{grantId:row.id,requestId:row.request_id,userId:row.user_id,planId:row.plan_id,eventType:'expired',fromStatus:'active',toStatus:'expired',metadata:{expired_at:row.expires_at}});if(row.request_id){const closed=await tx.run("UPDATE blue_badge_requests SET status='expired',reviewed_at=CURRENT_TIMESTAMP,review_note=COALESCE(review_note,'Grant expired before owner review'),pending_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'",[row.request_id]);if(Number(closed?.affectedRows??closed?.changes??closed?.rowCount??0))await recordBlueBadgeEvent(tx,{grantId:row.id,requestId:row.request_id,userId:row.user_id,planId:row.plan_id,eventType:'owner_review_closed_expired',fromStatus:'pending',toStatus:'expired'});}await queueNotification(tx,{userId:row.user_id,type:'content',title:'نشان آبی منقضی شد',body:`اعتبار نشان آبی طرح «${planName||'نشان آبی'}» به پایان رسید.`,eventKey:`badge:expiry:${row.id}`});}return true});if(changed){result[key]++;if(table==='vip_grants'&&row.user_id)await notifyRubikaUser(row.user_id,`دسترسی VIP طرح «${planName||'VIP'}» منقضی شد.`).catch(()=>{});}}}
 }
 return result;
}
async function validateVipPermissions(value){
 const permissions=normalizeVipPermissions(value);let hasAny=false;
 for(const type of VIP_TYPES){
  const entry=permissions[type],enabled=[...VIP_ACTIONS].some(action=>entry[action]);
  if(!enabled)continue;
  if(!entry.all&&!entry.items.length)return {error:'VIP_SCOPE_REQUIRED'};
  hasAny=true;
  if(!entry.all&&entry.items.length){
   const table=tableFor(type),placeholders=entry.items.map(()=>'?').join(',');
   const found=await db.all(`SELECT id FROM ${table} WHERE id IN (${placeholders})`,entry.items);
   const ids=new Set(found.map(row=>String(row.id)));
   if(entry.items.some(id=>!ids.has(id)))return {error:'VIP_ITEM_NOT_FOUND',type};
  }
 }
 if(!hasAny)return {error:'VIP_PERMISSIONS_REQUIRED'};
 return {permissions};
}
async function activeVipGrant(userId,type,itemId,action){
 if(!userId||!VIP_TYPES.has(type)||!VIP_ACTIONS.has(action))return false;
 const rows=await db.all("SELECT permissions_json,starts_at,expires_at FROM vip_grants WHERE user_id=? AND status='active' AND revoked_at IS NULL",[userId]);
 return rows.some(row=>{if(!vipGrantWindowActive(row.starts_at,row.expires_at))return false;const perms=normalizeVipPermissions(row.permissions_json)[type];return perms[action]&&(perms.all||perms.items.includes(String(itemId))) });
}
async function viewerContentAccessContext(req){
 if(req._gtViewerContentAccessContext)return req._gtViewerContentAccessContext;
 const user=await sessionUser(req);
 const grants=user?.status==='active'?await db.all("SELECT permissions_json,starts_at,expires_at FROM vip_grants WHERE user_id=? AND status='active' AND revoked_at IS NULL",[user.id]):[];
 req._gtViewerContentAccessContext={user,grants};return req._gtViewerContentAccessContext;
}
function viewerVipAllows(context,type,itemId,action){
 if(!context?.user||context.user.status!=='active'||!VIP_TYPES.has(type)||!VIP_ACTIONS.has(action))return false;
 return context.grants.some(row=>{if(!vipGrantWindowActive(row.starts_at,row.expires_at))return false;const entry=normalizeVipPermissions(row.permissions_json)[type];return entry[action]&&(entry.all||entry.items.includes(String(itemId)))});
}
async function canAccessContent(req,type,row,action='view'){
 if(!row)return false;
 const context=await viewerContentAccessContext(req),user=context.user;
 // Blocked accounts remain signed in only for the restricted account/login experience.
 if(user&&user.status!=='active')return false;
 if(user?.status==='active'&&['owner','admin'].includes(user.role))return true;
 if(type==='tutorials'&&row.access_mode==='pack'){
   if(!user||user.status!=='active')return false;
   const entitled=await db.get("SELECT 1 FROM pack_content_entitlements WHERE user_id=? AND content_type='tutorial' AND content_id=? LIMIT 1",[user.id,row.id])
     ||await db.get("SELECT 1 FROM tutorial_packs tp JOIN pack_ownership po ON po.pack_id=tp.pack_id WHERE tp.tutorial_id=? AND po.user_id=? LIMIT 1",[row.id,user.id])
     ||await db.get("SELECT 1 FROM tutorial_packs tp JOIN orders o ON o.item_id=tp.pack_id AND o.item_type='pack' AND o.status IN ('paid','completed') WHERE tp.tutorial_id=? AND o.user_id=? LIMIT 1",[row.id,user.id]);
   // Pack and VIP restrictions are cumulative: pack ownership must not bypass a VIP-only grant.
   if(!entitled)return false;
   if(row.access_level==='vip')return viewerVipAllows(context,type,row.id,action);
   return true;
 }
 if(row.access_level!=='vip')return true;
 return viewerVipAllows(context,type,row.id,action);
}
async function filterContentRowsForViewer(req,type,rows,action='view'){
 const out=[];for(const row of rows){if(await canAccessContent(req,type,row,action))out.push(row)}return out;
}
async function sanitizeContentForViewer(req,type,row){
 if(!row)return row;
 const context=await viewerContentAccessContext(req),user=context.user;
 const out={...row};
 if(type==='tutorials')out.download_available=Boolean(row.private_url&&await canAccessContent(req,'tutorials',row,'download'));
 // Public/catalog endpoints must never expose stored delivery URLs, even when the
 // current session belongs to staff. Staff can manage private URLs through the
 // dedicated /api/admin/content endpoints, not through public catalog responses.
 delete out.link;delete out.download_url;delete out.delivery_url;delete out.file_url;delete out.private_url;
 if(user?.status==='active'&&['owner','admin'].includes(user.role))return out;
 if(row.access_level==='vip'&&!viewerVipAllows(context,type,row.id,'details')){for(const key of ['description','content','desc'])delete out[key];}
 return out;
}
async function visibleContentPage(req,type,whereSql,params,order,page,limit){
 const table=tableFor(type);if(!table)return {rows:[],total:0};
 const candidates=await db.all(`SELECT id,access_level FROM ${table} WHERE ${whereSql} ORDER BY ${order}`,params);
 const visible=await filterContentRowsForViewer(req,type,candidates,'view');
 const total=visible.length,ids=visible.slice((page-1)*limit,(page-1)*limit+limit).map(row=>String(row.id));
 if(!ids.length)return {rows:[],total};
 const fullRows=await db.all(`SELECT * FROM ${table} WHERE id IN (${ids.map(()=>'?').join(',')})`,ids);
 const byId=new Map(fullRows.map(row=>[String(row.id),row]));
 const rows=ids.map(id=>byId.get(id)).filter(Boolean);
 return {rows:await Promise.all(rows.map(row=>sanitizeContentForViewer(req,type,row))),total};
}
async function activeBlueBadge(userId){const rows=await db.all("SELECT starts_at,expires_at FROM blue_badge_grants WHERE user_id=? AND status='active' AND revoked_at IS NULL",[userId]);return rows.some(r=>vipGrantWindowActive(r.starts_at,r.expires_at))}
async function decorateBlueBadgeFlags(rows){if(!Array.isArray(rows)||!rows.length)return rows||[];const ids=[...new Set(rows.map(r=>r.user_id).filter(Boolean))];if(!ids.length)return rows;const grants=await db.all("SELECT DISTINCT user_id FROM blue_badge_grants WHERE user_id IN ("+ids.map(()=>'?').join(',')+") AND status='active' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)",ids);const active=new Set(grants.map(x=>String(x.user_id)));return rows.map(r=>({...r,blue_badge:active.has(String(r.user_id))}))}
app.patch('/api/admin/access/content/:type/:id',requireOwner,async(req,res)=>{const type=clean(req.params.type,30),id=clean(req.params.id,191).trim(),level=req.body?.access_level;if(!VIP_TYPES.has(type))return send(res,404,'UNKNOWN_CONTENT_TYPE');if(!['public','vip'].includes(level))return send(res,422,'INVALID_ACCESS_LEVEL');const table=tableFor(type),row=await db.get(`SELECT id,access_level FROM ${table} WHERE id=?`,[id]);if(!row)return send(res,404,'CONTENT_NOT_FOUND');await db.run(`UPDATE ${table} SET access_level=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,[level,id]);await audit(req.user.id,'SET_CONTENT_ACCESS',type,id,{from:row.access_level||'public',to:level});res.json({ok:true,type,id,access_level:level});});
app.get('/api/admin/access/my-permissions',requireAuth,async(req,res)=>{if(req.user.role==='owner')return res.json({role:'owner',permissions:['content:read','content:create','content:edit','content:delete','images:read','images:upload','tickets:read','tickets:reply','tickets:manage','incentive:submit','incentive:requests:review','incentive:manage','vip:manage','vip:grant','club:orders:read','club:orders:review','club:orders:deliver']});if(req.user.role!=='admin')return send(res,403,'ADMIN_ONLY');const all=['content:read','content:create','content:edit','content:delete','images:read','images:upload','tickets:read','tickets:reply','tickets:manage','incentive:submit','incentive:requests:review','incentive:manage','vip:manage','vip:grant','club:orders:read','club:orders:review','club:orders:deliver'];const permissions=[];for(const permission of all)if(await hasAdminPermission(req.user.id,permission))permissions.push(permission);res.json({role:'admin',permissions})});
app.get('/api/profile/access',requireAuth,async(req,res)=>{
 await expireAccessGrantsOnce();const vipRows=await db.all("SELECT id,plan_id,source,status,starts_at,expires_at,permissions_json FROM vip_grants WHERE user_id=? AND status='active' AND revoked_at IS NULL ORDER BY created_at DESC",[req.user.id]);
 const vip=vipRows.filter(r=>vipGrantWindowActive(r.starts_at,r.expires_at)).map(r=>({...r,permissions:normalizeVipPermissions(r.permissions_json)}));
 const blueBadge=await activeBlueBadge(req.user.id);res.json({vip_active:vip.length>0,vip_grants:vip.map(({permissions_json,...r})=>r),blue_badge:blueBadge});
});
app.get('/api/profile/vip-grants',requireAuth,async(req,res)=>{await expireAccessGrantsOnce();const rows=await db.all('SELECT g.id,g.plan_id,g.purchase_order_id,g.source,g.status,g.starts_at,g.expires_at,g.plan_snapshot_json,g.created_at,p.name plan_name FROM vip_grants g LEFT JOIN vip_plans p ON p.id=g.plan_id WHERE g.user_id=? ORDER BY g.created_at DESC LIMIT 100',[req.user.id]);for(const row of rows){row.plan_snapshot=parseJsonObject(row.plan_snapshot_json,{});delete row.plan_snapshot_json;row.plan_name=row.plan_snapshot.plan_name||row.plan_name;}res.json(await decorateBlueBadgeFlags(rows))});
app.get('/api/profile/access/check',requireAuth,async(req,res)=>{const type=clean(req.query.type,30),id=clean(req.query.id,191),action=clean(req.query.action,30);if(!VIP_TYPES.has(type)||!VIP_ACTIONS.has(action)||!id)return send(res,422,'INVALID_ACCESS_CHECK');res.json({allowed:await activeVipGrant(req.user.id,type,id,action)});});
// General incentive campaigns are intentionally separate from identity-verification blue badges.
const INCENTIVE_CRITERIA_KEYS=new Set(['minAccountDays','minReviews','minFavorites','minPaidOrders','minGamesViewed']);
function validateIncentiveCriteria(raw){if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;const out={};for(const [k,v] of Object.entries(raw)){if(!INCENTIVE_CRITERIA_KEYS.has(k)||!Number.isInteger(v)||v<0||v>1000000)return null;out[k]=v}return Object.keys(out).length?out:null}
async function reserveIncentiveParticipantSlotTx(tx,planId){const result=await tx.run('UPDATE incentive_plans SET participant_count=participant_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND (participant_limit IS NULL OR participant_count<participant_limit) AND (reward_limit IS NULL OR reward_count<reward_limit)',[planId]);if(Number(result?.affectedRows??result?.changes??result?.rowCount??0)>0)return {ok:true};const current=await tx.get('SELECT participant_limit,participant_count,reward_limit,reward_count FROM incentive_plans WHERE id=?',[planId]);return {ok:false,reason:current&&current.reward_limit!==null&&Number(current.reward_count)>=Number(current.reward_limit)?'reward':'participant'}}
async function releaseIncentiveParticipantSlotTx(tx,planId){await tx.run('UPDATE incentive_plans SET participant_count=CASE WHEN participant_count>0 THEN participant_count-1 ELSE 0 END,updated_at=CURRENT_TIMESTAMP WHERE id=?',[planId])}
async function reserveIncentiveRewardSlotTx(tx,planId){const result=await tx.run('UPDATE incentive_plans SET reward_count=reward_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND (reward_limit IS NULL OR reward_count<reward_limit)',[planId]);return Number(result?.affectedRows??result?.changes??result?.rowCount??0)>0}
async function releaseIncentiveRewardSlotTx(tx,planId){await tx.run('UPDATE incentive_plans SET reward_count=CASE WHEN reward_count>0 THEN reward_count-1 ELSE 0 END,updated_at=CURRENT_TIMESTAMP WHERE id=?',[planId])}
async function buildIncentiveConfigSnapshot(plan,executor=db){
 const get=executor.get.bind(executor);
 const rewardConfig=parseJsonObject(plan.reward_config_json,{});let rewardEntitlement=null;
 if(plan.reward_type==='vip'&&rewardConfig.plan_id){const vipPlan=await get('SELECT id,name,description,default_duration_days,price_amount,permissions_json,status,version,reward_request_mode,reward_issuance_mode FROM vip_plans WHERE id=?',[rewardConfig.plan_id]);if(vipPlan)rewardEntitlement={kind:'vip',plan_id:vipPlan.id,plan_name:vipPlan.name,plan_status:vipPlan.status,plan_version:Number(vipPlan.version||1),description:vipPlan.description,default_duration_days:vipPlan.default_duration_days,price_amount:vipPlan.price_amount,reward_request_mode:vipPlan.reward_request_mode,reward_issuance_mode:vipPlan.reward_issuance_mode,permissions:normalizeVipPermissions(vipPlan.permissions_json)}}
 else if(plan.reward_type==='blue_badge'&&rewardConfig.plan_id){const badgePlan=await get('SELECT id,name,description,issuance_method,renewal_policy,loss_behavior,criteria_json,status,version FROM blue_badge_plans WHERE id=?',[rewardConfig.plan_id]);if(badgePlan)rewardEntitlement={kind:'blue_badge',plan_id:badgePlan.id,plan_name:badgePlan.name,plan_status:badgePlan.status,plan_version:Number(badgePlan.version||1),description:badgePlan.description,issuance_method:badgePlan.issuance_method,renewal_policy:badgePlan.renewal_policy,loss_behavior:badgePlan.loss_behavior,criteria:parseJsonObject(badgePlan.criteria_json,{})}}
 return JSON.stringify({snapshot_version:2,title:clean(plan.title,200),description:clean(plan.description,3000),start_mode:plan.start_mode,verification_mode:plan.verification_mode,request_mode:plan.request_mode||'automatic',issuance_mode:plan.issuance_mode||'automatic',reward_type:plan.reward_type,reward_description:clean(plan.reward_description,500),reward_config:rewardConfig,reward_entitlement:rewardEntitlement,criteria:parseJsonObject(plan.criteria_json,{}),starts_at:plan.starts_at||null,ends_at:plan.ends_at||null,captured_at:new Date().toISOString()})
}
async function buildIncentiveVipGrantSnapshot(executor,row,planId){
 const saved=parseJsonObject(row.config_snapshot_json,{}).reward_entitlement;
 if(saved?.kind==='vip'&&String(saved.plan_id)===String(planId)&&saved.permissions)return JSON.stringify({snapshot_version:1,plan_version:Number(saved.plan_version||1),plan_id:String(planId),plan_name:saved.plan_name||'VIP',description:saved.description||null,default_duration_days:saved.default_duration_days??null,price_amount:saved.price_amount??null,reward_request_mode:saved.reward_request_mode||'automatic',reward_issuance_mode:saved.reward_issuance_mode||'automatic',permissions:normalizeVipPermissions(saved.permissions),source:'incentive_participation',captured_at:parseJsonObject(row.config_snapshot_json,{}).captured_at||new Date().toISOString()});
 const plan=await executor.get('SELECT id,name,description,default_duration_days,price_amount,permissions_json,status,version,reward_request_mode,reward_issuance_mode FROM vip_plans WHERE id=?',[planId]);if(!plan)return null;
 return JSON.stringify({snapshot_version:1,plan_version:Number(plan.version||1),plan_id:plan.id,plan_name:plan.name,description:plan.description,default_duration_days:plan.default_duration_days,price_amount:plan.price_amount,reward_request_mode:plan.reward_request_mode,reward_issuance_mode:plan.reward_issuance_mode,permissions:normalizeVipPermissions(plan.permissions_json),source:'legacy_incentive_fallback',captured_at:new Date().toISOString()});
}
async function resolveIncentiveVipEntitlement(tx,row,cfg){
 const snapshot=parseJsonObject(row.config_snapshot_json,{}),saved=snapshot.reward_entitlement;
 if(saved?.kind==='vip'&&String(saved.plan_id)===String(cfg.plan_id)&&saved.permissions){
  const permissions=normalizeVipPermissions(saved.permissions),hasAny=[...VIP_TYPES].some(type=>[...VIP_ACTIONS].some(action=>permissions[type]?.[action])&&(permissions[type]?.all||permissions[type]?.items?.length));
  if(!hasAny)return null;
  return {id:saved.plan_id,permissions,default_duration_days:saved.default_duration_days};
 }
 const plan=await tx.get("SELECT id,permissions_json,default_duration_days,status FROM vip_plans WHERE id=? AND status='active'",[cfg.plan_id]);if(!plan)return null;
 let raw;try{raw=JSON.parse(plan.permissions_json||'{}')}catch{return null;}
 const checked=await validateVipPermissions(raw);if(!checked||checked.error)return null;
 return {id:plan.id,permissions:checked.permissions,default_duration_days:plan.default_duration_days};
}
async function buildIncentiveBadgeGrantSnapshot(executor,row,planId){
 const saved=parseJsonObject(row.config_snapshot_json,{}).reward_entitlement;
 if(saved?.kind==='blue_badge'&&String(saved.plan_id)===String(planId))return JSON.stringify({snapshot_version:1,plan_version:Number(saved.plan_version||1),name:saved.plan_name||'Blue badge',description:saved.description||null,issuance_method:saved.issuance_method||null,renewal_policy:saved.renewal_policy||null,loss_behavior:saved.loss_behavior||null,criteria:saved.criteria||{},source:'incentive_participation',captured_at:parseJsonObject(row.config_snapshot_json,{}).captured_at||new Date().toISOString()});
 const plan=await executor.get('SELECT id,name,description,issuance_method,renewal_policy,loss_behavior,criteria_json,version FROM blue_badge_plans WHERE id=?',[planId]);
 if(!plan)return null;return JSON.stringify({snapshot_version:1,plan_version:Number(plan.version||1),name:plan.name,description:plan.description,issuance_method:plan.issuance_method,renewal_policy:plan.renewal_policy,loss_behavior:plan.loss_behavior,criteria:parseJsonObject(plan.criteria_json,{}),source:'legacy_incentive_fallback',captured_at:new Date().toISOString()});
}
async function resolveIncentiveBadgeEntitlement(tx,row,cfg){
 const snapshot=parseJsonObject(row.config_snapshot_json,{}),saved=snapshot.reward_entitlement;
 if(saved?.kind==='blue_badge'&&String(saved.plan_id)===String(cfg.plan_id))return {id:saved.plan_id};
 const plan=await tx.get("SELECT id FROM blue_badge_plans WHERE id=? AND status='active'",[cfg.plan_id]);return plan||null;
}
async function incentiveStats(userId){const u=await db.get('SELECT created_at FROM users WHERE id=?',[userId]);if(!u)return null;const [reviews,packReviews,favorites,orders,viewed]=await Promise.all([db.get("SELECT COUNT(*) count FROM reviews WHERE user_id=? AND status='approved'",[userId]),db.get("SELECT COUNT(*) count FROM pack_reviews WHERE user_id=? AND status='approved'",[userId]),db.get('SELECT COUNT(*) count FROM favorites WHERE user_id=?',[userId]),db.get("SELECT COUNT(*) count FROM orders WHERE user_id=? AND status IN ('paid','completed')",[userId]),db.get('SELECT COUNT(*) count FROM recently_viewed WHERE user_id=?',[userId])]);return {minAccountDays:Math.max(0,Math.floor((Date.now()-Date.parse(u.created_at))/86400000)),minReviews:Number(reviews?.count||0)+Number(packReviews?.count||0),minFavorites:Number(favorites?.count||0),minPaidOrders:Number(orders?.count||0),minGamesViewed:Number(viewed?.count||0)}}
async function evaluateIncentivePlan(plan,userId){let criteria;try{criteria=JSON.parse(plan.criteria_json||'{}')}catch{return false}const keys=Object.keys(criteria);if(!keys.length)return false;const stats=await incentiveStats(userId);return !!stats&&keys.every(k=>INCENTIVE_CRITERIA_KEYS.has(k)&&stats[k]>=Number(criteria[k]))}
async function issueAutomaticIncentiveReward(participationId, now = new Date().toISOString()) {
 return db.transaction(async tx => {
  const row = await tx.get("SELECT p.*,i.title,i.reward_description,i.reward_type,i.reward_config_json,i.created_by,i.approved_by FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.id=? AND p.status='in_progress'", [participationId]);
  if (!row) return { skipped: true };
  let rewardStatus = 'pending_delivery', rewardKind = 'custom', grantId = null, expires = null, detail = {}, vipPlan = null, badgePlan = null;
  if (['vip', 'blue_badge'].includes(row.reward_type)) {
   let cfg;
   try { cfg = JSON.parse(row.reward_config_json || 'null'); } catch { cfg = null; }
   if (!cfg || typeof cfg.plan_id !== 'string' || !cfg.plan_id.trim()) return { configurationError: true };
   let days = cfg.duration_days == null ? null : Number(cfg.duration_days);
   const issuedBy = row.approved_by || row.created_by || 'system';
   grantId = crypto.randomUUID();
   if (row.reward_type === 'vip') {
    vipPlan = await resolveIncentiveVipEntitlement(tx,row,cfg);
    if (!vipPlan) return { configurationError: true };
    if(days===null&&vipPlan.default_duration_days!==null)days=Number(vipPlan.default_duration_days);
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) return { configurationError: true };
    expires = days ? new Date(Date.parse(now) + days * 86400000).toISOString() : null;
    detail = { issued_by: issuedBy, issued_at: now, grant_id: grantId, expires_at: expires, permissions: vipPlan.permissions };
   } else {
    badgePlan = await resolveIncentiveBadgeEntitlement(tx,row,cfg);
    if (!badgePlan) return { configurationError: true };
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) return { configurationError: true };
    expires = days ? new Date(Date.parse(now) + days * 86400000).toISOString() : null;
    detail = { issued_by: issuedBy, issued_at: now, grant_id: grantId, expires_at: expires };
   }
   if (row.reward_type === 'vip') rewardKind = 'vip';
   else rewardKind = 'blue_badge';
   rewardStatus = 'issued';
  } else if(row.reward_type==='xp_coins'){
   let cfg;try{cfg=JSON.parse(row.reward_config_json||'null')}catch{cfg=null}
   if(!cfg||!Number.isSafeInteger(Number(cfg.xp_amount||0))||!Number.isSafeInteger(Number(cfg.coins_amount||0))||Number(cfg.xp_amount||0)<0||Number(cfg.coins_amount||0)<0||(!Number(cfg.xp_amount||0)&&!Number(cfg.coins_amount||0)))return {configurationError:true};
   rewardKind='xp_coins';rewardStatus='issued';detail={xp_amount:Number(cfg.xp_amount||0),coins_amount:Number(cfg.coins_amount||0)};
  } else if (row.reward_type !== 'custom') {
   return { configurationError: true };
  }

  const reserveSlot=!row.reward_slot_reserved_at;
  if(reserveSlot&&!(await reserveIncentiveRewardSlotTx(tx,row.plan_id)))return {rewardLimitReached:true};
  // Claim completion first. Only the transaction that changes in_progress -> completed
  // may create a grant; a competing scheduler/join request must exit before any grant write.
  const updated = await tx.run("UPDATE incentive_participations SET status='completed',reward_status=?,completed_at=?,reward_issued_at=?,reward_slot_reserved_at=COALESCE(reward_slot_reserved_at,?),progress_current=progress_target,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='in_progress'", [rewardStatus,now,rewardStatus === 'issued' ? now : null,now,participationId]);
  if (!Number(updated?.affectedRows ?? updated?.changes ?? updated?.rowCount ?? 0)){if(reserveSlot)await releaseIncentiveRewardSlotTx(tx,row.plan_id);return { skipped: true };}

  const issuedBy = row.approved_by || row.created_by || 'system';
  if(row.reward_type==='xp_coins'){detail=await issueClubCurrencyRewardTx(tx,{participationId,userId:row.user_id,config:JSON.parse(row.reward_config_json||'{}'),actorId:issuedBy});}
  if (vipPlan) {
   const vipSnapshot=await buildIncentiveVipGrantSnapshot(tx,row,vipPlan.id);await tx.run("INSERT INTO vip_grants (id,user_id,plan_id,incentive_participation_id,source,status,expires_at,permissions_json,issued_by,plan_snapshot_json) VALUES (?,?,?,?,?,'active',?,?,?,?)", [grantId,row.user_id,vipPlan.id,participationId,'incentive',expires,JSON.stringify(detail.permissions),issuedBy,vipSnapshot]);
  } else if (badgePlan) {
   const badgeSnapshot=await buildIncentiveBadgeGrantSnapshot(tx,row,badgePlan.id);await tx.run("INSERT INTO blue_badge_grants (id,user_id,plan_id,incentive_participation_id,source,status,expires_at,issued_by,plan_snapshot_json) VALUES (?,?,?,?,?,'active',?,?,?)", [grantId,row.user_id,badgePlan.id,participationId,'incentive',expires,issuedBy,badgeSnapshot]);
   await recordBlueBadgeEvent(tx,{grantId,userId:row.user_id,planId:badgePlan.id,actorId:issuedBy==='system'?null:issuedBy,eventType:'incentive_reward_granted',fromStatus:null,toStatus:'active',metadata:{source:'incentive',participation_id:participationId,expires_at:expires}});
  }
  await tx.run("INSERT INTO incentive_reward_grants (id,participation_id,reward_kind,grant_id,status,detail_json) VALUES (?,?,?,?,?,?) ON CONFLICT(participation_id,reward_kind) DO NOTHING", [crypto.randomUUID(),participationId,rewardKind,grantId,rewardStatus,JSON.stringify(detail)]);
  await recordIncentiveRewardEvent(tx,{participationId,eventType:'automatic_reward_issued',fromStatus:'in_progress',toStatus:'completed',metadata:{reward_kind:rewardKind,reward_status:rewardStatus,grant_id:grantId}});
  await queueNotification(tx,{userId:row.user_id,type:'incentive',title:'طرح تشویقی تکمیل شد',body:rewardStatus==='issued'?'شرایط طرح «'+row.title+'» تکمیل شد و پاداش واقعی صادر شد.':'شرایط طرح «'+row.title+'» تکمیل شد؛ پاداش سفارشی در انتظار تحویل مالک است.',eventKey:`incentive:auto-issued:${participationId}`});
  return { row, rewardStatus, rewardKind, grantId };
 });
}
async function runIncentiveAutomation(){
 let enrolled=0,completed=0,issued=0,configurationErrors=0,expired=0,rewardLimitReached=0;
 const stale=await db.all("SELECT p.id,p.user_id,p.plan_id,p.status,p.reward_status,p.reward_slot_reserved_at,i.title FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.status IN ('in_progress','ready_to_request','pending_review','needs_info','approved_ready_to_claim') AND (i.status IN ('archived','rejected') OR (i.ends_at IS NOT NULL AND i.ends_at<=CURRENT_TIMESTAMP))");
 for(const row of stale){
  const expiredAt=new Date().toISOString();const changed=await db.transaction(async tx=>{
   const updated=await tx.run("UPDATE incentive_participations SET status='expired',reward_slot_reserved_at=CASE WHEN reward_status='approved' THEN NULL ELSE reward_slot_reserved_at END,reward_status=CASE WHEN reward_status='approved' THEN 'not_issued' ELSE reward_status END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('in_progress','ready_to_request','pending_review','needs_info','approved_ready_to_claim')",[row.id]);
   if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))return false;
   if(row.reward_status==='approved'&&row.reward_slot_reserved_at)await releaseIncentiveRewardSlotTx(tx,row.plan_id);
   const pendingGrant=await tx.get("SELECT id,detail_json FROM incentive_reward_grants WHERE participation_id=? AND status IN ('pending','approved')",[row.id]);if(pendingGrant){const detail=parseJsonObject(pendingGrant.detail_json,{});detail.expiry={expired_at:expiredAt,reason:'incentive_plan_closed_or_ended'};await tx.run("UPDATE incentive_reward_grants SET status='expired',detail_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[JSON.stringify(detail),pendingGrant.id]);}
   await recordIncentiveRewardEvent(tx,{participationId:row.id,eventType:'expired',fromStatus:row.status,toStatus:'expired',metadata:{source:'automation'}});
   await queueNotification(tx,{userId:row.user_id,type:'incentive',title:'طرح تشویقی پایان یافت',body:'مهلت یا وضعیت طرح «'+row.title+'» پایان یافته است و درخواست باز آن منقضی شد.',eventKey:`incentive:expired:${row.id}`});
   return true;
  });if(changed)expired++;
 }
 const plans=await db.all("SELECT * FROM incentive_plans WHERE status='active' AND (starts_at IS NULL OR starts_at<=CURRENT_TIMESTAMP) AND (ends_at IS NULL OR ends_at>CURRENT_TIMESTAMP)");
 for(const plan of plans){
  if(plan.start_mode==='automatic'){
   const users=await db.all("SELECT id FROM users WHERE role='user' AND status='active'");
   for(const user of users){
    let criteria;try{criteria=JSON.parse(plan.criteria_json||'{}')}catch{continue;}
    const target=Math.max(1,Object.keys(criteria).filter(k=>INCENTIVE_CRITERIA_KEYS.has(k)).length),id=crypto.randomUUID();
    const inserted=await db.transaction(async tx=>{
     const slot=await reserveIncentiveParticipantSlotTx(tx,plan.id);if(!slot.ok)return false;
     const configSnapshot=await buildIncentiveConfigSnapshot(plan,tx);
     const result=await tx.run("INSERT INTO incentive_participations (id,plan_id,user_id,status,progress_current,progress_target,reward_status,completed_at,config_snapshot_json) VALUES (?,?,?,'in_progress',?,?, 'not_issued',NULL,?) ON CONFLICT(plan_id,user_id) DO NOTHING",[id,plan.id,user.id,0,target,configSnapshot]);
     if(!Number(result?.affectedRows??result?.changes??result?.rowCount??0)){await releaseIncentiveParticipantSlotTx(tx,plan.id);return false;}
     await recordIncentiveRewardEvent(tx,{participationId:id,eventType:'automatically_enrolled',fromStatus:null,toStatus:'in_progress',metadata:{source:'automatic_start'}});return true;
    });if(inserted)enrolled++;
   }
  }
  const parts=await db.all("SELECT * FROM incentive_participations WHERE plan_id=? AND status='in_progress'",[plan.id]);
  for(const part of parts){
   let criteria;try{criteria=JSON.parse(plan.criteria_json||'{}')}catch{continue;}
   const stats=await incentiveStats(part.user_id);if(!stats)continue;
   const keys=Object.keys(criteria).filter(k=>INCENTIVE_CRITERIA_KEYS.has(k)),met=keys.filter(k=>stats[k]>=criteria[k]).length,target=Math.max(1,keys.length);
   await db.run("UPDATE incentive_participations SET progress_current=?,progress_target=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='in_progress'",[met,target,part.id]);
   if(plan.verification_mode!=='automatic'||!keys.length||met!==keys.length)continue;
   if(plan.request_mode==='manual'){
    const ready=await db.transaction(async tx=>{const updated=await tx.run("UPDATE incentive_participations SET status='ready_to_request',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='in_progress'",[part.id]);if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))return false;await recordIncentiveRewardEvent(tx,{participationId:part.id,eventType:'eligible_for_request',fromStatus:'in_progress',toStatus:'ready_to_request',metadata:{source:'automation'}});await queueNotification(tx,{userId:part.user_id,type:'incentive',title:'پاداش آمادهٔ درخواست است',body:'شرایط طرح «'+plan.title+'» تکمیل شده است. برای ارسال درخواست دریافت پاداش وارد حساب کاربری شوید.',eventKey:`incentive:ready-request:${part.id}`});return true;});continue;
   }
   if(plan.issuance_mode==='manual'){
    const ready=await db.transaction(async tx=>{const updated=await tx.run("UPDATE incentive_participations SET status='pending_review',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='in_progress'",[part.id]);if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))return false;await recordIncentiveRewardEvent(tx,{participationId:part.id,eventType:'automatic_review_requested',fromStatus:'in_progress',toStatus:'pending_review',metadata:{source:'automation',issuance_mode:'manual'}});await queueNotification(tx,{userId:part.user_id,type:'incentive',title:'درخواست بررسی پاداش ثبت شد',body:'شرایط طرح «'+plan.title+'» به‌صورت خودکار بررسی شد و برای تأیید نهایی به صف بررسی ارسال شد.',eventKey:`incentive:auto-review:${part.id}:user`});await queueIncentiveReviewers(tx,plan.title,'شرایط مشارکت در طرح «'+plan.title+'» تکمیل شده و برای تأیید صدور پاداش در صف بررسی قرار گرفته است.',`incentive:auto-review:${part.id}:reviewer`);return true;});continue;
   }
   let result;try{result=await issueAutomaticIncentiveReward(part.id,new Date().toISOString())}catch(error){console.error('Automatic incentive reward transaction failed:',error?.message||error);await db.transaction(tx=>queueIncentiveGrantConfigFailure(tx,{participationId:part.id,source:'automation_exception',reason:'issuance_error'})).catch(queueError=>console.error('Incentive grant failure notification could not be queued:',queueError?.message||queueError));continue;}
   if(result?.rewardLimitReached){rewardLimitReached++;continue;}
   if(result?.configurationError){configurationErrors++;await db.transaction(tx=>queueIncentiveGrantConfigFailure(tx,{participationId:part.id,source:'automation'}));continue;}
   if(result?.skipped||!result?.row)continue;completed++;if(result.rewardStatus==='issued')issued++;
  }
 }
 return {enrolled,completed,issued,configurationErrors,expired,rewardLimitReached};
}
app.get('/api/vip-plans',async(_req,res)=>{const rows=await db.all("SELECT id,name,description,default_duration_days,price_amount,permissions_json,reward_request_mode,reward_issuance_mode FROM vip_plans WHERE status='active' ORDER BY created_at DESC LIMIT 100");res.json(rows.map(({permissions_json,...r})=>({...r,permissions:normalizeVipPermissions(permissions_json)})))});
app.get('/api/incentive-plans',async(_req,res)=>{const rows=await db.all("SELECT p.id,p.title,p.description,p.start_mode,p.verification_mode,p.request_mode,p.issuance_mode,p.reward_type,p.reward_description,p.criteria_json,p.starts_at,p.ends_at,p.participant_limit,p.participant_count,p.reward_limit,p.reward_count,p.image_id,COALESCE(m.optimized_webp,m.path) image_url FROM incentive_plans p LEFT JOIN images m ON m.id=p.image_id WHERE p.status='active' AND (p.starts_at IS NULL OR p.starts_at<=CURRENT_TIMESTAMP) AND (p.ends_at IS NULL OR p.ends_at>CURRENT_TIMESTAMP) AND (p.reward_limit IS NULL OR p.reward_count<p.reward_limit) ORDER BY p.created_at DESC LIMIT 100");res.json(rows.map(({criteria_json,...r})=>({...r,criteria:validateIncentiveCriteria(JSON.parse(criteria_json||'{}'))||{}}))) });
app.get('/api/profile/incentive-participations',requireAuth,async(req,res)=>{
 const rows=await db.all('SELECT p.id,p.plan_id,p.status,p.progress_current,p.progress_target,p.completion_note,p.request_note,p.review_note,p.reviewed_by,p.reviewed_at,p.claimed_at,p.reward_status,p.enrolled_at,p.completed_at,p.reward_issued_at,p.config_snapshot_json,i.title,i.description,i.reward_type,i.reward_description,i.criteria_json,i.image_id,COALESCE(media.optimized_webp,media.path) image_url,i.verification_mode,i.request_mode,i.issuance_mode,i.start_mode,i.ends_at,reviewer.username reviewed_by_username FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id LEFT JOIN users reviewer ON reviewer.id=p.reviewed_by LEFT JOIN images media ON media.id=i.image_id WHERE p.user_id=? ORDER BY p.created_at DESC LIMIT 200',[req.user.id]);
 const stats=await incentiveStats(req.user.id);
 const result=await Promise.all(rows.map(async({criteria_json,config_snapshot_json,...row})=>{let criteria={};try{criteria=JSON.parse(criteria_json||'{}')}catch{};let configSnapshot=null;try{configSnapshot=JSON.parse(config_snapshot_json||'null')}catch{};if(configSnapshot&&typeof configSnapshot==='object'){criteria=parseJsonObject(configSnapshot.criteria,criteria);row.title=configSnapshot.title||row.title;row.description=configSnapshot.description??row.description;row.reward_type=configSnapshot.reward_type||row.reward_type;row.reward_description=configSnapshot.reward_description??row.reward_description;row.verification_mode=configSnapshot.verification_mode||row.verification_mode;row.request_mode=configSnapshot.request_mode||row.request_mode;row.issuance_mode=configSnapshot.issuance_mode||row.issuance_mode;row.start_mode=configSnapshot.start_mode||row.start_mode;row.ends_at=configSnapshot.ends_at??row.ends_at;if(!configSnapshot.reward_entitlement&&configSnapshot.reward_config?.plan_id&&row.reward_type==='vip'){const legacyPlan=await db.get('SELECT id,name,default_duration_days,permissions_json FROM vip_plans WHERE id=?',[configSnapshot.reward_config.plan_id]);if(legacyPlan)configSnapshot.reward_entitlement={kind:'vip',plan_id:legacyPlan.id,plan_name:legacyPlan.name,default_duration_days:legacyPlan.default_duration_days,permissions:normalizeVipPermissions(legacyPlan.permissions_json),legacy_fallback:true};}else if(!configSnapshot.reward_entitlement&&configSnapshot.reward_config?.plan_id&&row.reward_type==='blue_badge'){const legacyPlan=await db.get('SELECT id,name,issuance_method,renewal_policy,loss_behavior,criteria_json FROM blue_badge_plans WHERE id=?',[configSnapshot.reward_config.plan_id]);if(legacyPlan)configSnapshot.reward_entitlement={kind:'blue_badge',plan_id:legacyPlan.id,plan_name:legacyPlan.name,issuance_method:legacyPlan.issuance_method,renewal_policy:legacyPlan.renewal_policy,loss_behavior:legacyPlan.loss_behavior,criteria:parseJsonObject(legacyPlan.criteria_json,{}),legacy_fallback:true};}}const criteriaProgress={};for(const [key,target] of Object.entries(criteria))criteriaProgress[key]={current:Number(stats?.[key]||0),target:Number(target),met:Number(stats?.[key]||0)>=Number(target)};return {...row,config_snapshot:configSnapshot,criteria_progress:criteriaProgress};}));
 res.json(result);
});
app.get('/api/profile/incentive-reward-events',requireAuth,async(req,res)=>{const rows=await db.all('SELECT e.id,e.participation_id,e.actor_id,e.event_type,e.from_status,e.to_status,e.note,e.metadata_json,e.created_at,u.username actor_username FROM incentive_reward_events e JOIN incentive_participations p ON p.id=e.participation_id LEFT JOIN users u ON u.id=e.actor_id WHERE p.user_id=? ORDER BY e.created_at DESC LIMIT 500',[req.user.id]);res.json(await decorateBlueBadgeFlags(rows.map(({metadata_json,...event})=>({...event,user_id:event.actor_id,metadata:(()=>{try{return JSON.parse(metadata_json||'{}')}catch{return {}}})()}))))});
app.post('/api/incentive-plans/:id/join',requireAuth,async(req,res)=>{
 // Automatic-start campaigns can enroll users before criteria are met; scheduler tracks progress.
 const plan=await db.get("SELECT * FROM incentive_plans WHERE id=? AND status='active' AND (starts_at IS NULL OR starts_at<=CURRENT_TIMESTAMP) AND (ends_at IS NULL OR ends_at>CURRENT_TIMESTAMP)",[clean(req.params.id,191)]);
 if(!plan)return send(res,404,'INCENTIVE_NOT_AVAILABLE');
 const old=await db.get('SELECT id,status,reward_status FROM incentive_participations WHERE plan_id=? AND user_id=?',[plan.id,req.user.id]);
 if(old)return res.status(200).json({ok:true,id:old.id,status:old.status,reward_status:old.reward_status,already_joined:true});
 let criteria;try{criteria=JSON.parse(plan.criteria_json||'{}')}catch{return send(res,409,'INCENTIVE_CRITERIA_INVALID')}
 if(!criteria||typeof criteria!=='object'||Array.isArray(criteria)||!Object.keys(criteria).length||Object.keys(criteria).some(k=>!INCENTIVE_CRITERIA_KEYS.has(k)||!Number.isInteger(criteria[k])||criteria[k]<0||criteria[k]>1000000))return send(res,409,'INCENTIVE_CRITERIA_INVALID');
 const id=crypto.randomUUID(),target=Object.keys(criteria).length,criteriaAlreadyMet=plan.verification_mode==='automatic'&&await evaluateIncentivePlan(plan,req.user.id);
 let result;
 try{result=await db.transaction(async tx=>{
  const slot=await reserveIncentiveParticipantSlotTx(tx,plan.id);if(!slot.ok)return slot.reason==='reward'?{rewardLimitReached:true}:{participantLimitReached:true};
  const configSnapshot=await buildIncentiveConfigSnapshot(plan,tx);
  const inserted=await tx.run("INSERT INTO incentive_participations (id,plan_id,user_id,status,progress_current,progress_target,reward_status,completed_at,reward_issued_at,config_snapshot_json) VALUES (?,?,?,'in_progress',0,?,'not_issued',NULL,NULL,?) ON CONFLICT(plan_id,user_id) DO NOTHING",[id,plan.id,req.user.id,target,configSnapshot]);
  if(!Number(inserted?.affectedRows??inserted?.changes??inserted?.rowCount??0)){await releaseIncentiveParticipantSlotTx(tx,plan.id);const existing=await tx.get('SELECT id,status,reward_status FROM incentive_participations WHERE plan_id=? AND user_id=?',[plan.id,req.user.id]);return existing?{existing}:{conflict:true}}
  await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'joined',fromStatus:null,toStatus:'in_progress',metadata:{plan_id:plan.id}});
  if(criteriaAlreadyMet&&plan.request_mode==='manual'){
   const changed=await tx.run("UPDATE incentive_participations SET status='ready_to_request',progress_current=progress_target,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='in_progress'",[id]);
   if(Number(changed?.affectedRows??changed?.changes??changed?.rowCount??0)){await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'eligible_for_request',fromStatus:'in_progress',toStatus:'ready_to_request',metadata:{source:'join'}});await queueNotification(tx,{userId:req.user.id,type:'incentive',title:'پاداش آمادهٔ درخواست است',body:'شرایط طرح «'+plan.title+'» تکمیل شده است. برای ارسال درخواست دریافت پاداش اقدام کنید.',eventKey:`incentive:join:${id}:ready`});return {created:true,status:'ready_to_request'}}
  }
  if(criteriaAlreadyMet&&plan.issuance_mode==='manual'){
   const changed=await tx.run("UPDATE incentive_participations SET status='pending_review',progress_current=progress_target,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='in_progress'",[id]);
   if(Number(changed?.affectedRows??changed?.changes??changed?.rowCount??0)){await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'automatic_review_requested',fromStatus:'in_progress',toStatus:'pending_review',metadata:{source:'join',issuance_mode:'manual'}});await queueNotification(tx,{userId:req.user.id,type:'incentive',title:'درخواست بررسی پاداش ثبت شد',body:'شرایط طرح «'+plan.title+'» تکمیل شده و برای تأیید نهایی به صف بررسی ارسال شد.',eventKey:`incentive:join:${id}:pending`});await queueIncentiveReviewers(tx,plan.title,'شرایط مشارکت در طرح «'+plan.title+'» تکمیل شده و برای تأیید صدور پاداش در صف بررسی قرار گرفته است.',`incentive:join:${id}:reviewer`);return {created:true,status:'pending_review'}}
  }
  return {created:true,status:'in_progress',needsAutomaticReward:criteriaAlreadyMet&&plan.request_mode!=='manual'&&plan.issuance_mode!=='manual'};
 });}catch(error){console.error('Incentive join failed:',error);return send(res,409,'INCENTIVE_JOIN_CONFLICT')}
 if(result.rewardLimitReached)return send(res,409,'INCENTIVE_REWARD_LIMIT_REACHED');if(result.participantLimitReached)return send(res,409,'INCENTIVE_PARTICIPANT_LIMIT_REACHED');if(result.conflict)return send(res,409,'INCENTIVE_JOIN_CONFLICT');if(result.existing)return res.status(200).json({ok:true,id:result.existing.id,status:result.existing.status,reward_status:result.existing.reward_status,already_joined:true});
 let status=result.status,rewardStatus='not_issued',rewardLimitReached=false;
 if(result.needsAutomaticReward){const issued=await issueAutomaticIncentiveReward(id,new Date().toISOString());if(issued?.row){status='completed';rewardStatus=issued.rewardStatus}else if(issued?.rewardLimitReached)rewardLimitReached=true}
 res.status(201).json({ok:true,id,status,reward_status:rewardStatus,reward_limit_reached:rewardLimitReached});
});
app.post('/api/incentive-participations/:id/complete',requireAuth,async(req,res)=>{
 const id=clean(req.params.id,191),note=clean(req.body?.note,1500).trim();let outcome;
 try{outcome=await db.transaction(async tx=>{
  const p=await tx.get("SELECT p.*,i.verification_mode,i.request_mode,i.title,i.status plan_status,i.ends_at FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.id=? AND p.user_id=?",[id,req.user.id]);
  if(!p)return {missing:true};if(p.status!=='in_progress')return {conflict:true};
  if(p.plan_status!=='active'||(p.ends_at&&Date.parse(p.ends_at)<=Date.now()))return {inactive:true};
  if(p.verification_mode==='automatic')return {automatic:true};
  const next=p.request_mode==='manual'?'ready_to_request':'pending_review';
  const updated=await tx.run("UPDATE incentive_participations SET status=?,completion_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='in_progress'",[next,note||null,id]);
  if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))return {conflict:true};
  await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'completion_submitted',fromStatus:'in_progress',toStatus:next,note,metadata:{verification_mode:p.verification_mode}});
  if(next==='pending_review'){
   await queueNotification(tx,{userId:req.user.id,type:'incentive',title:'درخواست بررسی ثبت شد',body:'اطلاعات تکمیل طرح برای بررسی ارسال شد.',eventKey:`incentive:completion:${id}:user`});
   await queueIncentiveReviewers(tx,p.title,'یک شرکت‌کننده اطلاعات تکمیل طرح «'+p.title+'» را برای بررسی فرستاده است.',`incentive:completion:${id}:reviewer`);
  }else await queueNotification(tx,{userId:req.user.id,type:'incentive',title:'شرایط طرح تکمیل شد',body:'شرایط طرح «'+p.title+'» تکمیل شده است. برای ارسال درخواست دریافت پاداش اقدام کنید.',eventKey:`incentive:completion:${id}:ready`});
  return {status:next};
 });}catch(error){console.error('Incentive completion submission failed:',error);return send(res,500,'INCENTIVE_COMPLETION_FAILED')}
 if(outcome.missing)return send(res,404,'PARTICIPATION_NOT_FOUND');if(outcome.conflict)return send(res,409,'PARTICIPATION_NOT_IN_PROGRESS');if(outcome.inactive)return send(res,409,'INCENTIVE_NOT_ACTIVE');if(outcome.automatic)return send(res,409,'AUTOMATIC_COMPLETION_ONLY');
 res.json({ok:true,id,status:outcome.status});
});
app.get('/api/admin/incentive-plans',requireAdmin,async(req,res)=>{const own=req.user.role==='owner';const rows=await db.all(`SELECT i.*,u.username creator_username FROM incentive_plans i LEFT JOIN users u ON u.id=i.created_by ${own?'':'WHERE i.created_by=?'} ORDER BY i.created_at DESC LIMIT 200`,own?[]:[req.user.id]);res.json(rows)});
app.post('/api/admin/incentive-plans',requireAdmin,async(req,res)=>{const title=clean(req.body?.title,200).trim(),description=clean(req.body?.description,3000).trim(),startMode=['manual','automatic'].includes(req.body?.start_mode)?req.body.start_mode:null,verifyMode=['manual','automatic'].includes(req.body?.verification_mode)?req.body.verification_mode:null,requestMode=['manual','automatic'].includes(req.body?.request_mode)?req.body.request_mode:'automatic',issuanceMode=['manual','automatic'].includes(req.body?.issuance_mode)?req.body.issuance_mode:'automatic',rewardType=['custom','vip','blue_badge','xp_coins'].includes(req.body?.reward_type)?req.body.reward_type:null,rewardDescription=clean(req.body?.reward_description,500).trim(),participantLimit=req.body?.participant_limit==null||req.body?.participant_limit===''?null:Number(req.body.participant_limit),rewardLimit=req.body?.reward_limit==null||req.body?.reward_limit===''?null:Number(req.body.reward_limit),imageId=req.body?.image_id==null||req.body?.image_id===''?null:clean(req.body.image_id,191);if(!title||!startMode||!verifyMode||!requestMode||!issuanceMode||!rewardType||!rewardDescription||!(participantLimit===null||(Number.isSafeInteger(participantLimit)&&participantLimit>=1&&participantLimit<=1000000))||!(rewardLimit===null||(Number.isSafeInteger(rewardLimit)&&rewardLimit>=1&&rewardLimit<=1000000)))return send(res,422,'INVALID_INCENTIVE_PLAN');let rewardConfig=null;if(rewardType==='custom'){if(req.body?.reward_config!==undefined&&req.body?.reward_config!==null)return send(res,422,'REWARD_CONFIG_NOT_ALLOWED')}else if(rewardType==='xp_coins'){if(req.user.role!=='owner')return send(res,403,'OWNER_ONLY_REWARD_CONFIGURATION');const cfg=req.body?.reward_config||{};const xp=Number(cfg.xp_amount||0),coins=Number(cfg.coins_amount||0);if(!Number.isSafeInteger(xp)||xp<0||xp>1000000000||!Number.isSafeInteger(coins)||coins<0||coins>1000000000||(!xp&&!coins))return send(res,422,'INVALID_CLUB_REWARD_CONFIG');rewardConfig={xp_amount:xp,coins_amount:coins}}else{if(req.user.role!=='owner')return send(res,403,'OWNER_ONLY_REWARD_CONFIGURATION');const cfg=req.body?.reward_config;if(!cfg||typeof cfg!=='object'||Array.isArray(cfg)||typeof cfg.plan_id!=='string'||!cfg.plan_id.trim())return send(res,422,'INCENTIVE_REWARD_CONFIG_REQUIRED');const days=cfg.duration_days==null||cfg.duration_days===''?null:Number(cfg.duration_days);if(days!==null&&(!Number.isInteger(days)||days<1||days>3650))return send(res,422,'INVALID_DURATION');if(rewardType==='vip'){const target=await db.get("SELECT id FROM vip_plans WHERE id=? AND status='active'",[clean(cfg.plan_id,191).trim()]);if(!target)return send(res,422,'INCENTIVE_VIP_PLAN_NOT_ACTIVE')}else{const target=await db.get("SELECT id FROM blue_badge_plans WHERE id=? AND status='active'",[clean(cfg.plan_id,191).trim()]);if(!target)return send(res,422,'INCENTIVE_BADGE_PLAN_NOT_ACTIVE')}rewardConfig={plan_id:clean(cfg.plan_id,191).trim(),duration_days:days}}if(imageId&&!await db.get('SELECT id FROM images WHERE id=?',[imageId]))return send(res,422,'INVALID_INCENTIVE_IMAGE');const criteria=validateIncentiveCriteria(req.body?.criteria);if((verifyMode==='automatic'||startMode==='automatic')&&!criteria)return send(res,422,'AUTOMATIC_CRITERIA_REQUIRED');const starts=req.body?.starts_at?new Date(req.body.starts_at):null,ends=req.body?.ends_at?new Date(req.body.ends_at):null;if((starts&&!Number.isFinite(starts.getTime()))||(ends&&!Number.isFinite(ends.getTime()))||(starts&&ends&&ends<=starts))return send(res,422,'INVALID_INCENTIVE_DATES');const id=crypto.randomUUID(),status=req.user.role==='owner'?(req.body?.publish===true?'active':'draft'):'pending_approval';await db.run('INSERT INTO incentive_plans (id,title,description,status,start_mode,verification_mode,request_mode,issuance_mode,reward_type,reward_description,reward_config_json,criteria_json,starts_at,ends_at,participant_limit,reward_limit,image_id,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[id,title,description||null,status,startMode,verifyMode,requestMode,issuanceMode,rewardType,rewardDescription,rewardConfig?JSON.stringify(rewardConfig):null,JSON.stringify(criteria||{}),starts?starts.toISOString().slice(0,19).replace('T',' '):null,ends?ends.toISOString().slice(0,19).replace('T',' '):null,participantLimit,rewardLimit,imageId,req.user.id]);await audit(req.user.id,'SUBMIT_INCENTIVE_PLAN','incentive_plan',id,{status,title,request_mode:requestMode,issuance_mode:issuanceMode});res.status(201).json({ok:true,id,status,title,request_mode:requestMode,issuance_mode:issuanceMode})});
app.get('/api/admin/access/incentive-images',requireAdmin,async(_req,res)=>res.json(await db.all('SELECT id,filename,COALESCE(optimized_webp,path) image_url,mime_type,size,created_at FROM images ORDER BY created_at DESC LIMIT 200')));
app.get('/api/admin/access/incentive-plans',requireAdmin,async(_req,res)=>res.json(await db.all('SELECT i.*,u.username creator_username,COALESCE(m.optimized_webp,m.path) image_url FROM incentive_plans i LEFT JOIN users u ON u.id=i.created_by LEFT JOIN images m ON m.id=i.image_id ORDER BY i.created_at DESC LIMIT 300')));
app.patch('/api/admin/access/incentive-plans/:id',requireAdmin,async(req,res)=>{const id=clean(req.params.id,191),plan=await db.get('SELECT id,created_by,start_mode,verification_mode,participant_count,participant_limit,reward_count,reward_limit,image_id FROM incentive_plans WHERE id=?',[id]);if(!plan)return send(res,404,'INCENTIVE_NOT_FOUND');const status=req.body?.status!==undefined?(['draft','active','paused','archived','rejected'].includes(req.body.status)?req.body.status:null):undefined;if(req.body?.status!==undefined&&!status)return send(res,422,'INVALID_INCENTIVE_STATUS');const configKeys=['title','description','start_mode','verification_mode','request_mode','issuance_mode','reward_description','criteria','image_id'];const changing=configKeys.some(k=>req.body?.[k]!==undefined);if(changing){const count=Number((await db.get('SELECT COUNT(*) count FROM incentive_participations WHERE plan_id=?',[id]))?.count||0);if(count>0)return send(res,409,'PLAN_HAS_PARTICIPANTS_CONFIG_LOCKED');}const updates=[],values=[],meta={};let participantLimitUpdate,rewardLimitUpdate;if(req.body?.participant_limit!==undefined){const raw=req.body.participant_limit,limit=raw===null||raw===''?null:Number(raw);if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>1000000))return send(res,422,'INVALID_PARTICIPANT_LIMIT');if(limit!==null&&limit<Number(plan.participant_count||0))return send(res,409,'PARTICIPANT_LIMIT_BELOW_CURRENT_COUNT');updates.push('participant_limit=?');values.push(limit);participantLimitUpdate=limit;meta.participant_limit=limit;}if(req.body?.reward_limit!==undefined){const raw=req.body.reward_limit,limit=raw===null||raw===''?null:Number(raw);if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>1000000))return send(res,422,'INVALID_REWARD_LIMIT');if(limit!==null&&limit<Number(plan.reward_count||0))return send(res,409,'REWARD_LIMIT_BELOW_CURRENT_COUNT');updates.push('reward_limit=?');values.push(limit);rewardLimitUpdate=limit;meta.reward_limit=limit;}if(status!==undefined){updates.push('status=?','approved_by=?','approved_at=CASE WHEN ?=\'active\' THEN CURRENT_TIMESTAMP ELSE approved_at END');values.push(status,status==='active'?req.user.id:null,status);meta.status=status;}if(req.body?.title!==undefined){const title=clean(req.body.title,200).trim();if(!title)return send(res,422,'INVALID_INCENTIVE_TITLE');updates.push('title=?');values.push(title);meta.title=title;}if(req.body?.description!==undefined){updates.push('description=?');values.push(clean(req.body.description,3000).trim()||null);}if(req.body?.image_id!==undefined){const imageId=req.body.image_id===null||req.body.image_id===''?null:clean(req.body.image_id,191);if(imageId&&!await db.get('SELECT id FROM images WHERE id=?',[imageId]))return send(res,422,'INVALID_INCENTIVE_IMAGE');updates.push('image_id=?');values.push(imageId);meta.image_id=imageId;}for(const [field,allowed] of [['start_mode',['manual','automatic']],['verification_mode',['manual','automatic']],['request_mode',['manual','automatic']],['issuance_mode',['manual','automatic']]])if(req.body?.[field]!==undefined){if(!allowed.includes(req.body[field]))return send(res,422,'INVALID_INCENTIVE_WORKFLOW_MODE');updates.push(field+'=?');values.push(req.body[field]);meta[field]=req.body[field];}if(req.body?.reward_description!==undefined){const value=clean(req.body.reward_description,500).trim();if(!value)return send(res,422,'INVALID_REWARD_DESCRIPTION');updates.push('reward_description=?');values.push(value);}if(req.body?.criteria!==undefined){const criteria=validateIncentiveCriteria(req.body.criteria);if(!criteria&&((req.body.verification_mode??plan.verification_mode)==='automatic'||(req.body.start_mode??plan.start_mode)==='automatic'))return send(res,422,'INVALID_INCENTIVE_CRITERIA');updates.push('criteria_json=?');values.push(JSON.stringify(criteria||{}));meta.criteria_updated=true;}if(!updates.length)return send(res,422,'NO_INCENTIVE_PLAN_CHANGES');updates.push('updated_at=CURRENT_TIMESTAMP');values.push(id);let where=' WHERE id=?';if(req.body?.participant_limit!==undefined){where+=' AND (participant_count<=? OR ? IS NULL)';values.push(participantLimitUpdate,participantLimitUpdate)}if(req.body?.reward_limit!==undefined){where+=' AND (reward_count<=? OR ? IS NULL)';values.push(rewardLimitUpdate,rewardLimitUpdate)}const updated=await db.run('UPDATE incentive_plans SET '+updates.join(',')+where,values);if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0)){if(req.body?.participant_limit!==undefined||req.body?.reward_limit!==undefined){const current=await db.get('SELECT participant_count,participant_limit,reward_count,reward_limit FROM incentive_plans WHERE id=?',[id]);if(!current||(participantLimitUpdate!==undefined&&participantLimitUpdate!==null&&Number(current.participant_count||0)>participantLimitUpdate)||(rewardLimitUpdate!==undefined&&rewardLimitUpdate!==null&&Number(current.reward_count||0)>rewardLimitUpdate))return send(res,409,rewardLimitUpdate!==undefined&&rewardLimitUpdate!==null&&Number(current?.reward_count||0)>rewardLimitUpdate?'REWARD_LIMIT_BELOW_CURRENT_COUNT':'PARTICIPANT_LIMIT_BELOW_CURRENT_COUNT')}}await audit(req.user.id,'UPDATE_INCENTIVE_PLAN','incentive_plan',id,{...meta,created_by:plan.created_by});res.json({ok:true,id,...meta})});
app.post('/api/admin/access/incentive-automation/run',requireOwner,async(req,res)=>{const result=await runIncentiveAutomation();await audit(req.user.id,'RUN_INCENTIVE_AUTOMATION','incentive_plan','all',result);res.json({ok:true,...result})});
async function finalizeIncentiveRewardTx(tx, participationId, actorId, expectedStatus) {
 const row=await tx.get("SELECT p.*,i.title,i.status plan_status,i.ends_at,i.verification_mode,i.request_mode,i.issuance_mode,i.reward_type,i.reward_description,i.reward_config_json,i.criteria_json FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.id=? AND p.status=?",[participationId,expectedStatus]);
 if(!row)return {conflict:true};
 if(row.plan_status!=='active'||(row.ends_at&&Date.parse(row.ends_at)<=Date.now()))return {inactive:true};
 if(row.verification_mode==='automatic'){
  let criteria;try{criteria=JSON.parse(row.criteria_json||'{}')}catch{return {ineligible:true}}
  if(!await evaluateIncentivePlan({criteria_json:JSON.stringify(criteria)},row.user_id))return {ineligible:true};
 }
 let rewardStatus='pending_delivery',grantId=null,kind=row.reward_type,detail={};
 if(row.reward_type==='vip'||row.reward_type==='blue_badge'){
  let cfg;try{cfg=JSON.parse(row.reward_config_json||'null')}catch{cfg=null}
  if(!cfg||typeof cfg.plan_id!=='string'||!cfg.plan_id.trim())return {configurationError:true};
  let duration=cfg.duration_days==null?null:Number(cfg.duration_days);
  if(row.reward_type==='vip'){
   const plan=await resolveIncentiveVipEntitlement(tx,row,cfg);if(!plan)return {configurationError:true};
   if(duration===null&&plan.default_duration_days!==null)duration=Number(plan.default_duration_days);
   if(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>3650))return {configurationError:true};
   const expires=duration?new Date(Date.now()+duration*86400000).toISOString():null;grantId=crypto.randomUUID();detail={grant_id:grantId,expires_at:expires,permissions:plan.permissions};
  } else {
   const plan=await resolveIncentiveBadgeEntitlement(tx,row,cfg);if(!plan)return {configurationError:true};
   if(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>3650))return {configurationError:true};
   const expires=duration?new Date(Date.now()+duration*86400000).toISOString():null;grantId=crypto.randomUUID();detail={grant_id:grantId,expires_at:expires};
  }
  rewardStatus='issued';
 } else if(row.reward_type==='xp_coins'){let cfg;try{cfg=JSON.parse(row.reward_config_json||'null')}catch{cfg=null};if(!cfg||!Number.isSafeInteger(Number(cfg.xp_amount||0))||!Number.isSafeInteger(Number(cfg.coins_amount||0))||Number(cfg.xp_amount||0)<0||Number(cfg.coins_amount||0)<0||(!Number(cfg.xp_amount||0)&&!Number(cfg.coins_amount||0)))return {configurationError:true};grantId=crypto.randomUUID();detail={xp_amount:Number(cfg.xp_amount||0),coins_amount:Number(cfg.coins_amount||0)};rewardStatus='issued';
 } else if(row.reward_type!=='custom') return {configurationError:true};
 const now=new Date().toISOString(),reserveSlot=!row.reward_slot_reserved_at;
 if(reserveSlot&&!(await reserveIncentiveRewardSlotTx(tx,row.plan_id)))return {rewardLimitReached:true};
 const update=await tx.run("UPDATE incentive_participations SET status='completed',reward_status=?,completed_at=?,reward_issued_at=?,reward_slot_reserved_at=COALESCE(reward_slot_reserved_at,?),claimed_at=CASE WHEN ?='claim' THEN ? ELSE claimed_at END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?",[rewardStatus,now,rewardStatus==='issued'?now:null,now,expectedStatus==='approved_ready_to_claim'?'claim':'review',now,participationId,expectedStatus]);
 // Claim the participation state before writing any grant. A concurrent request that
 // loses this compare-and-set exits without creating a grant; a later insert failure
 // still rolls the state transition back because both writes share this transaction.
 if(!Number(update?.affectedRows??update?.changes??update?.rowCount??0)){if(reserveSlot)await releaseIncentiveRewardSlotTx(tx,row.plan_id);return {conflict:true};}
 if(row.reward_type==='xp_coins'){detail=await issueClubCurrencyRewardTx(tx,{participationId,userId:row.user_id,config:JSON.parse(row.reward_config_json||'{}'),actorId});}
 if(row.reward_type==='vip'){
  const vipPlanId=JSON.parse(row.reward_config_json).plan_id,vipSnapshot=await buildIncentiveVipGrantSnapshot(tx,row,vipPlanId);await tx.run("INSERT INTO vip_grants (id,user_id,plan_id,incentive_participation_id,source,status,expires_at,permissions_json,issued_by,plan_snapshot_json) VALUES (?,?,?,?,?,'active',?,?,?,?)",[grantId,row.user_id,vipPlanId,participationId,'incentive',detail.expires_at,JSON.stringify(detail.permissions),actorId,vipSnapshot]);
 }else if(row.reward_type==='blue_badge'){
  const badgePlanId=JSON.parse(row.reward_config_json).plan_id,badgeSnapshot=await buildIncentiveBadgeGrantSnapshot(tx,row,badgePlanId);await tx.run("INSERT INTO blue_badge_grants (id,user_id,plan_id,incentive_participation_id,source,status,expires_at,issued_by,plan_snapshot_json) VALUES (?,?,?,?,?,'active',?,?,?)",[grantId,row.user_id,badgePlanId,participationId,'incentive',detail.expires_at,actorId,badgeSnapshot]);
  await recordBlueBadgeEvent(tx,{grantId,userId:row.user_id,planId:JSON.parse(row.reward_config_json).plan_id,actorId,eventType:'incentive_reward_granted',fromStatus:null,toStatus:'active',metadata:{source:'incentive',participation_id:participationId,expires_at:detail.expires_at}});
 }
 await tx.run("INSERT INTO incentive_reward_grants (id,participation_id,reward_kind,grant_id,status,detail_json) VALUES (?,?,?,?,?,?) ON CONFLICT(participation_id,reward_kind) DO NOTHING",[crypto.randomUUID(),participationId,kind,grantId,rewardStatus,JSON.stringify({...detail,actor_id:actorId,finalized_at:now})]);
 await tx.run("UPDATE incentive_reward_grants SET grant_id=?,status=?,detail_json=?,updated_at=CURRENT_TIMESTAMP WHERE participation_id=? AND reward_kind=?",[grantId,rewardStatus,JSON.stringify({...detail,actor_id:actorId,finalized_at:now}),participationId,kind]);
 await recordIncentiveRewardEvent(tx,{participationId,actorId,eventType:rewardStatus==='pending_delivery'?'reward_pending_delivery':expectedStatus==='approved_ready_to_claim'?'reward_claimed':'reward_issued',fromStatus:expectedStatus,toStatus:rewardStatus==='pending_delivery'?'pending_delivery':'completed',metadata:{reward_kind:kind,reward_status:rewardStatus,grant_id:grantId}});
 if(rewardStatus==='pending_delivery')await queueIncentiveOwners(tx,'پاداش سفارشی در انتظار تحویل','پاداش سفارشی طرح «'+row.title+'» آمادهٔ تحویل به کاربر است.',`incentive:custom-delivery-pending:${participationId}`);
 if(expectedStatus==='approved_ready_to_claim')await queueNotification(tx,{userId:row.user_id,type:'incentive',title:'دریافت پاداش ثبت شد',body:rewardStatus==='issued'?'پاداش واقعی طرح با موفقیت صادر شد.':'درخواست دریافت ثبت شد؛ تحویل پاداش سفارشی در انتظار اقدام مالک است.',eventKey:`incentive:claim:${participationId}`});
 return {row,rewardStatus,grantId,kind};
}
app.post('/api/incentive-participations/:id/request-reward',requireAuth,async(req,res)=>{
 const id=clean(req.params.id,191),note=clean(req.body?.note,1500).trim();
 let outcome;
 try{outcome=await db.transaction(async tx=>{
  const p=await tx.get("SELECT p.*,i.status plan_status,i.ends_at,i.verification_mode,i.request_mode,i.criteria_json,i.title FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.id=? AND p.user_id=?",[id,req.user.id]);
  if(!p)return {missing:true};
  if(!['ready_to_request','needs_info'].includes(p.status)||p.request_mode!=='manual')return {conflict:true};
  if(p.status==='needs_info'&&!note)return {noteRequired:true};
  if(p.plan_status!=='active'||(p.ends_at&&Date.parse(p.ends_at)<=Date.now()))return {inactive:true};
  if(p.verification_mode==='automatic'&&!await evaluateIncentivePlan({criteria_json:p.criteria_json},req.user.id))return {ineligible:true};
  const updated=await tx.run("UPDATE incentive_participations SET status='pending_review',request_note=?,review_note=NULL,reviewed_by=NULL,reviewed_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status=?",[note||p.completion_note||null,id,req.user.id,p.status]);
  if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))return {conflict:true};
  const notificationEventId=await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'reward_requested',fromStatus:p.status,toStatus:'pending_review',note,metadata:{plan_id:p.plan_id}});
  const message=`کاربر ${req.user.username||req.user.email} برای طرح «${p.title}» درخواست بررسی فرستاده است.`;
  await queueNotification(tx,{userId:req.user.id,type:'incentive',title:'درخواست پاداش ثبت شد',body:'درخواست دریافت پاداش برای بررسی ارسال شد.',eventKey:`incentive:event:${notificationEventId}:user`});
  await queueIncentiveReviewers(tx,p.title,message,`incentive:event:${notificationEventId}:reviewer`);
  return {row:p};
 });}catch(error){console.error('Incentive reward request failed:',error);return send(res,500,'INCENTIVE_REQUEST_FAILED')}
 if(outcome.missing)return send(res,404,'PARTICIPATION_NOT_FOUND');if(outcome.conflict)return send(res,409,'INCENTIVE_REQUEST_NOT_AVAILABLE');if(outcome.noteRequired)return send(res,422,'REQUESTED_INFORMATION_REQUIRED');if(outcome.inactive)return send(res,409,'INCENTIVE_NOT_ACTIVE');if(outcome.ineligible)return send(res,409,'INCENTIVE_CRITERIA_NOT_MET');
 res.status(201).json({ok:true,id,status:'pending_review'});
});
app.post('/api/incentive-participations/:id/claim-reward',requireAuth,async(req,res)=>{
 const id=clean(req.params.id,191);let result;
 try{result=await db.transaction(tx=>finalizeIncentiveRewardTx(tx,id,req.user.id,'approved_ready_to_claim'))}catch(error){console.error('Incentive reward claim failed:',error);return send(res,500,'INCENTIVE_CLAIM_FAILED')}
 if(result.rewardLimitReached)return send(res,409,'INCENTIVE_REWARD_LIMIT_REACHED');if(result.conflict)return send(res,409,'REWARD_NOT_READY_TO_CLAIM');if(result.inactive)return send(res,409,'INCENTIVE_NOT_ACTIVE');if(result.ineligible)return send(res,409,'INCENTIVE_CRITERIA_NOT_MET');if(result.configurationError){await db.transaction(tx=>queueIncentiveGrantConfigFailure(tx,{participationId:id,actorId:req.user.id,source:'claim'}));return send(res,409,'INCENTIVE_REWARD_CONFIGURATION_INVALID')}
 res.json({ok:true,id,status:'completed',reward_status:result.rewardStatus});
});
app.get('/api/admin/access/incentive-reward-requests',requireAdmin,async(req,res)=>{
 const rows=await db.all("SELECT p.id,p.user_id,p.plan_id,p.status,p.progress_current,p.progress_target,p.completion_note,p.request_note,p.review_note,p.reviewed_by,p.reviewed_at,p.enrolled_at,p.updated_at,p.config_snapshot_json,i.title,i.description,i.reward_type,i.reward_description,i.request_mode,i.issuance_mode,i.verification_mode,i.criteria_json,u.username,u.email,reviewer.username reviewed_by_username FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id JOIN users u ON u.id=p.user_id LEFT JOIN users reviewer ON reviewer.id=p.reviewed_by WHERE p.status IN ('pending_review','needs_info') ORDER BY p.updated_at ASC LIMIT 300");
 const ids=rows.map(x=>x.id),events=ids.length?await db.all('SELECT e.*,u.username actor_username FROM incentive_reward_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.participation_id IN ('+ids.map(()=>'?').join(',')+') ORDER BY e.created_at ASC',ids):[];
 const byId=new Map();for(const event of events){if(!byId.has(event.participation_id))byId.set(event.participation_id,[]);let metadata={};try{metadata=JSON.parse(event.metadata_json||'{}')}catch{}byId.get(event.participation_id).push({...event,metadata});}
 const statsCache=new Map();
 for(const row of rows){let snapshot=null;try{snapshot=JSON.parse(row.config_snapshot_json||'null')}catch{};const criteria=parseJsonObject(snapshot?.criteria,row.criteria_json?parseJsonObject(row.criteria_json,{}):{});if(!statsCache.has(row.user_id))statsCache.set(row.user_id,await incentiveStats(row.user_id));const stats=statsCache.get(row.user_id)||{};row.criteria_progress=Object.fromEntries(Object.entries(criteria).map(([key,target])=>[key,{current:Number(stats[key]||0),target:Number(target),met:Number(stats[key]||0)>=Number(target)}]));row.title=snapshot?.title||row.title;row.description=snapshot?.description??row.description;row.reward_type=snapshot?.reward_type||row.reward_type;row.reward_description=snapshot?.reward_description??row.reward_description;row.verification_mode=snapshot?.verification_mode||row.verification_mode;row.request_mode=snapshot?.request_mode||row.request_mode;row.issuance_mode=snapshot?.issuance_mode||row.issuance_mode;row.reward_entitlement=snapshot?.reward_entitlement||null;row.reward_config=snapshot?.reward_config||null;row.snapshot_version=snapshot?.snapshot_version||null;row.start_mode=snapshot?.start_mode||row.start_mode||'manual';if(!row.reward_entitlement&&row.reward_config?.plan_id&&row.reward_type==='vip'){const legacyPlan=await db.get('SELECT id,name,default_duration_days,permissions_json FROM vip_plans WHERE id=?',[row.reward_config.plan_id]);if(legacyPlan)row.reward_entitlement={kind:'vip',plan_id:legacyPlan.id,plan_name:legacyPlan.name,default_duration_days:legacyPlan.default_duration_days,permissions:normalizeVipPermissions(legacyPlan.permissions_json),legacy_fallback:true};}row.review_actionable=row.status==='pending_review';row.event_history=byId.get(row.id)||[];delete row.criteria_json;delete row.config_snapshot_json;}
 res.json(rows);
});
app.post('/api/admin/access/incentive-reward-requests/:id/review',requireAdmin,async(req,res)=>{
 const id=clean(req.params.id,191),decision=['approved','rejected','needs_info'].includes(req.body?.decision)?req.body.decision:null,note=clean(req.body?.reason,1500).trim();if(!decision)return send(res,422,'INVALID_REVIEW_DECISION');if(decision!=='approved'&&note.length<3)return send(res,422,'REVIEW_REASON_REQUIRED');
 let result;
 try{result=await db.transaction(async tx=>{
  const row=await tx.get("SELECT p.*,i.title,i.status plan_status,i.ends_at,i.verification_mode,i.issuance_mode,i.reward_type,i.reward_description,i.reward_config_json,i.criteria_json FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.id=? AND p.status='pending_review'",[id]);if(!row)return {conflict:true};
  if(decision==='approved'&&(row.plan_status!=='active'||(row.ends_at&&Date.parse(row.ends_at)<=Date.now())))return {inactive:true};
  if(decision==='approved'&&row.verification_mode==='automatic'&&!await evaluateIncentivePlan({criteria_json:row.criteria_json},row.user_id))return {ineligible:true};
  const now=new Date().toISOString();
  if(decision==='approved'&&row.issuance_mode==='automatic'){
   const finalized=await finalizeIncentiveRewardTx(tx,id,req.user.id,'pending_review');if(finalized.rewardLimitReached||finalized.conflict||finalized.inactive||finalized.ineligible||finalized.configurationError)return finalized;
   await tx.run("UPDATE incentive_participations SET reviewed_by=?,reviewed_at=?,review_note=? WHERE id=?",[req.user.id,now,note||null,id]);const notificationEventId=await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'review_approved',fromStatus:'pending_review',toStatus:'completed',note,metadata:{issuance_mode:row.issuance_mode}});await queueNotification(tx,{userId:row.user_id,type:'incentive',title:'درخواست پاداش تأیید شد',body:'درخواست شما تأیید شد و پاداش صادر شد.',eventKey:`incentive:event:${notificationEventId}:user`});return {row:finalized.row,status:'completed',reward_status:finalized.rewardStatus};
  }
  const next=decision==='approved'?'approved_ready_to_claim':decision==='rejected'?'rejected':'needs_info';
  const reserveSlot=decision==='approved'&&!row.reward_slot_reserved_at;if(reserveSlot&&!(await reserveIncentiveRewardSlotTx(tx,row.plan_id)))return {rewardLimitReached:true};
  const updated=await tx.run("UPDATE incentive_participations SET status=?,reviewed_by=?,reviewed_at=?,review_note=?,reward_status=?,reward_slot_reserved_at=CASE WHEN ?='approved' THEN COALESCE(reward_slot_reserved_at,?) ELSE reward_slot_reserved_at END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending_review'",[next,req.user.id,now,note||null,decision==='approved'?'approved':'not_issued',decision,now,id]);if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0)){if(reserveSlot)await releaseIncentiveRewardSlotTx(tx,row.plan_id);return {conflict:true};}
  const ledgerStatus=decision==='approved'?'approved':decision==='rejected'?'rejected':'pending',ledgerDetail=JSON.stringify({reviewed_by:req.user.id,reviewed_at:now,decision,reason:note||null});await tx.run('INSERT INTO incentive_reward_grants (id,participation_id,reward_kind,grant_id,status,detail_json) VALUES (?,?,?,?,?,?) ON CONFLICT(participation_id,reward_kind) DO NOTHING',[crypto.randomUUID(),id,row.reward_type,null,ledgerStatus,ledgerDetail]);await tx.run('UPDATE incentive_reward_grants SET status=?,detail_json=?,updated_at=CURRENT_TIMESTAMP WHERE participation_id=? AND reward_kind=?',[ledgerStatus,ledgerDetail,id,row.reward_type]);
  const notificationEventId=await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:decision==='approved'?'review_approved':decision==='rejected'?'review_rejected':'information_requested',fromStatus:'pending_review',toStatus:next,note,metadata:{issuance_mode:row.issuance_mode}});
  const userTitle=decision==='approved'?'درخواست پاداش تأیید شد':decision==='rejected'?'درخواست پاداش رد شد':'اطلاعات بیشتری لازم است';
  const userBody=decision==='approved'?'برای دریافت نهایی پاداش وارد حساب کاربری شوید.':note;
  await queueNotification(tx,{userId:row.user_id,type:'incentive',title:userTitle,body:userBody,eventKey:`incentive:event:${notificationEventId}:user`});
  return {row,status:next,reward_status:decision==='approved'?'approved':'not_issued'};
 });}catch(error){console.error('Incentive reward review failed:',error);if(error?.code==='ER_DUP_ENTRY'||/unique constraint|duplicate entry/i.test(String(error?.message||'')))return send(res,409,'INCENTIVE_REWARD_ALREADY_PROCESSED');return send(res,500,'INCENTIVE_REVIEW_FAILED')}
 if(result.rewardLimitReached)return send(res,409,'INCENTIVE_REWARD_LIMIT_REACHED');if(result.conflict)return send(res,409,'REQUEST_ALREADY_REVIEWED');if(result.inactive)return send(res,409,'INCENTIVE_NOT_ACTIVE');if(result.ineligible)return send(res,409,'INCENTIVE_CRITERIA_NOT_MET');if(result.configurationError){await db.transaction(tx=>queueIncentiveGrantConfigFailure(tx,{participationId:id,actorId:req.user.id,source:'review'}));return send(res,409,'INCENTIVE_REWARD_CONFIGURATION_INVALID')}
 await audit(req.user.id,'REVIEW_INCENTIVE_REWARD_REQUEST','incentive_participation',id,{decision,reason:note||null,status:result.status});res.json({ok:true,id,status:result.status,reward_status:result.reward_status});
});
app.get('/api/admin/access/incentive-participations',requireAdmin,async(req,res)=>{
 const rows=await db.all('SELECT p.*,i.title,u.username,u.email FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 300');
 const ids=rows.map(row=>row.id),placeholders=ids.map(()=>'?').join(',');
 const events=ids.length?await db.all('SELECT e.*,u.username actor_username FROM incentive_reward_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.participation_id IN ('+placeholders+') ORDER BY e.created_at ASC',ids):[];
 const grants=ids.length?await db.all('SELECT * FROM incentive_reward_grants WHERE participation_id IN ('+placeholders+') ORDER BY created_at ASC',ids):[];
 const eventMap=new Map(),grantMap=new Map();
 for(const event of events){if(!eventMap.has(event.participation_id))eventMap.set(event.participation_id,[]);let metadata={};try{metadata=JSON.parse(event.metadata_json||'{}')}catch{}eventMap.get(event.participation_id).push({...event,metadata});}
 for(const grant of grants){if(!grantMap.has(grant.participation_id))grantMap.set(grant.participation_id,[]);let detail={};try{detail=JSON.parse(grant.detail_json||'{}')}catch{}grantMap.get(grant.participation_id).push({...grant,detail});}
 res.json(await decorateBlueBadgeFlags(rows.map(row=>({...row,event_history:eventMap.get(row.id)||[],reward_grants:grantMap.get(row.id)||[]}))));
});
app.patch('/api/admin/access/incentive-participations/:id',requireOwner,async(req,res)=>{
 const id=clean(req.params.id,191),status=['approved','rejected','delivered'].includes(req.body?.status)?req.body.status:null;
 if(!status)return send(res,422,'INVALID_REVIEW_STATUS');
 if(status==='delivered'){
  let row;
  try{row=await db.transaction(async tx=>{
   const current=await tx.get("SELECT p.id,p.user_id,p.plan_id,i.title,i.reward_description FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.id=? AND p.status='completed' AND p.reward_status='pending_delivery'",[id]);if(!current)return null;
   const updated=await tx.run("UPDATE incentive_participations SET reward_status='issued',reward_issued_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND reward_status='pending_delivery'",[new Date().toISOString(),id]);if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))return null;
   await tx.run("INSERT INTO incentive_reward_grants (id,participation_id,reward_kind,grant_id,status,detail_json) VALUES (?,?,?,NULL,'issued',?) ON CONFLICT(participation_id,reward_kind) DO NOTHING",[crypto.randomUUID(),id,'custom',JSON.stringify({delivered_by:req.user.id,delivered_at:new Date().toISOString()})]);
   await tx.run("UPDATE incentive_reward_grants SET status='issued',detail_json=?,updated_at=CURRENT_TIMESTAMP WHERE participation_id=? AND reward_kind='custom' AND status IN ('pending','issued')",[JSON.stringify({delivered_by:req.user.id,delivered_at:new Date().toISOString()}),id]);
   await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'custom_reward_delivered',fromStatus:'completed',toStatus:'completed',metadata:{reward_kind:'custom'}});
   await queueNotification(tx,{userId:current.user_id,type:'incentive',title:'پاداش طرح تشویقی تحویل شد',body:'پاداش طرح «'+current.title+'» تحویل‌شده ثبت شد: '+(current.reward_description||'پاداش طرح'),eventKey:`incentive:custom-delivered:${id}`});return current;
  })}catch(error){console.error('Incentive reward delivery transaction failed:',error);return send(res,500,'REWARD_DELIVERY_FAILED')}
  if(!row)return send(res,409,'REWARD_NOT_PENDING_DELIVERY');await audit(req.user.id,'MARK_INCENTIVE_REWARD_DELIVERED','incentive_participation',id,{});return res.json({ok:true,id,status:'completed',reward_status:'issued'});
 }
 let outcome;
 try{outcome=await db.transaction(async tx=>{
  const row=await tx.get("SELECT p.*,i.title,i.reward_description,i.issuance_mode FROM incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id WHERE p.id=? AND p.status='pending_review'",[id]);if(!row)return {conflict:true};
  const now=new Date().toISOString(),note=clean(req.body?.note,1500).trim();
  if(status==='rejected'){
   const changed=await tx.run("UPDATE incentive_participations SET status='rejected',reward_status='not_issued',reviewed_by=?,reviewed_at=?,review_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending_review'",[req.user.id,now,note||null,id]);if(!Number(changed?.affectedRows??changed?.changes??changed?.rowCount??0))return {conflict:true};
   const ledgerDetail=JSON.stringify({reviewed_by:req.user.id,reviewed_at:now,decision:'rejected',reason:note||null});await tx.run('INSERT INTO incentive_reward_grants (id,participation_id,reward_kind,grant_id,status,detail_json) VALUES (?,?,?,?,?,?) ON CONFLICT(participation_id,reward_kind) DO NOTHING',[crypto.randomUUID(),id,row.reward_type,null,'rejected',ledgerDetail]);await tx.run("UPDATE incentive_reward_grants SET status='rejected',detail_json=?,updated_at=CURRENT_TIMESTAMP WHERE participation_id=? AND reward_kind=?",[ledgerDetail,id,row.reward_type]);const eventId=await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'review_rejected',fromStatus:'pending_review',toStatus:'rejected',note});await queueNotification(tx,{userId:row.user_id,type:'incentive',title:'درخواست پاداش رد شد',body:note||'درخواست پاداش شما تأیید نشد.',eventKey:`incentive:legacy-rejected:${eventId}`});return {status:'rejected',reward_status:'not_issued'};
  }
  if(row.issuance_mode==='manual'){
   const reserveSlot=!row.reward_slot_reserved_at;if(reserveSlot&&!(await reserveIncentiveRewardSlotTx(tx,row.plan_id)))return {rewardLimitReached:true};
   const changed=await tx.run("UPDATE incentive_participations SET status='approved_ready_to_claim',reward_status='approved',reward_slot_reserved_at=COALESCE(reward_slot_reserved_at,?),reviewed_by=?,reviewed_at=?,review_note=NULL,completed_at=?,progress_current=progress_target,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending_review'",[now,req.user.id,now,now,id]);if(!Number(changed?.affectedRows??changed?.changes??changed?.rowCount??0)){if(reserveSlot)await releaseIncentiveRewardSlotTx(tx,row.plan_id);return {conflict:true};}
   const ledgerKind=['custom','vip','blue_badge','xp_coins'].includes(row.reward_type)?row.reward_type:'custom',ledgerDetail=JSON.stringify({approved_by:req.user.id,approved_at:now,issuance_mode:'manual'});await tx.run("INSERT INTO incentive_reward_grants (id,participation_id,reward_kind,grant_id,status,detail_json) VALUES (?,?,?,?,?,?) ON CONFLICT(participation_id,reward_kind) DO NOTHING",[crypto.randomUUID(),id,ledgerKind,null,'approved',ledgerDetail]);await tx.run("UPDATE incentive_reward_grants SET status='approved',detail_json=?,updated_at=CURRENT_TIMESTAMP WHERE participation_id=? AND reward_kind=?",[ledgerDetail,id,ledgerKind]);
   const eventId=await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'review_approved',fromStatus:'pending_review',toStatus:'approved_ready_to_claim',metadata:{issuance_mode:'manual'}});await queueNotification(tx,{userId:row.user_id,type:'incentive',title:'درخواست پاداش تأیید شد',body:'برای دریافت نهایی پاداش وارد حساب کاربری شوید.',eventKey:`incentive:legacy-approved:${eventId}`});return {status:'approved_ready_to_claim',reward_status:'approved'};
  }
  const finalized=await finalizeIncentiveRewardTx(tx,id,req.user.id,'pending_review');if(finalized.rewardLimitReached||finalized.conflict||finalized.inactive||finalized.ineligible||finalized.configurationError)return finalized;
  await tx.run('UPDATE incentive_participations SET reviewed_by=?,reviewed_at=?,review_note=? WHERE id=?',[req.user.id,now,note||null,id]);
  await recordIncentiveRewardEvent(tx,{participationId:id,actorId:req.user.id,eventType:'legacy_review_approved',fromStatus:'pending_review',toStatus:'completed',note,metadata:{issuance_mode:'automatic'}});
  return {status:'completed',reward_status:finalized.rewardStatus};
 });}catch(error){console.error('Incentive participation review transaction failed:',error);return send(res,500,'INCENTIVE_REVIEW_FAILED')}
 if(outcome.rewardLimitReached)return send(res,409,'INCENTIVE_REWARD_LIMIT_REACHED');if(outcome.conflict)return send(res,409,'PARTICIPATION_ALREADY_REVIEWED');if(outcome.inactive)return send(res,409,'INCENTIVE_NOT_ACTIVE');if(outcome.ineligible)return send(res,409,'INCENTIVE_CRITERIA_NOT_MET');if(outcome.configurationError)return send(res,409,'INCENTIVE_REWARD_CONFIGURATION_INVALID');
 await audit(req.user.id,'REVIEW_INCENTIVE_PARTICIPATION','incentive_participation',id,{status,reward_status:outcome.reward_status});res.json({ok:true,id,status:outcome.status,reward_status:outcome.reward_status});
});
app.get('/api/blue-badge/plans',async(_req,res)=>{const rows=await db.all("SELECT id,name,description,issuance_method,renewal_policy,loss_behavior,criteria_json FROM blue_badge_plans WHERE status='active' AND issuance_method IN ('request_review','hybrid') ORDER BY created_at DESC");for(const row of rows){row.criteria=parseJsonObject(row.criteria_json,{});delete row.criteria_json;}res.json(rows)});
app.get('/api/profile/blue-badge/requests',requireAuth,async(req,res)=>{
 await expireAccessGrantsOnce();const rows=await db.all('SELECT r.id,r.plan_id,r.grant_id,r.status,r.request_note,r.review_note,r.plan_snapshot_json,r.created_at,r.reviewed_at,r.reviewed_by,reviewer.username reviewed_by_username,p.name plan_name FROM blue_badge_requests r JOIN blue_badge_plans p ON p.id=r.plan_id LEFT JOIN users reviewer ON reviewer.id=r.reviewed_by WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 100',[req.user.id]);for(const row of rows){row.plan_snapshot=parseJsonObject(row.plan_snapshot_json,{});delete row.plan_snapshot_json;row.plan_name=row.plan_snapshot.name||row.plan_name;}res.json(rows);
});
app.get('/api/profile/blue-badge/grants',requireAuth,async(req,res)=>{
 await expireAccessGrantsOnce();const rows=await db.all('SELECT g.id,g.plan_id,g.request_id,g.incentive_participation_id,g.source,g.status,g.starts_at,g.expires_at,g.eligibility_lost_at,g.plan_snapshot_json,g.created_at,g.revoked_at,p.name plan_name,u.username issued_by_username FROM blue_badge_grants g LEFT JOIN blue_badge_plans p ON p.id=g.plan_id LEFT JOIN users u ON u.id=g.issued_by WHERE g.user_id=? ORDER BY g.created_at DESC LIMIT 200',[req.user.id]);for(const row of rows){row.plan_snapshot=parseJsonObject(row.plan_snapshot_json,{});delete row.plan_snapshot_json;row.plan_name=row.plan_snapshot.name||row.plan_name;}res.json(rows);
});
app.get('/api/profile/blue-badge/events',requireAuth,async(req,res)=>{
 await expireAccessGrantsOnce();const rows=await db.all('SELECT e.id,e.grant_id,e.request_id,e.plan_id,e.event_type,e.from_status,e.to_status,e.note,e.metadata_json,e.created_at,u.username actor_username,p.name plan_name FROM blue_badge_events e LEFT JOIN users u ON u.id=e.actor_id LEFT JOIN blue_badge_plans p ON p.id=e.plan_id WHERE e.user_id=? ORDER BY e.created_at DESC LIMIT 300',[req.user.id]);for(const row of rows){try{row.metadata=JSON.parse(row.metadata_json||'{}')}catch{row.metadata={}}delete row.metadata_json;}res.json(rows);
});
app.post('/api/blue-badge/requests',requireAuth,async(req,res)=>{
 const planId=clean(req.body?.plan_id,191).trim(),note=clean(req.body?.note,2000).trim(),plan=await db.get("SELECT id,name,description,issuance_method,renewal_policy,loss_behavior,criteria_json,version FROM blue_badge_plans WHERE id=? AND status='active'",[planId]);if(!plan)return send(res,404,'BADGE_PLAN_NOT_FOUND');if(!['request_review','hybrid'].includes(plan.issuance_method))return send(res,409,'REQUESTS_NOT_ENABLED');if(await db.get("SELECT id FROM blue_badge_grants WHERE user_id=? AND plan_id=? AND status='active' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) LIMIT 1",[req.user.id,planId]))return send(res,409,'BADGE_ALREADY_ACTIVE');
 const id=crypto.randomUUID(),pendingKey=crypto.createHash('sha256').update(`${req.user.id}:${planId}`).digest('hex');let inserted;
 try{inserted=await db.transaction(async tx=>{const active=await tx.get("SELECT id FROM blue_badge_grants WHERE user_id=? AND plan_id=? AND status='active' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) LIMIT 1",[req.user.id,planId]);if(active)return {active:true};const planSnapshot=JSON.stringify({snapshot_version:1,plan_version:Number(plan.version||1),name:plan.name,description:plan.description,issuance_method:plan.issuance_method,renewal_policy:plan.renewal_policy,loss_behavior:plan.loss_behavior,criteria:parseJsonObject(plan.criteria_json,{}),captured_at:new Date().toISOString()});const result=await tx.run("INSERT INTO blue_badge_requests (id,user_id,plan_id,pending_key,status,request_note,plan_snapshot_json) VALUES (?,?,?,?,'pending',?,?) ON CONFLICT(pending_key) DO NOTHING",[id,req.user.id,planId,pendingKey,note||null,planSnapshot]);if(!Number(result?.affectedRows??result?.changes??result?.rowCount??0))return {pending:true};await recordBlueBadgeEvent(tx,{requestId:id,userId:req.user.id,planId,actorId:req.user.id,eventType:'request_submitted',fromStatus:null,toStatus:'pending',note,metadata:{issuance_method:plan.issuance_method}});await queueNotification(tx,{userId:req.user.id,type:'content',title:'درخواست نشان آبی ثبت شد',body:'درخواست شما برای بررسی مالک ارسال شد.',eventKey:`badge:request:${id}:user`});await queueBadgeOwnerNotifications(tx,'درخواست جدید نشان آبی',`کاربر ${req.user.username||req.user.email} برای طرح «${plan.name}» درخواست نشان آبی ارسال کرده است.`,`badge:request:${id}`);return {ok:true}})}catch(error){console.error('Blue badge request transaction failed:',error);return send(res,500,'BADGE_REQUEST_FAILED')}
 if(inserted?.active)return send(res,409,'BADGE_ALREADY_ACTIVE');if(!inserted?.ok)return send(res,409,'REQUEST_ALREADY_PENDING');res.status(201).json({ok:true,id,status:'pending'});
});
app.get('/api/admin/access/admins',requireOwner,async(req,res)=>{const rows=await db.all("SELECT id,username,email,status FROM users WHERE role='admin' ORDER BY username");for(const row of rows){const profile=await db.get('SELECT 1 configured FROM admin_permission_profiles WHERE admin_user_id=?',[row.id]);row.permissionsConfigured=Boolean(profile);row.permissions=profile?(await db.all('SELECT permission_key FROM admin_permissions WHERE admin_user_id=? ORDER BY permission_key',[row.id])).map(x=>x.permission_key):[...DEFAULT_ADMIN_PERMISSIONS]}res.json(await decorateBlueBadgeFlags(rows.map(r=>({...r,user_id:r.id}))))});
app.put('/api/admin/access/admins/:id/permissions',requireOwner,async(req,res)=>{const id=clean(req.params.id,191).trim();const target=await db.get("SELECT id,role FROM users WHERE id=?",[id]);if(!target||target.role!=='admin')return send(res,404,'ADMIN_NOT_FOUND');const allowed=new Set(['content:create','content:read','content:edit','content:delete','images:read','images:upload','tickets:read','tickets:reply','tickets:manage','incentive:submit','incentive:requests:review','incentive:manage','vip:manage','vip:grant','club:orders:read','club:orders:review','club:orders:deliver']);const incoming=Array.isArray(req.body?.permissions)?[...new Set(req.body.permissions.filter(x=>allowed.has(x)))]:null;if(!incoming||incoming.length!==(req.body.permissions.filter(x=>allowed.has(x)).length))return send(res,422,'INVALID_PERMISSIONS');await db.transaction(async tx=>{await tx.run('INSERT INTO admin_permission_profiles (admin_user_id,configured_by,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(admin_user_id) DO UPDATE SET configured_by=EXCLUDED.configured_by,updated_at=CURRENT_TIMESTAMP',[id,req.user.id]);await tx.run('DELETE FROM admin_permissions WHERE admin_user_id=?',[id]);for(const permission of incoming)await tx.run('INSERT INTO admin_permissions (admin_user_id,permission_key,granted_by) VALUES (?,?,?)',[id,permission,req.user.id])});await audit(req.user.id,'SET_ADMIN_PERMISSIONS','user',id,{permissions:incoming});res.json({ok:true,id,permissions:incoming})});
app.get('/api/admin/access/vip-plans',requireAdmin,async(_req,res)=>res.json(await db.all('SELECT * FROM vip_plans ORDER BY created_at DESC')));
app.get('/api/admin/access/vip-grants',requireAdmin,async(req,res)=>{await expireAccessGrantsOnce();const status=['active','expired','revoked','all'].includes(req.query.status)?req.query.status:'active';const rows=await db.all(`SELECT g.*,u.username,u.email,p.name plan_name FROM vip_grants g JOIN users u ON u.id=g.user_id LEFT JOIN vip_plans p ON p.id=g.plan_id ${status==='all'?'': 'WHERE g.status=?'} ORDER BY g.created_at DESC LIMIT 300`,status==='all'?[]:[status]);for(const row of rows){row.plan_snapshot=parseJsonObject(row.plan_snapshot_json,{});delete row.plan_snapshot_json;row.plan_name=row.plan_snapshot.plan_name||row.plan_name;}res.json(await decorateBlueBadgeFlags(rows))});

app.post('/api/admin/access/vip-plans',requireAdmin,async(req,res)=>{const name=clean(req.body?.name,200).trim(),description=clean(req.body?.description,3000),days=req.body?.default_duration_days==null?null:Number(req.body.default_duration_days),price=req.body?.price_amount==null||req.body?.price_amount===''?0:Number(req.body.price_amount);if(!name||(days!==null&&(!Number.isInteger(days)||days<1||days>3650))||!Number.isSafeInteger(price)||price<0||price>1000000000000)return send(res,422,'INVALID_VIP_PLAN');const checked=await validateVipPermissions(req.body?.permissions);if(checked.error)return send(res,422,checked.error);const permissions=checked.permissions;const requestMode=['automatic','manual'].includes(req.body?.reward_request_mode)?req.body.reward_request_mode:'automatic',issuanceMode=['automatic','manual'].includes(req.body?.reward_issuance_mode)?req.body.reward_issuance_mode:'automatic';const id=crypto.randomUUID();await db.run('INSERT INTO vip_plans (id,name,description,default_duration_days,price_amount,reward_request_mode,reward_issuance_mode,permissions_json,created_by,version) VALUES (?,?,?,?,?,?,?,?,?,1)',[id,name,description||null,days,price,requestMode,issuanceMode,JSON.stringify(permissions),req.user.id]);await audit(req.user.id,'CREATE_VIP_PLAN','vip_plan',id,{name,price_amount:price,reward_request_mode:requestMode,reward_issuance_mode:issuanceMode});res.status(201).json({ok:true,id,name,permissions,default_duration_days:days,price_amount:price,reward_request_mode:requestMode,reward_issuance_mode:issuanceMode})});
app.patch('/api/admin/access/vip-plans/:id',requireAdmin,async(req,res)=>{const id=clean(req.params.id,191).trim(),updates=[],values=[],meta={};let configurationChanged=false;if(req.body?.status!==undefined){const status=['active','paused','archived'].includes(req.body.status)?req.body.status:null;if(!status)return send(res,422,'INVALID_PLAN_STATUS');updates.push('status=?');values.push(status);meta.status=status;}if(req.body?.name!==undefined){const name=clean(req.body.name,200).trim();if(!name)return send(res,422,'INVALID_VIP_PLAN_NAME');configurationChanged=true;updates.push('name=?');values.push(name);meta.name=name;}if(req.body?.description!==undefined){configurationChanged=true;updates.push('description=?');values.push(clean(req.body.description,3000).trim()||null);}if(req.body?.default_duration_days!==undefined){const raw=req.body.default_duration_days,days=raw===null||raw===''?null:Number(raw);if(days!==null&&(!Number.isInteger(days)||days<1||days>3650))return send(res,422,'INVALID_DURATION');configurationChanged=true;updates.push('default_duration_days=?');values.push(days);meta.default_duration_days=days;}if(req.body?.price_amount!==undefined){const price=Number(req.body.price_amount);if(!Number.isSafeInteger(price)||price<0||price>1000000000000)return send(res,422,'INVALID_VIP_PRICE');configurationChanged=true;updates.push('price_amount=?');values.push(price);meta.price_amount=price;}for(const [field,key] of [['reward_request_mode','reward_request_mode'],['reward_issuance_mode','reward_issuance_mode']])if(req.body?.[field]!==undefined){if(!['automatic','manual'].includes(req.body[field]))return send(res,422,'INVALID_REWARD_WORKFLOW_MODE');configurationChanged=true;updates.push(field+'=?');values.push(req.body[field]);meta[key]=req.body[field];}if(req.body?.permissions!==undefined){const checked=await validateVipPermissions(req.body.permissions);if(!checked||checked.error)return send(res,422,checked?.error||'INVALID_VIP_PERMISSIONS');configurationChanged=true;updates.push('permissions_json=?');values.push(JSON.stringify(checked.permissions));meta.permissions_updated=true;}if(!updates.length)return send(res,422,'NO_VIP_PLAN_CHANGES');if(configurationChanged){updates.push('version=version+1');meta.version_incremented=true;}updates.push('updated_at=CURRENT_TIMESTAMP');values.push(id);const r=await db.run('UPDATE vip_plans SET '+updates.join(',')+' WHERE id=?',values);if(!Number(r?.affectedRows??r?.changes??r?.rowCount??0))return send(res,404,'VIP_PLAN_NOT_FOUND');await audit(req.user.id,'UPDATE_VIP_PLAN','vip_plan',id,meta);res.json({ok:true,id,...meta})});
app.post('/api/admin/access/vip-grants',requireAdmin,async(req,res)=>{const userId=clean(req.body?.user_id,191).trim(),planId=req.body?.plan_id?clean(req.body.plan_id,191).trim():null;const user=await db.get('SELECT id,role,status FROM users WHERE id=?',[userId]);if(!user||user.role==='owner')return send(res,404,'USER_NOT_FOUND');if(user.status!=='active')return send(res,409,'USER_NOT_ACTIVE');let rawPermissions,duration,plan=null;if(planId){plan=await db.get("SELECT * FROM vip_plans WHERE id=? AND status='active'",[planId]);if(!plan)return send(res,404,'VIP_PLAN_NOT_FOUND');rawPermissions=plan.permissions_json;duration=plan.default_duration_days}else{rawPermissions=req.body?.permissions;duration=null}const checked=await validateVipPermissions(rawPermissions);if(checked.error)return send(res,422,checked.error);const permissions=checked.permissions;if(req.body?.duration_days!==undefined){duration=Number(req.body.duration_days);if(!Number.isInteger(duration)||duration<1||duration>3650)return send(res,422,'INVALID_DURATION')}const startsAt=new Date().toISOString(),expires=duration?new Date(Date.parse(startsAt)+duration*86400000).toISOString():null;const id=crypto.randomUUID(),planSnapshot=planId?JSON.stringify({snapshot_version:1,plan_version:Number(plan.version||1),plan_id:plan.id,plan_name:plan.name,description:plan.description,default_duration_days:plan.default_duration_days,price_amount:plan.price_amount,reward_request_mode:plan.reward_request_mode,reward_issuance_mode:plan.reward_issuance_mode,permissions,starts_at:startsAt,expires_at:expires,source:'owner',captured_at:startsAt}):JSON.stringify({snapshot_version:1,plan_id:null,plan_name:'Special VIP',permissions,starts_at:startsAt,expires_at:expires,source:'owner',captured_at:startsAt});await db.transaction(async tx=>{await tx.run('INSERT INTO vip_grants (id,user_id,plan_id,source,starts_at,expires_at,permissions_json,issued_by,plan_snapshot_json) VALUES (?,?,? ,?,?,?,?,?,?)',[id,userId,planId,'owner',startsAt,expires,JSON.stringify(permissions),req.user.id,planSnapshot]);await queueNotification(tx,{userId,type:'order',title:'دسترسی VIP فعال شد',body:`دسترسی VIP شما توسط مدیریت فعال شد${expires?' و تا '+expires+' معتبر است.':' و دائمی است.'}`,eventKey:`vip:owner-grant:${id}`})});await audit(req.user.id,'GRANT_VIP','vip_grant',id,{user_id:userId,plan_id:planId,expires_at:expires});res.status(201).json({ok:true,id,user_id:userId,expires_at:expires,permissions})});
app.post('/api/admin/access/vip-grants/:id/revoke',requireAdmin,async(req,res)=>{const id=clean(req.params.id,191).trim(),grant=await db.get('SELECT * FROM vip_grants WHERE id=?',[id]),plan=grant?.plan_id?await db.get('SELECT name FROM vip_plans WHERE id=?',[grant.plan_id]):null,planName=parseJsonObject(grant?.plan_snapshot_json,{}).plan_name||plan?.name;let changed;try{changed=await db.transaction(async tx=>{const r=await tx.run("UPDATE vip_grants SET status='revoked',revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND revoked_at IS NULL",[id]);if(!Number(r?.affectedRows??r?.changes??r?.rowCount??0))return false;await syncIncentiveLedgerGrantStatus(tx,'vip',id,'revoked',req.user.id);if(grant?.purchase_order_id)await tx.run("UPDATE orders SET vip_checkout_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND gateway='free'",[grant.purchase_order_id]);if(grant?.user_id)await queueNotification(tx,{userId:grant.user_id,type:'order',title:'دسترسی VIP لغو شد',body:`دسترسی VIP طرح «${planName||'VIP'}» توسط مدیریت لغو شد.`,eventKey:`vip:revoke:${id}`});return true})}catch(error){console.error('VIP grant revoke transaction failed:',error);return send(res,500,'VIP_GRANT_REVOKE_FAILED')}if(!changed)return send(res,404,'ACTIVE_VIP_GRANT_NOT_FOUND');if(grant?.user_id)await notifyRubikaUser(grant.user_id,`دسترسی VIP طرح «${planName||'VIP'}» توسط مدیریت لغو شد.`).catch(()=>{});await audit(req.user.id,'REVOKE_VIP','vip_grant',id,{});res.json({ok:true,id,status:'revoked'})});
app.get('/api/admin/access/blue-badge-plans',requireOwner,async(_req,res)=>{const rows=await db.all('SELECT * FROM blue_badge_plans ORDER BY created_at DESC');for(const row of rows)row.criteria=parseJsonObject(row.criteria_json,{});res.json(rows)});
app.patch('/api/admin/access/blue-badge-plans/:id',requireOwner,async(req,res)=>{
 const id=clean(req.params.id,191).trim(),current=await db.get('SELECT * FROM blue_badge_plans WHERE id=?',[id]);if(!current)return send(res,404,'BADGE_PLAN_NOT_FOUND');
 const allowed=['name','description','issuance_method','renewal_policy','loss_behavior','criteria','status'];if(!allowed.some(k=>Object.prototype.hasOwnProperty.call(req.body||{},k)))return send(res,422,'NO_BADGE_PLAN_CHANGES');
 const name=req.body?.name===undefined?current.name:clean(req.body.name,200).trim(),description=req.body?.description===undefined?current.description:clean(req.body.description,3000).trim()||null;
 const issuance=req.body?.issuance_method===undefined?current.issuance_method:clean(req.body.issuance_method,40).trim(),renewal=req.body?.renewal_policy===undefined?current.renewal_policy:clean(req.body.renewal_policy,40).trim(),loss=req.body?.loss_behavior===undefined?current.loss_behavior:clean(req.body.loss_behavior,40).trim(),status=req.body?.status===undefined?current.status:req.body.status;
 if(!name||!['automatic','request_review','hybrid','owner_only'].includes(issuance)||!['auto_renew','reearn','owner_only'].includes(renewal)||!['keep_until_expiry','revoke_immediately','owner_review'].includes(loss)||!['active','paused','archived'].includes(status))return send(res,422,'INVALID_BADGE_PLAN');
 let criteria=parseJsonObject(current.criteria_json,{});if(req.body?.criteria!==undefined){let raw=req.body.criteria;if(typeof raw==='string'){try{raw=JSON.parse(raw||'{}')}catch{return send(res,422,'INVALID_BADGE_CRITERIA_JSON')}}const normalized=normalizeBadgeCriteria(raw);if(!normalized.ok)return send(res,422,normalized.error);criteria=normalized.value;}
 const timed=Number.isInteger(criteria.durationDays);if((renewal==='auto_renew'||renewal==='reearn')&&!timed)return send(res,422,'BADGE_RENEWAL_REQUIRES_DURATION');if(loss==='keep_until_expiry'&&!timed)return send(res,422,'KEEP_UNTIL_EXPIRY_REQUIRES_DURATION');
 const snapshotChanged=['name','description','issuance_method','renewal_policy','loss_behavior','criteria'].some(k=>Object.prototype.hasOwnProperty.call(req.body||{},k));
 const result=await db.run('UPDATE blue_badge_plans SET name=?,description=?,issuance_method=?,renewal_policy=?,loss_behavior=?,criteria_json=?,status=?,version=version+?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[name,description,issuance,renewal,loss,JSON.stringify(criteria),status,snapshotChanged?1:0,id]);
 await audit(req.user.id,'UPDATE_BLUE_BADGE_PLAN','blue_badge_plan',id,{name,issuance_method:issuance,renewal_policy:renewal,loss_behavior:loss,status,version_incremented:snapshotChanged,criteria});res.json({ok:true,id,status,version:Number(current.version||1)+(snapshotChanged?1:0),snapshot_preserved:true});
});
app.post('/api/admin/access/blue-badge-plans',requireOwner,async(req,res)=>{
 const name=clean(req.body?.name,200).trim(),description=clean(req.body?.description,3000).trim(),issuance=clean(req.body?.issuance_method,40).trim(),renewal=clean(req.body?.renewal_policy,40).trim(),loss=clean(req.body?.loss_behavior,40).trim();if(!name||!['automatic','request_review','hybrid','owner_only'].includes(issuance)||!['auto_renew','reearn','owner_only'].includes(renewal)||!['keep_until_expiry','revoke_immediately','owner_review'].includes(loss))return send(res,422,'INVALID_BADGE_PLAN');
 let rawCriteria=req.body?.criteria;if(typeof rawCriteria==='string'){try{rawCriteria=JSON.parse(rawCriteria||'{}')}catch{return send(res,422,'INVALID_BADGE_CRITERIA_JSON')}}const normalized=normalizeBadgeCriteria(rawCriteria);if(!normalized.ok)return send(res,422,normalized.error);const timed=Number.isInteger(normalized.value.durationDays);if((renewal==='auto_renew'||renewal==='reearn')&&!timed)return send(res,422,'BADGE_RENEWAL_REQUIRES_DURATION');if(loss==='keep_until_expiry'&&!timed)return send(res,422,'KEEP_UNTIL_EXPIRY_REQUIRES_DURATION');
 const id=crypto.randomUUID();await db.run('INSERT INTO blue_badge_plans (id,name,description,status,issuance_method,renewal_policy,criteria_json,loss_behavior,created_by,version) VALUES (?,?,?,\'active\',?,?,?,?,?,1)',[id,name,description||null,issuance,renewal,JSON.stringify(normalized.value),loss,req.user.id]);await audit(req.user.id,'CREATE_BLUE_BADGE_PLAN','blue_badge_plan',id,{name,issuance_method:issuance,renewal_policy:renewal,loss_behavior:loss,criteria:normalized.value});res.status(201).json({ok:true,id,name,issuance_method:issuance,renewal_policy:renewal,loss_behavior:loss,criteria:normalized.value});
});
app.post('/api/admin/access/blue-badge-automation/run',requireOwner,async(req,res)=>{try{const result=await runBlueBadgeAutomationOnce();await audit(req.user.id,'RUN_BLUE_BADGE_AUTOMATION','blue_badge_plan','all',result);res.json({ok:true,...result})}catch(error){console.error('Manual blue-badge automation failed:',error);send(res,500,'BLUE_BADGE_AUTOMATION_FAILED')}});
app.get('/api/admin/access/blue-badge-grants',requireOwner,async(req,res)=>{
 await expireAccessGrantsOnce();const status=['active','expired','revoked','all'].includes(req.query.status)?req.query.status:'active';const rows=await db.all(`SELECT g.*,u.username,u.email,p.name plan_name,issuer.username issued_by_username FROM blue_badge_grants g JOIN users u ON u.id=g.user_id LEFT JOIN blue_badge_plans p ON p.id=g.plan_id LEFT JOIN users issuer ON issuer.id=g.issued_by ${status==='all'?'':'WHERE g.status=?'} ORDER BY g.created_at DESC LIMIT 300`,status==='all'?[]:[status]);
 const ids=rows.map(g=>g.id),events=ids.length?await db.all('SELECT e.*,actor.username actor_username FROM blue_badge_events e LEFT JOIN users actor ON actor.id=e.actor_id WHERE e.grant_id IN ('+ids.map(()=>'?').join(',')+') ORDER BY e.created_at ASC',ids):[];const byGrant=new Map();for(const event of events){if(!byGrant.has(event.grant_id))byGrant.set(event.grant_id,[]);try{event.metadata=JSON.parse(event.metadata_json||'{}')}catch{event.metadata={}}delete event.metadata_json;byGrant.get(event.grant_id).push(event)}for(const grant of rows){grant.plan_snapshot=parseJsonObject(grant.plan_snapshot_json,{});delete grant.plan_snapshot_json;grant.plan_name=grant.plan_snapshot.name||grant.plan_name;grant.event_history=byGrant.get(grant.id)||[];}res.json(await decorateBlueBadgeFlags(rows));
});
app.post('/api/admin/access/blue-badge-grants',requireOwner,async(req,res)=>{
 const userId=clean(req.body?.user_id,191).trim(),planId=req.body?.plan_id?clean(req.body.plan_id,191).trim():null,user=await db.get('SELECT id,role,status FROM users WHERE id=?',[userId]);
 if(!user||user.role==='owner')return send(res,404,'USER_NOT_FOUND');if(user.status!=='active')return send(res,409,'USER_NOT_ACTIVE');
 const plan=planId?await db.get("SELECT id,name,status,description,issuance_method,renewal_policy,loss_behavior,criteria_json,version FROM blue_badge_plans WHERE id=?",[planId]):null;if(planId&&(!plan||plan.status!=='active'))return send(res,409,'BADGE_PLAN_NOT_ACTIVE');if(planId&&await db.get("SELECT id FROM blue_badge_grants WHERE user_id=? AND plan_id=? AND status='active' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) LIMIT 1",[userId,planId]))return send(res,409,'BADGE_ALREADY_ACTIVE');
 let duration=null;const durationMode=clean(req.body?.duration_mode,30).trim();if(durationMode&&!['permanent','time_limited','plan_default'].includes(durationMode))return send(res,422,'INVALID_DURATION_MODE');if(durationMode==='permanent')duration=null;else if(durationMode==='time_limited'){duration=Number(req.body?.duration_days);if(!Number.isInteger(duration)||duration<1||duration>3650)return send(res,422,'INVALID_DURATION')}else{if(plan){const criteria=parseJsonObject(plan.criteria_json,{});if(criteria.durationDays!==undefined&&criteria.durationDays!==null){duration=Number(criteria.durationDays);if(!Number.isInteger(duration)||duration<1||duration>3650)return send(res,422,'INVALID_PLAN_DURATION')}}if(!durationMode&&req.body?.duration_days!==undefined&&req.body.duration_days!==null&&req.body.duration_days!==''){duration=Number(req.body.duration_days);if(!Number.isInteger(duration)||duration<1||duration>3650)return send(res,422,'INVALID_DURATION')}}
 const expires=duration?new Date(Date.now()+duration*86400000).toISOString():null,id=crypto.randomUUID();
 try{await db.transaction(async tx=>{if(planId){const active=await tx.get("SELECT id FROM blue_badge_grants WHERE user_id=? AND plan_id=? AND status='active' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) LIMIT 1",[userId,planId]);if(active)throw new Error('BADGE_ALREADY_ACTIVE')}const planSnapshot=planId?JSON.stringify({snapshot_version:1,plan_version:Number(plan.version||1),name:plan.name,description:plan.description,issuance_method:plan.issuance_method,renewal_policy:plan.renewal_policy,loss_behavior:plan.loss_behavior,criteria:parseJsonObject(plan.criteria_json,{}),captured_at:new Date().toISOString()}):null;await tx.run('INSERT INTO blue_badge_grants (id,user_id,plan_id,source,expires_at,issued_by,plan_snapshot_json) VALUES (?,?,? ,?,?,?,?)',[id,userId,planId,'owner',expires,req.user.id,planSnapshot]);await recordBlueBadgeEvent(tx,{grantId:id,userId,planId,actorId:req.user.id,eventType:'owner_granted',fromStatus:null,toStatus:'active',metadata:{expires_at:expires,permanent:!expires}});await queueNotification(tx,{userId,type:'content',title:'نشان آبی فعال شد',body:`نشان آبی شما توسط مالک فعال شد${expires?' و تا '+expires+' معتبر است.':' و دائمی است.'}`,eventKey:`badge:owner-grant:${id}`})})}catch(error){if(error?.message==='BADGE_ALREADY_ACTIVE')return send(res,409,'BADGE_ALREADY_ACTIVE');console.error('Owner badge grant failed:',error);return send(res,500,'BADGE_GRANT_FAILED')}
 await audit(req.user.id,'GRANT_BLUE_BADGE','blue_badge_grant',id,{user_id:userId,plan_id:planId,expires_at:expires});res.status(201).json({ok:true,id,user_id:userId,expires_at:expires,permanent:!expires});
});
app.post('/api/admin/access/blue-badge-grants/:id/revoke',requireOwner,async(req,res)=>{
 const id=clean(req.params.id,191).trim(),grant=await db.get('SELECT * FROM blue_badge_grants WHERE id=?',[id]),plan=grant?.plan_id?await db.get('SELECT name FROM blue_badge_plans WHERE id=?',[grant.plan_id]):null;if(!grant)return send(res,404,'BADGE_GRANT_NOT_FOUND');if(grant.source==='club_level_50')return send(res,409,'LEVEL_50_BLUE_BADGE_PERMANENT');let changed;
 try{changed=await db.transaction(async tx=>{const update=await tx.run("UPDATE blue_badge_grants SET status='revoked',revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND revoked_at IS NULL",[id]);if(!Number(update?.affectedRows??update?.changes??update?.rowCount??0))return false;await syncIncentiveLedgerGrantStatus(tx,'blue_badge',id,'revoked',req.user.id);await recordBlueBadgeEvent(tx,{grantId:id,requestId:grant.request_id,userId:grant.user_id,planId:grant.plan_id,actorId:req.user.id,eventType:'owner_revoked',fromStatus:'active',toStatus:'revoked',note:clean(req.body?.note,1000),metadata:{source:grant.source}});if(grant.request_id){const closed=await tx.run("UPDATE blue_badge_requests SET status='rejected',reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP,review_note=COALESCE(review_note,'Grant revoked by owner'),pending_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'",[req.user.id,grant.request_id]);if(Number(closed?.affectedRows??closed?.changes??closed?.rowCount??0))await recordBlueBadgeEvent(tx,{grantId:id,requestId:grant.request_id,userId:grant.user_id,planId:grant.plan_id,actorId:req.user.id,eventType:'owner_review_closed_revoked',fromStatus:'pending',toStatus:'rejected'});}await queueNotification(tx,{userId:grant.user_id,type:'content',title:'نشان آبی لغو شد',body:`نشان آبی طرح «${plan?.name||'نشان آبی'}» توسط مالک لغو شد.`,eventKey:`badge:owner-revoke:${id}`});return true})}catch(error){console.error('Blue-badge grant revoke transaction failed:',error);return send(res,500,'BLUE_BADGE_GRANT_REVOKE_FAILED')}
 if(!changed)return send(res,404,'ACTIVE_BADGE_GRANT_NOT_FOUND');await audit(req.user.id,'REVOKE_BLUE_BADGE','blue_badge_grant',id,{});res.json({ok:true,id,status:'revoked'});
});
app.get('/api/admin/access/blue-badge-requests',requireOwner,async(req,res)=>{
 await expireAccessGrantsOnce();const status=['pending','approved','rejected','expired','superseded','all'].includes(req.query.status)?req.query.status:'all';const rows=await db.all(`SELECT r.*,u.username,u.email,p.name plan_name,reviewer.username reviewed_by_username,g.status grant_status,g.source grant_source,g.expires_at grant_expires_at FROM blue_badge_requests r JOIN users u ON u.id=r.user_id JOIN blue_badge_plans p ON p.id=r.plan_id LEFT JOIN users reviewer ON reviewer.id=r.reviewed_by LEFT JOIN blue_badge_grants g ON g.id=r.grant_id ${status==='all'?'':'WHERE r.status=?'} ORDER BY r.created_at DESC LIMIT 300`,status==='all'?[]:[status]);const ids=rows.map(r=>r.id),events=ids.length?await db.all('SELECT e.*,actor.username actor_username FROM blue_badge_events e LEFT JOIN users actor ON actor.id=e.actor_id WHERE e.request_id IN ('+ids.map(()=>'?').join(',')+') ORDER BY e.created_at ASC',ids):[];const byRequest=new Map();for(const event of events){if(!byRequest.has(event.request_id))byRequest.set(event.request_id,[]);try{event.metadata=JSON.parse(event.metadata_json||'{}')}catch{event.metadata={}}delete event.metadata_json;byRequest.get(event.request_id).push(event)}for(const row of rows){row.plan_snapshot=parseJsonObject(row.plan_snapshot_json,{});delete row.plan_snapshot_json;row.plan_name=row.plan_snapshot.name||row.plan_name;row.event_history=byRequest.get(row.id)||[];}res.json(await decorateBlueBadgeFlags(rows));
});
app.patch('/api/admin/access/blue-badge-requests/:id',requireOwner,async(req,res)=>{
 const id=clean(req.params.id,191).trim(),status=['approved','rejected'].includes(req.body?.status)?req.body.status:null,note=clean(req.body?.note,2000).trim();if(!status)return send(res,422,'INVALID_REQUEST_STATUS');if(status==='rejected'&&note.length<3)return send(res,422,'REVIEW_NOTE_REQUIRED');
 const request=await db.get("SELECT * FROM blue_badge_requests WHERE id=? AND status='pending'",[id]);if(!request)return send(res,404,'PENDING_REQUEST_NOT_FOUND');const systemReview=String(request.request_note||'').startsWith('SYSTEM_ELIGIBILITY_LOST:');let duration=null;
 if(status==='approved'&&!systemReview){const plan=await db.get('SELECT status,issuance_method,criteria_json FROM blue_badge_plans WHERE id=?',[request.plan_id]);if(!plan)return send(res,409,'BADGE_PLAN_NOT_FOUND');const savedSnapshot=parseJsonObject(request.plan_snapshot_json,{}),historical=Boolean(request.plan_snapshot_json),issuanceMethod=savedSnapshot.issuance_method||plan.issuance_method;if((!historical&&plan.status!=='active'))return send(res,409,'BADGE_PLAN_NOT_ACTIVE');if(!['request_review','hybrid'].includes(issuanceMethod))return send(res,409,'REQUESTS_NOT_ENABLED');const criteria=savedSnapshot.criteria&&typeof savedSnapshot.criteria==='object'?savedSnapshot.criteria:parseJsonObject(plan.criteria_json,{});duration=criteria.durationDays==null?null:Number(criteria.durationDays);if(duration!==null&&(!Number.isInteger(duration)||duration<1||duration>3650))return send(res,409,'INVALID_PLAN_DURATION');}
 if(req.body?.duration_days!==undefined&&req.body.duration_days!==null&&req.body.duration_days!==''){const override=Number(req.body.duration_days);if(override===0)duration=null;else{duration=override;if(!Number.isInteger(duration)||duration<1||duration>3650)return send(res,422,'INVALID_DURATION')}}
 let grantId=request.grant_id||null;
 try{await db.transaction(async tx=>{
  const current=await tx.get("SELECT * FROM blue_badge_requests WHERE id=? AND status='pending'",[id]);if(!current)throw new Error('BADGE_REQUEST_STATE_CONFLICT');
  const isSystem=String(current.request_note||'').startsWith('SYSTEM_ELIGIBILITY_LOST:');
  let plan=await tx.get('SELECT id,name,status,issuance_method,loss_behavior,criteria_json FROM blue_badge_plans WHERE id=?',[current.plan_id]);if(!plan)throw new Error('BADGE_PLAN_NOT_FOUND');
  if(isSystem){grantId=current.grant_id;if(!grantId)throw new Error('BADGE_REVIEW_GRANT_MISSING');const grant=await tx.get("SELECT * FROM blue_badge_grants WHERE id=? AND user_id=? AND plan_id=? AND source='automatic' AND status='active'",[grantId,current.user_id,current.plan_id]);if(!grant)throw new Error('BADGE_REVIEW_GRANT_MISSING');const savedSnapshot=parseJsonObject(current.plan_snapshot_json||grant.plan_snapshot_json,{}),lossBehavior=savedSnapshot.loss_behavior||plan.loss_behavior;if(lossBehavior!=='owner_review'&&!(lossBehavior==='keep_until_expiry'&&!grant.expires_at))throw new Error('BADGE_REVIEW_POLICY_CHANGED');
   const updated=await tx.run("UPDATE blue_badge_requests SET status=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP,review_note=?,pending_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'",[status,req.user.id,note||null,id]);if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))throw new Error('BADGE_REQUEST_STATE_CONFLICT');
   if(status==='rejected'){const revoked=await tx.run("UPDATE blue_badge_grants SET status='revoked',revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active'",[grantId]);if(Number(revoked?.affectedRows??revoked?.changes??revoked?.rowCount??0)){await syncIncentiveLedgerGrantStatus(tx,'blue_badge',grantId,'revoked',req.user.id);await recordBlueBadgeEvent(tx,{grantId,requestId:id,userId:current.user_id,planId:current.plan_id,actorId:req.user.id,eventType:'owner_review_revoked',fromStatus:'active',toStatus:'revoked',note,metadata:{loss_behavior:'owner_review'}})}}else await recordBlueBadgeEvent(tx,{grantId,requestId:id,userId:current.user_id,planId:current.plan_id,actorId:req.user.id,eventType:'owner_review_kept',fromStatus:'active',toStatus:'active',note,metadata:{expires_at:grant.expires_at}});
   await queueNotification(tx,{userId:current.user_id,type:'content',title:status==='approved'?'بازبینی نشان آبی انجام شد':'نشان آبی لغو شد',body:status==='approved'?'مالک تصمیم گرفت نشان آبی تا پایان اعتبار فعلی باقی بماند.':'مالک پس از بررسی، نشان آبی را لغو کرد.',eventKey:`badge:owner-review:${id}:${status}`});
  }else{
   const savedSnapshot=parseJsonObject(current.plan_snapshot_json,{}),historical=Boolean(current.plan_snapshot_json),issuanceMethod=savedSnapshot.issuance_method||plan.issuance_method;if(status==='approved'&&((!historical&&plan.status!=='active')||!['request_review','hybrid'].includes(issuanceMethod)))throw new Error(!historical&&plan.status!=='active'?'BADGE_PLAN_NOT_ACTIVE':'REQUESTS_NOT_ENABLED');
   const updated=await tx.run("UPDATE blue_badge_requests SET status=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP,review_note=?,pending_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'",[status,req.user.id,note||null,id]);if(!Number(updated?.affectedRows??updated?.changes??updated?.rowCount??0))throw new Error('BADGE_REQUEST_STATE_CONFLICT');
   if(status==='approved'){
    const activeGrant=await tx.get("SELECT id FROM blue_badge_grants WHERE user_id=? AND plan_id=? AND status='active' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) LIMIT 1",[current.user_id,current.plan_id]);if(activeGrant)throw new Error('BADGE_ALREADY_ACTIVE');
    grantId=crypto.randomUUID();const expires=duration?new Date(Date.now()+duration*86400000).toISOString():null;
    await tx.run('INSERT INTO blue_badge_grants (id,user_id,plan_id,request_id,source,expires_at,issued_by,plan_snapshot_json) VALUES (?,?,?,?,?,?,?,?)',[grantId,current.user_id,current.plan_id,id,'request',expires,req.user.id,current.plan_snapshot_json||null]);
    await tx.run('UPDATE blue_badge_requests SET grant_id=? WHERE id=?',[grantId,id]);
    await recordBlueBadgeEvent(tx,{grantId,requestId:id,userId:current.user_id,planId:current.plan_id,actorId:req.user.id,eventType:'request_approved_grant_issued',fromStatus:'pending',toStatus:'approved',note,metadata:{expires_at:expires,permanent:!expires}});
   }else await recordBlueBadgeEvent(tx,{requestId:id,userId:current.user_id,planId:current.plan_id,actorId:req.user.id,eventType:'request_rejected',fromStatus:'pending',toStatus:'rejected',note});
   await queueNotification(tx,{userId:current.user_id,type:'content',title:status==='approved'?'درخواست نشان آبی تأیید شد':'درخواست نشان آبی رد شد',body:status==='approved'?`درخواست شما تأیید شد و نشان آبی «${savedSnapshot.name||plan.name}» فعال شد${duration?' برای '+duration+' روز.':'.'}`:(note||'درخواست نشان آبی شما تأیید نشد.'),eventKey:`badge:request-review:${id}:${status}`});
  }
 });}catch(error){if(['BADGE_REQUEST_STATE_CONFLICT','BADGE_PLAN_NOT_FOUND','BADGE_REVIEW_GRANT_MISSING','BADGE_REVIEW_POLICY_CHANGED','BADGE_PLAN_NOT_ACTIVE','REQUESTS_NOT_ENABLED','BADGE_ALREADY_ACTIVE'].includes(error?.message))return send(res,409,error.message);console.error('Blue badge request review failed:',error);return send(res,500,'BADGE_REQUEST_REVIEW_FAILED')}
 await audit(req.user.id,'REVIEW_BADGE_REQUEST','blue_badge_request',id,{status,grant_id:grantId});res.json({ok:true,id,status,grant_id:grantId});
});

app.get('/api/admin/users',requireOwner,async(req,res)=>{const q=clean(req.query.q,100);const {page,limit,offset}=pageParams(req,50,100);const like='%'+q+'%';const total=Number((await db.get('SELECT COUNT(*) count FROM users WHERE username LIKE ? OR email LIKE ?',[like,like]))?.count||0);const rows=await db.all('SELECT id,username,email,role,status,avatar_url,created_at FROM users WHERE username LIKE ? OR email LIKE ? ORDER BY created_at DESC LIMIT ? OFFSET ?',[like,like,limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows.map(r=>({...r,user_id:r.id}))));});
async function updateAdminUser(admin,targetId,changes={}){
  if(!admin||admin.role!=='owner'||admin.status!=='active')return {status:403,error:'OWNER_ONLY'};
  const id=clean(targetId,191).trim();
  const status=['active','blocked'].includes(changes.status)?changes.status:null;
  const role=['user','admin'].includes(changes.role)?changes.role:null;
  if(!status&&!role)return {status:422,error:'INVALID_CHANGE'};
  const target=await db.get('SELECT id,role,status FROM users WHERE id=?',[id]);
  if(!target)return {status:404,error:'NOT_FOUND'};
  if(target.role==='owner')return {status:403,error:'OWNER_ACCOUNT_PROTECTED'};
  if(admin.role!=='owner' && (id===admin.id || target.role!=='user' || role!==null))return {status:403,error:'OWNER_ONLY'};
  if(id===admin.id&&((status==='blocked')||(role==='user')))return {status:409,error:'CANNOT_DEMOTE_OR_BLOCK_SELF'};
  if(target.role==='admin'&&target.status==='active'&&((status==='blocked')||(role==='user'))){const r=await db.get("SELECT COUNT(*) count FROM users WHERE role='admin' AND status='active'");if(Number(r?.count||0)<=1)return {status:409,error:'LAST_ADMIN'};}
  await db.run('UPDATE users SET status=COALESCE(?,status),role=COALESCE(?,role),updated_at=CURRENT_TIMESTAMP WHERE id=?',[status,role,id]);
  if(status==='active')await db.run('DELETE FROM user_restrictions WHERE user_id=?',[id]);
  if(status==='blocked'||role==='user')await db.run('UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL',[id]);
  await audit(admin.id,'UPDATE_USER','user',id,{status,role});
  return {status:200,body:{ok:true,id,status,role}};
}
app.patch('/api/admin/users/:id',requireOwner,async(req,res)=>{const result=await updateAdminUser(req.user,req.params.id,req.body||{});if(result.error)return send(res,result.status,result.error);res.status(result.status).json(result.body)});

// Admins can moderate regular users only; owner/admin accounts are never targets here.
app.get('/api/admin/moderation/users',requireOwner,async(req,res)=>{
 const expired=await db.all('SELECT user_id FROM user_restrictions');for(const item of expired)await expireTemporaryRestriction(item.user_id);
 const q=clean(req.query.q,100).trim(),like='%'+q+'%';
 const {page,limit,offset}=pageParams(req,50,100);
 const total=Number((await db.get("SELECT COUNT(*) count FROM users WHERE role='user' AND (username LIKE ? OR email LIKE ?)",[like,like]))?.count||0);
 const rows=await db.all("SELECT u.id,u.username,u.email,u.status,u.created_at,r.blocked_until,(SELECT COUNT(*) FROM user_moderation_events e WHERE e.user_id=u.id AND e.action='warning') warning_count FROM users u LEFT JOIN user_restrictions r ON r.user_id=u.id WHERE u.role='user' AND (u.username LIKE ? OR u.email LIKE ?) ORDER BY u.created_at DESC LIMIT ? OFFSET ?",[like,like,limit,offset]);
 pageHeaders(res,page,limit,total).json(rows);
});
app.get('/api/admin/moderation/users/:id/history',requireOwner,async(req,res)=>{
 const u=await db.get('SELECT id,role FROM users WHERE id=?',[clean(req.params.id,191)]);
 if(!u)return send(res,404,'NOT_FOUND'); if(u.role!=='user')return send(res,403,'USER_MODERATION_ONLY');
 const rows=await db.all('SELECT e.id,e.action,e.reason,e.duration_days,e.created_at,a.username actor_username FROM user_moderation_events e LEFT JOIN users a ON a.id=e.actor_user_id WHERE e.user_id=? ORDER BY e.created_at DESC LIMIT 100',[u.id]);res.json(rows);
});
app.post('/api/admin/moderation/users/:id/warnings',requireOwner,async(req,res)=>{
 const id=clean(req.params.id,191).trim(),reason=clean(req.body?.reason,1500).trim();
 if(reason.length<5)return send(res,422,'REASON_REQUIRED');
 const u=await db.get('SELECT id,role FROM users WHERE id=?',[id]);if(!u)return send(res,404,'NOT_FOUND');if(u.role!=='user')return send(res,403,'USER_MODERATION_ONLY');
 await db.run('INSERT INTO user_moderation_events (id,user_id,actor_user_id,action,reason,duration_days) VALUES (?,?,?,?,?,?)',[crypto.randomUUID(),id,req.user.id,'warning',reason,null]);
 await notify(id,'support','اخطار از طرف مدیریت TROLL STODIO',reason);await audit(req.user.id,'WARN_USER','user',id,{reason});res.json({ok:true});
});
app.post('/api/admin/moderation/users/:id/block',requireOwner,async(req,res)=>{
 const id=clean(req.params.id,191).trim(),reason=clean(req.body?.reason,1500).trim(),days=Number(req.body?.days);
 if(![1,3,7,30].includes(days)||reason.length<5)return send(res,422,'INVALID_BLOCK');
 const u=await db.get('SELECT id,role,status FROM users WHERE id=?',[id]);if(!u)return send(res,404,'NOT_FOUND');if(u.role!=='user')return send(res,403,'USER_MODERATION_ONLY');
 const until=new Date(Date.now()+days*86400000).toISOString();
 await db.run("UPDATE users SET status='blocked',updated_at=CURRENT_TIMESTAMP WHERE id=?",[id]);
 await db.run('INSERT INTO user_restrictions (user_id,blocked_until,reason,created_by) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET blocked_until=EXCLUDED.blocked_until,reason=EXCLUDED.reason,created_by=EXCLUDED.created_by,created_at=CURRENT_TIMESTAMP',[id,until,reason,req.user.id]);
 await db.run('UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL',[id]);
 await db.run('INSERT INTO user_moderation_events (id,user_id,actor_user_id,action,reason,duration_days) VALUES (?,?,?,?,?,?)',[crypto.randomUUID(),id,req.user.id,'temp_block',reason,days]);
 await audit(req.user.id,'TEMP_BLOCK_USER','user',id,{days,reason});res.json({ok:true,blocked_until:until});
});
app.post('/api/admin/moderation/users/:id/unblock',requireOwner,async(req,res)=>{
 const id=clean(req.params.id,191).trim(),reason=clean(req.body?.reason,1000).trim()||'رفع مسدودی توسط مدیریت';
 const u=await db.get('SELECT id,role,status FROM users WHERE id=?',[id]);if(!u)return send(res,404,'NOT_FOUND');if(u.role!=='user')return send(res,403,'USER_MODERATION_ONLY');
 const restriction=await db.get('SELECT user_id FROM user_restrictions WHERE user_id=?',[id]);if(!restriction)return send(res,409,'NO_TEMPORARY_BLOCK');
 await db.run("UPDATE users SET status='active',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='blocked'",[id]);await db.run('DELETE FROM user_restrictions WHERE user_id=?',[id]);
 await db.run('INSERT INTO user_moderation_events (id,user_id,actor_user_id,action,reason,duration_days) VALUES (?,?,?,?,?,?)',[crypto.randomUUID(),id,req.user.id,'unblock',reason,null]);await audit(req.user.id,'UNBLOCK_USER','user',id,{reason});res.json({ok:true});
});

// Private owner communication: an admin can see only reports they created; the owner can see all.
app.get('/api/admin/owner-reports',requireOwnerOrAdmin,async(req,res)=>{
 const {page,limit,offset}=pageParams(req,50,100);const owner=req.user.role==='owner';
 const where=owner?'1=1':'r.admin_user_id=?',params=owner?[]:[req.user.id];
 const total=Number((await db.get(`SELECT COUNT(*) count FROM owner_reports r WHERE ${where}`,params))?.count||0);
 const rows=await db.all(`SELECT r.*,u.username admin_username,(SELECT COUNT(*) FROM owner_report_messages m WHERE m.report_id=r.id) message_count,(SELECT MAX(created_at) FROM owner_report_messages m WHERE m.report_id=r.id) last_message_at FROM owner_reports r JOIN users u ON u.id=r.admin_user_id WHERE ${where} ORDER BY r.updated_at DESC LIMIT ? OFFSET ?`,[...params,limit,offset]);
 pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows.map(r=>({...r,user_id:r.admin_user_id}))));
});
app.post('/api/admin/owner-reports',requireOwnerOrAdmin,async(req,res)=>{
 const title=clean(req.body?.title,255).trim(),message=clean(req.body?.message,8000).trim(),category=['technical','security','orders','users','other'].includes(req.body?.category)?req.body.category:'other',priority=['low','normal','high','urgent'].includes(req.body?.priority)?req.body.priority:'normal';
 if(title.length<3||message.length<5)return send(res,422,'INVALID_REPORT');
 const id=crypto.randomUUID();await db.run('INSERT INTO owner_reports (id,admin_user_id,title,category,priority,status) VALUES (?,?,?,?,?,?)',[id,req.user.id,title,category,priority,'new']);
 await db.run('INSERT INTO owner_report_messages (id,report_id,sender_user_id,message) VALUES (?,?,?,?)',[crypto.randomUUID(),id,req.user.id,message]);
 const owner=await db.get("SELECT id FROM users WHERE role='owner' LIMIT 1");if(owner)await notify(owner.id,'support','گزارش جدید ادمین',title);
 await audit(req.user.id,'CREATE_OWNER_REPORT','owner_report',id,{category,priority});res.status(201).json({ok:true,id});
});
app.get('/api/admin/owner-reports/:id',requireOwnerOrAdmin,async(req,res)=>{
 const r=await db.get('SELECT r.*,u.username admin_username FROM owner_reports r JOIN users u ON u.id=r.admin_user_id WHERE r.id=?',[clean(req.params.id,191)]);if(!r)return send(res,404,'NOT_FOUND');if(req.user.role!=='owner'&&r.admin_user_id!==req.user.id)return send(res,403,'FORBIDDEN');
 const messages=await db.all('SELECT m.id,m.sender_user_id,m.message,m.created_at,u.username sender_username,u.role sender_role FROM owner_report_messages m JOIN users u ON u.id=m.sender_user_id WHERE m.report_id=? ORDER BY m.created_at ASC',[r.id]);r.messages=await decorateBlueBadgeFlags(messages.map(m=>({...m,user_id:m.sender_user_id})));const decorated=(await decorateBlueBadgeFlags([{...r,user_id:r.admin_user_id}]))[0];res.json(decorated);
});
app.post('/api/admin/owner-reports/:id/messages',requireOwnerOrAdmin,async(req,res)=>{
 const id=clean(req.params.id,191),message=clean(req.body?.message,8000).trim();if(message.length<2)return send(res,422,'MESSAGE_REQUIRED');
 const r=await db.get('SELECT * FROM owner_reports WHERE id=?',[id]);if(!r)return send(res,404,'NOT_FOUND');if(req.user.role!=='owner'&&r.admin_user_id!==req.user.id)return send(res,403,'FORBIDDEN');
 await db.run('INSERT INTO owner_report_messages (id,report_id,sender_user_id,message) VALUES (?,?,?,?)',[crypto.randomUUID(),id,req.user.id,message]);
 const status=req.user.role==='owner'?'answered':'in_progress';await db.run('UPDATE owner_reports SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[status,id]);
 if(req.user.role==='owner')await notify(r.admin_user_id,'support','پاسخ مالک به گزارش شما',r.title);else {const owner=await db.get("SELECT id FROM users WHERE role='owner' LIMIT 1");if(owner)await notify(owner.id,'support','پیام جدید در گزارش ادمین',r.title)}
 await audit(req.user.id,'REPLY_OWNER_REPORT','owner_report',id);res.json({ok:true});
});
app.patch('/api/admin/owner-reports/:id/status',requireOwner,async(req,res)=>{
 const status=['in_progress','resolved'].includes(req.body?.status)?req.body.status:null;if(!status)return send(res,422,'INVALID_STATUS');const id=clean(req.params.id,191);const r=await db.get('SELECT id FROM owner_reports WHERE id=?',[id]);if(!r)return send(res,404,'NOT_FOUND');await db.run('UPDATE owner_reports SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[status,id]);await audit(req.user.id,'UPDATE_OWNER_REPORT_STATUS','owner_report',id,{status});res.json({ok:true});
});

app.get('/api/admin/delivery-requests',requireOwner,async(req,res)=>{
  const {page,limit,offset}=pageParams(req,50,100);
  const total=Number((await db.get("SELECT COUNT(*) count FROM orders WHERE delivery_code IS NOT NULL"))?.count||0);
  const rows=await db.all("SELECT o.*,u.username,p.name pack_name FROM orders o LEFT JOIN users u ON u.id=o.user_id LEFT JOIN packs p ON p.id=o.item_id WHERE o.delivery_code IS NOT NULL ORDER BY o.delivery_requested_at DESC, o.created_at DESC LIMIT ? OFFSET ?",[limit,offset]);
  pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows));
});
app.get('/api/admin/delivery-requests/:code',requireOwner,async(req,res)=>{const code=clean(req.params.code,32).trim().toUpperCase();if(!/^GT-[A-Z0-9]{8}$/.test(code))return send(res,422,'INVALID_DELIVERY_CODE');const r=await db.get("SELECT o.*,u.username,p.name pack_name FROM orders o LEFT JOIN users u ON u.id=o.user_id LEFT JOIN packs p ON p.id=o.item_id WHERE o.delivery_code=? LIMIT 1",[code]);if(!r)return send(res,404,'DELIVERY_CODE_NOT_FOUND');res.json((await decorateBlueBadgeFlags([r]))[0])});
app.post('/api/admin/delivery-verify',requireOwner,async(req,res)=>{
  const code=clean(req.body?.code,32).trim().toUpperCase();
  const decision=clean(req.body?.decision,20).trim();
  if(!/^GT-[A-Z0-9]{8}$/.test(code))return send(res,422,'INVALID_DELIVERY_CODE');
  if(!['approved','rejected'].includes(decision))return send(res,422,'INVALID_DECISION');
  const o=await db.get('SELECT id,user_id,item_name,status,delivery_code,delivery_channel,delivery_status FROM orders WHERE delivery_code=? LIMIT 1',[code]);
  if(!o)return send(res,404,'DELIVERY_CODE_NOT_FOUND');
  if(!['paid','completed'].includes(o.status))return send(res,409,'ORDER_NOT_PAID');
  await db.run("UPDATE orders SET delivery_status=?,delivery_reviewed_at=CURRENT_TIMESTAMP,delivery_reviewed_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND delivery_code=?",[decision,req.user.id,o.id,code]);
  if(o.user_id){
    const deliveryMessage=decision==='approved'?`کد ${code} تأیید شد. اکنون با راه ارتباطی انتخاب‌شده برای دریافت پک اقدام کنید.`:`کد ${code} توسط مدیریت رد شد. برای پیگیری با پشتیبانی تماس بگیرید.`;
    await notify(o.user_id,'order',decision==='approved'?'دریافت پک تأیید شد':'دریافت پک رد شد',deliveryMessage);
    await notifyRubikaUser(o.user_id, `${decision==='approved'?'✅ دریافت پک تأیید شد':'⚠️ درخواست دریافت پک رد شد'}\n${deliveryMessage}\nکد سفارش: ${o.id}`).catch(err=>console.error('Rubika delivery notification failed',err?.message||err));
  }
  await audit(req.user.id,decision==='approved'?'APPROVE_DELIVERY':'REJECT_DELIVERY','order',o.id,{code,channel:o.delivery_channel||null});
  res.json({ok:true,code,status:decision,order_id:o.id,item_name:o.item_name});
});

app.get('/api/admin/orders',requireOwner,async(req,res)=>{const {page,limit,offset}=pageParams(req,50,100);const total=Number((await db.get('SELECT COUNT(*) count FROM orders'))?.count||0);const rows=await db.all('SELECT * FROM orders ORDER BY created_at DESC LIMIT ? OFFSET ?',[limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows))});
async function updateAdminOrderStatus(admin,orderId,status,{allowManualPaid=false,eventId=''}={}){
  const allowed=allowManualPaid?['pending','paid','rejected','cancelled','completed']:['pending','rejected','cancelled','completed'];
  if(!allowed.includes(status))return {status:422,error:'INVALID_STATUS'};
  if(!admin||admin.role!=='owner'||admin.status!=='active')return {status:403,error:'OWNER_ONLY'};
  const id=clean(orderId,191).trim();
  const transitions={pending:['paid','rejected','cancelled'],paid:['completed'],completed:[],rejected:[],cancelled:[]};
  const outcome=await db.transaction(async tx=>{
    if(eventId){
      const prior=await tx.get('SELECT action_type,result_id,result_value FROM rubika_bot_actions WHERE message_id=?',[String(eventId)]);
      if(prior?.action_type==='admin_order_status'&&prior.result_id===id)return {duplicate:true,status:prior.result_value||status};
    }
    const order=await tx.get('SELECT id,user_id,item_name,status,amount,item_type,gateway,ref_id FROM orders WHERE id=?',[id]);
    if(!order)return {error:'NOT_FOUND',status:404};
    if(order.status===status)return {alreadySet:true,order,status};
    if(status==='paid'&&['pack','vip'].includes(order.item_type)&&!(order.gateway==='zarinpal'&&String(order.ref_id||'').trim()))return {error:'PAYMENT_REQUIRES_GATEWAY_VERIFICATION',status:409};
    if(status==='completed'&&!['paid','completed'].includes(order.status))return {error:'ORDER_NOT_PAID',status:409};
    if(!allowManualPaid&&!(transitions[order.status]||[]).includes(status))return {error:'INVALID_STATUS_TRANSITION',status:409};
    if(allowManualPaid&&['completed','rejected','cancelled'].includes(order.status)&&status!==order.status)return {error:'TERMINAL_ORDER_STATUS',status:409};
    if(allowManualPaid&&order.status==='paid'&&['rejected','cancelled','pending'].includes(status))return {error:'PAYMENT_STATE_CONFLICT',status:409};
    const update=await tx.run("UPDATE orders SET status=?,vip_checkout_key=CASE WHEN ?='pending' THEN vip_checkout_key ELSE NULL END,approved_at=CASE WHEN ? IN ('paid','completed') THEN CURRENT_TIMESTAMP ELSE approved_at END,approved_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?",[status,status,status,admin.id,id,order.status]);
    const changed=Number(update?.affectedRows??update?.changes??update?.rowCount??0);
    if(changed!==1)return {error:'ORDER_STATUS_CONFLICT',status:409};
    if(eventId)await tx.run('INSERT INTO rubika_bot_actions (message_id,action_type,result_id,result_value) VALUES (?,?,?,?) ON CONFLICT(message_id) DO NOTHING',[String(eventId),'admin_order_status',id,status]);
    return {order,status};
  });
  if(outcome.error)return {status:outcome.status,error:outcome.error};
  if(outcome.duplicate)return {status:200,body:{ok:true,id,status:outcome.status,duplicate:true}};
  if(outcome.alreadySet)return {status:200,body:{ok:true,id,status,alreadySet:true}};
  const order=outcome.order;
  if(order.user_id){const message=`وضعیت سفارش ${order.item_name||''} به ${status} تغییر کرد.`;await notify(order.user_id,'order','وضعیت سفارش تغییر کرد',message).catch(()=>{});await notifyRubikaUser(order.user_id,`📦 ${message}\nکد سفارش: ${id}`).catch(err=>console.error('Rubika order status notification failed',err?.message||err));}
  await audit(admin.id,'UPDATE_ORDER','order',id,{status});
  return {status:200,body:{ok:true,id,status}};
}
app.patch('/api/admin/orders/:id',requireOwner,async(req,res)=>{const result=await updateAdminOrderStatus(req.user,req.params.id,req.body?.status,{allowManualPaid:true});if(result.error)return send(res,result.status,result.error);res.status(result.status).json(result.body)});
app.get('/api/admin/tickets',requireAdmin,async(req,res)=>{const {page,limit,offset}=pageParams(req,50,100);const total=Number((await db.get('SELECT COUNT(*) count FROM tickets'))?.count||0);const rows=await db.all('SELECT t.*,u.username FROM tickets t JOIN users u ON u.id=t.user_id ORDER BY t.created_at DESC LIMIT ? OFFSET ?',[limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows))});
app.get('/api/admin/broken-links',requireOwner,async(req,res)=>{const {page,limit,offset}=pageParams(req,50,100);const total=Number((await db.get('SELECT COUNT(*) count FROM broken_links'))?.count||0);const rows=await db.all('SELECT b.*,u.username,g.name game_name,p.name pack_name FROM broken_links b LEFT JOIN users u ON u.id=b.user_id LEFT JOIN games g ON g.id=b.game_id LEFT JOIN packs p ON p.id=b.pack_id ORDER BY b.created_at DESC LIMIT ? OFFSET ?',[limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows))});
app.patch('/api/admin/broken-links/:id',requireOwner,async(req,res)=>{const status=['open','investigating','fixed','rejected','closed'].includes(req.body?.status)?req.body.status:null;if(!status)return send(res,422,'INVALID_STATUS');const note=clean(req.body?.admin_note,3000);const x=await db.get('SELECT * FROM broken_links WHERE id=?',[req.params.id]);if(!x)return send(res,404,'NOT_FOUND');await db.run('UPDATE broken_links SET status=?,admin_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[status,note||null,req.params.id]);if(x.user_id)await notify(x.user_id,'support','به‌روزرسانی گزارش لینک','وضعیت گزارش لینک شما تغییر کرد.');await audit(req.user.id,'UPDATE_BROKEN_LINK','broken_link',req.params.id,{status});res.json({ok:true})});
app.get('/api/admin/tickets/:id',requireAdmin,async(req,res)=>{const t=await db.get('SELECT t.*,u.username FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.id=?',[req.params.id]);if(!t)return send(res,404,'NOT_FOUND');t.messages=await decorateBlueBadgeFlags(await db.all('SELECT m.*,u.username sender_username FROM ticket_messages m LEFT JOIN users u ON u.id=m.user_id WHERE m.ticket_id=? ORDER BY m.created_at',[t.id]));res.json((await decorateBlueBadgeFlags([t]))[0])});
app.post('/api/admin/tickets/:id/messages',requireAdmin,async(req,res)=>{
  const ticketId=clean(req.params.id,100).trim();
  const m=clean(req.body?.message,5000).trim();
  if(!m)return send(res,422,'MESSAGE_REQUIRED');
  const t=await db.get('SELECT * FROM tickets WHERE id=?',[ticketId]);
  if(!t)return send(res,404,'NOT_FOUND');
  if(t.status==='closed')return send(res,409,'TICKET_CLOSED');
  const messageId=crypto.randomUUID();
  await db.run('INSERT INTO ticket_messages (id,ticket_id,user_id,is_admin,message) VALUES (?,?,?,?,?)',[messageId,t.id,req.user.id,1,m]);
  await db.run("UPDATE tickets SET status='answered',updated_at=CURRENT_TIMESTAMP WHERE id=?",[t.id]);
  await notify(t.user_id,'support','پاسخ پشتیبانی','مدیریت به گزارش شما پاسخ داد.');
  await audit(req.user.id,'REPLY_TICKET','ticket',t.id);
  res.status(201).json({ok:true,message_id:messageId,status:'answered'});
});
async function closeAdminTicket(admin,ticketId){
  if(!admin||!['admin','owner'].includes(admin.role)||admin.status!=='active')return {status:403,error:'FORBIDDEN'};
  const id=clean(ticketId,191).trim();
  const ticket=await db.get('SELECT id,user_id,subject,status FROM tickets WHERE id=?',[id]);
  if(!ticket)return {status:404,error:'NOT_FOUND'};
  if(ticket.status==='closed')return {status:200,body:{ok:true,status:'closed',alreadyClosed:true,id}};
  await db.run("UPDATE tickets SET status='closed',updated_at=CURRENT_TIMESTAMP WHERE id=?",[id]);
  if(ticket.user_id){
    await notify(ticket.user_id,'support','تیکت بسته شد',`تیکت «${ticket.subject||id}» بسته شد.`).catch(()=>{});
    await notifyRubikaSupportUser(ticket.user_id,`تیکت «${ticket.subject||id}» بسته شد.\nکد پیگیری: ${id}`).catch(err=>console.error('Rubika ticket-close notification failed',err?.message||err));
  }
  await audit(admin.id,'UPDATE_TICKET','ticket',id,{status:'closed'});
  return {status:200,body:{ok:true,status:'closed',id}};
}
app.patch('/api/admin/tickets/:id',requireAdmin,async(req,res)=>{
  if(req.body?.status!=='closed')return send(res,422,'INVALID_STATUS');
  const result=await closeAdminTicket(req.user,req.params.id);
  if(result.error)return send(res,result.status,result.error);
  res.status(result.status).json(result.body);
});
app.get('/api/admin/reviews',requireOwner,async(req,res)=>{const {page,limit,offset}=pageParams(req,50,100);const [gt,pt]=await Promise.all([db.get('SELECT COUNT(*) count FROM reviews'),db.get('SELECT COUNT(*) count FROM pack_reviews')]);const [games,packs]=await Promise.all([db.all('SELECT r.*,u.username,g.name game_name FROM reviews r JOIN users u ON u.id=r.user_id JOIN games g ON g.id=r.game_id ORDER BY r.created_at DESC LIMIT ? OFFSET ?',[limit,offset]),db.all('SELECT r.*,u.username,p.name pack_name FROM pack_reviews r JOIN users u ON u.id=r.user_id JOIN packs p ON p.id=r.pack_id ORDER BY r.created_at DESC LIMIT ? OFFSET ?',[limit,offset])]);pageHeaders(res,page,limit,Number(gt?.count||0)+Number(pt?.count||0)).json({games:await decorateBlueBadgeFlags(games),packs:await decorateBlueBadgeFlags(packs),page,limit,total_games:Number(gt?.count||0),total_packs:Number(pt?.count||0)})});
app.patch('/api/admin/reviews/:id',requireOwner,async(req,res)=>{const s=['pending','approved','rejected'].includes(req.body?.status)?req.body.status:null;if(!s)return send(res,422,'INVALID_STATUS');const r=await db.get('SELECT id,user_id FROM reviews WHERE id=?',[req.params.id]);if(!r)return send(res,404,'NOT_FOUND');await db.run('UPDATE reviews SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[s,req.params.id]);if(s==='approved')await notify(r.user_id,'content','نظر شما تأیید شد','نظر شما با موفقیت منتشر شد.');await audit(req.user.id,'UPDATE_REVIEW','review',req.params.id,{status:s});res.json({ok:true})});
app.delete('/api/admin/reviews/:id',requireOwner,async(req,res)=>{const r=await db.get('SELECT id FROM reviews WHERE id=?',[req.params.id]);if(!r)return send(res,404,'NOT_FOUND');await db.run('DELETE FROM review_reports WHERE review_id=?',[req.params.id]);await db.run('DELETE FROM reviews WHERE id=?',[req.params.id]);await audit(req.user.id,'DELETE_REVIEW','review',req.params.id);res.json({ok:true})});
app.patch('/api/admin/pack-reviews/:id',requireOwner,async(req,res)=>{const s=['pending','approved','rejected'].includes(req.body?.status)?req.body.status:null;if(!s)return send(res,422,'INVALID_STATUS');const r=await db.get('SELECT id,user_id FROM pack_reviews WHERE id=?',[req.params.id]);if(!r)return send(res,404,'NOT_FOUND');await db.run('UPDATE pack_reviews SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[s,req.params.id]);if(s==='approved')await notify(r.user_id,'content','نظر شما تأیید شد','نظر شما درباره پک با موفقیت منتشر شد.');await audit(req.user.id,'UPDATE_PACK_REVIEW','pack_review',req.params.id,{status:s});res.json({ok:true})});
app.delete('/api/admin/pack-reviews/:id',requireOwner,async(req,res)=>{const r=await db.get('SELECT id FROM pack_reviews WHERE id=?',[req.params.id]);if(!r)return send(res,404,'NOT_FOUND');await db.run('DELETE FROM pack_review_reports WHERE review_id=?',[req.params.id]);await db.run('DELETE FROM pack_reviews WHERE id=?',[req.params.id]);await audit(req.user.id,'DELETE_PACK_REVIEW','pack_review',req.params.id);res.json({ok:true})});

const contentAllowed={games:['id','name','short_description','description','img','platform','console','genre','year','version','tags','pack','link','status','access_mode'],packs:['id','name','short','description','img','price','old_price','status','link'],news:['id','title','summary','content','img','published_at','status'],tutorials:['id','title','content','category','img','published_at','status','access_mode','private_url']};
const contentIdPrefix={games:'G',packs:'P',news:'N',tutorials:'T'};
async function createDraftContentForAdmin(admin,type,payload={},eventId=''){
  const table=tableFor(type);
  if(!table)return {status:422,error:'UNKNOWN_CONTENT_TYPE'};
  if(!admin||!['admin','owner'].includes(admin.role)||admin.status!=='active')return {status:403,error:'FORBIDDEN'};
  if(admin.role==='admin'&&!(await hasAdminPermission(admin.id,'content:create')))return {status:403,error:'ADMIN_PERMISSION_REQUIRED'};
  const b=payload&&typeof payload==='object'&&!Array.isArray(payload)?payload:{};
  const titleField=(type==='games'||type==='packs')?'name':'title';
  const title=clean(b[titleField]||b.name||b.title,300).trim();
  if(!title)return {status:422,error:'NAME_REQUIRED'};
  const fields=contentAllowed[type].filter(k=>k!=='id'&&k!=='status'&&b[k]!==undefined);
  const values={};
  for(const key of fields){
    const value=b[key];
    if(['price','old_price','year'].includes(key)){
      const n=Number(value);
      if(!Number.isSafeInteger(n)||(key!=='year'&&n<0)||(key==='year'&&(n<1970||n>2100)))return {status:422,error:`INVALID_${key.toUpperCase()}`};
      values[key]=n;
    }else if(['img','link'].includes(key)){
      const media=validateMediaUrl(clean(value,2000));
      if(media===null)return {status:422,error:`INVALID_${key.toUpperCase()}`};
      values[key]=media||null;
    }else{
      const limits={name:300,title:300,short:1000,short_description:2000,description:10000,summary:3000,content:15000,platform:100,console:100,genre:100,version:100,tags:500,category:100,pack:191,published_at:40};
      values[key]=clean(value,limits[key]||1000);
    }
  }
  if(type==='games'&&values.pack){
    if(!await db.get('SELECT id FROM packs WHERE id=?',[values.pack]))return {status:404,error:'PACK_NOT_FOUND'};
  }
  const id=`${contentIdPrefix[type]}-${crypto.randomUUID()}`;
  const columns=['id',...fields,'status'];
  const params=[id,...fields.map(k=>values[k]),'draft'];
  if(['games','packs','news','tutorials'].includes(type)){columns.push('created_by');params.push(admin.id)}
  let duplicateId='';
  await db.transaction(async tx=>{
    if(eventId){const prior=await tx.get('SELECT action_type,result_id FROM rubika_bot_actions WHERE message_id=?',[String(eventId)]);if(prior?.action_type==='admin_content_create'&&prior.result_id){duplicateId=String(prior.result_id);return;}}
    await tx.run(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})`,params);
    if(type==='games'&&values.pack){
      await tx.run('INSERT INTO pack_games (pack_id,game_id) VALUES (?,?) ON CONFLICT DO NOTHING',[values.pack,id]);
      const linkedPack=await tx.get('SELECT price FROM packs WHERE id=?',[values.pack]);
      if(Number(linkedPack?.price||0)>0)await tx.run("UPDATE games SET access_mode='pack' WHERE id=?",[id]);
      await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[id,values.pack]);
    }
    if(eventId)await tx.run('INSERT INTO rubika_bot_actions (message_id,action_type,result_id,result_value) VALUES (?,?,?,?) ON CONFLICT(message_id) DO NOTHING',[String(eventId),'admin_content_create',id,type]);
  });
  if(duplicateId){const existing=await db.get(`SELECT id,name,title FROM ${table} WHERE id=?`,[duplicateId]);if(!existing)return {status:404,error:'CONTENT_NOT_FOUND'};return {status:200,body:{ok:true,id:duplicateId,type,status:'draft',title:existing.name||existing.title||title,duplicate:true}};}
  await audit(admin.id,'CREATE_CONTENT_DRAFT',type,id,{title});
  return {status:201,body:{ok:true,id,type,status:'draft',title}};
}
async function updateContentDraftForAdmin(admin,type,id,payload={},eventId=''){
  const table=tableFor(type);
  if(!table)return {status:422,error:'UNKNOWN_CONTENT_TYPE'};
  if(!admin||admin.status!=='active'||!(admin.role==='owner'||(admin.role==='admin'&&await hasAdminPermission(admin.id,'content:edit'))))return {status:403,error:'ADMIN_PERMISSION_REQUIRED'};
  const cleanId=clean(id,191).trim();
  const b=payload&&typeof payload==='object'&&!Array.isArray(payload)?payload:{};
  const fields=contentAllowed[type].filter(k=>k!=='id'&&k!=='status'&&b[k]!==undefined);
  if(!fields.length)return {status:422,error:'NO_FIELDS_TO_UPDATE'};
  const values={};
  for(const key of fields){
    const value=b[key];
    if(['price','old_price','year'].includes(key)){
      const n=Number(value);
      if(!Number.isSafeInteger(n)||(key!=='year'&&n<0)||(key==='year'&&(n<1970||n>2100)))return {status:422,error:`INVALID_${key.toUpperCase()}`};
      values[key]=n;
    }else if(['img','link'].includes(key)){
      const media=validateMediaUrl(clean(value,2000));
      if(media===null)return {status:422,error:`INVALID_${key.toUpperCase()}`};
      values[key]=media||null;
    }else{
      const limits={name:300,title:300,short:1000,short_description:2000,description:10000,summary:3000,content:15000,platform:100,console:100,genre:100,version:100,tags:500,category:100,pack:191,published_at:40};
      values[key]=clean(value,limits[key]||1000);
      if(['name','title'].includes(key)&&!values[key].trim())return {status:422,error:'NAME_REQUIRED'};
    }
  }
  if(type==='games'&&values.pack){if(!await db.get('SELECT id FROM packs WHERE id=?',[values.pack]))return {status:404,error:'PACK_NOT_FOUND'};}
  const existing=await db.get(`SELECT id,name,title,status FROM ${table} WHERE id=?`,[cleanId]);
  if(!existing)return {status:404,error:'CONTENT_NOT_FOUND'};
  let duplicate=false;
  await db.transaction(async tx=>{
    if(eventId){const prior=await tx.get('SELECT action_type,result_id FROM rubika_bot_actions WHERE message_id=?',[String(eventId)]);if(prior?.action_type==='admin_content_edit'&&prior.result_id===cleanId){duplicate=true;return;}}
    const columns=[...fields,'status'];
    const params=[...fields.map(k=>values[k]),'draft',cleanId];
    await tx.run(`UPDATE ${table} SET ${columns.map(k=>`${k}=?`).join(',')},updated_at=CURRENT_TIMESTAMP WHERE id=?`,params);
    if(type==='games'&&Object.hasOwn(values,'pack')){
      if(values.pack){
        await tx.run('INSERT INTO pack_games (pack_id,game_id) VALUES (?,?) ON CONFLICT DO NOTHING',[values.pack,cleanId]);
        const linkedPack=await tx.get('SELECT price FROM packs WHERE id=?',[values.pack]);
        if(Number(linkedPack?.price||0)>0)await tx.run("UPDATE games SET access_mode='pack' WHERE id=?",[cleanId]);
        await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[cleanId,values.pack]);
      }
      const primary=await tx.get('SELECT pack_id FROM pack_games WHERE game_id=? ORDER BY pack_id LIMIT 1',[cleanId]);
      await tx.run('UPDATE games SET pack=? WHERE id=?',[values.pack||primary?.pack_id||null,cleanId]);
    }
    if(eventId)await tx.run('INSERT INTO rubika_bot_actions (message_id,action_type,result_id,result_value) VALUES (?,?,?,?) ON CONFLICT(message_id) DO NOTHING',[String(eventId),'admin_content_edit',cleanId,type]);
  });
  if(!duplicate)await audit(admin.id,'UPDATE_CONTENT_DRAFT',type,cleanId,{fields});
  const title=values.name||values.title||existing.name||existing.title||cleanId;
  return {status:200,body:{ok:true,id:cleanId,type,status:'draft',title,duplicate}};
}

async function publishDraftContentForAdmin(admin,type,id,eventId=''){
  const table=tableFor(type);
  if(!table)return {status:422,error:'UNKNOWN_CONTENT_TYPE'};
  if(!admin||!['admin','owner'].includes(admin.role)||admin.status!=='active')return {status:403,error:'FORBIDDEN'};
  if(admin.role==='admin'&&!(await hasAdminPermission(admin.id,'content:create')))return {status:403,error:'ADMIN_PERMISSION_REQUIRED'};
  const cleanId=clean(id,191).trim();
  const item=await db.get(`SELECT id,status,name,title,created_by FROM ${table} WHERE id=?`,[cleanId]);
  if(!item)return {status:404,error:'CONTENT_NOT_FOUND'};
  if(admin.role==='admin'&&item.created_by!==admin.id)return {status:403,error:'OWNER_ONLY_CONTENT_PUBLISH'};
  if(item.status==='published'){
    if(eventId){const prior=await db.get('SELECT action_type,result_id FROM rubika_bot_actions WHERE message_id=?',[String(eventId)]);if(prior?.action_type==='admin_content_publish'&&prior.result_id===cleanId)return {status:200,body:{ok:true,id:cleanId,type,status:'published',title:item.name||item.title||cleanId,duplicate:true}};}
    return {status:409,error:'ALREADY_PUBLISHED'};
  }
  let duplicate=false;
  await db.transaction(async tx=>{
    if(eventId){const prior=await tx.get('SELECT action_type,result_id FROM rubika_bot_actions WHERE message_id=?',[String(eventId)]);if(prior?.action_type==='admin_content_publish'&&prior.result_id===cleanId){duplicate=true;return;}}
    await tx.run(`UPDATE ${table} SET status='published',updated_at=CURRENT_TIMESTAMP WHERE id=?`,[cleanId]);
    if(eventId)await tx.run('INSERT INTO rubika_bot_actions (message_id,action_type,result_id,result_value) VALUES (?,?,?,?) ON CONFLICT(message_id) DO NOTHING',[String(eventId),'admin_content_publish',cleanId,type]);
  });
  if(duplicate)return {status:200,body:{ok:true,id:cleanId,type,status:'published',title:item.name||item.title||cleanId,duplicate:true}};
  await audit(admin.id,'PUBLISH_CONTENT',type,cleanId,{});
  const title=item.name||item.title||cleanId;
  await notifyAll(type==='games'?'game':type==='packs'?'pack':type==='news'?'news':'tutorial','محتوای جدید منتشر شد',`${title} منتشر شد.`).catch(()=>{});
  return {status:200,body:{ok:true,id:cleanId,type,status:'published',title}};
}
// Independent free-content catalogue. Public responses expose only published entries;
// mutations use the existing granular admin content permissions and audit trail.
function freeContentUrl(value,{allowUploadPath=false,privateDownload=false}={}){
 const v=clean(value,2000).trim();
 if(!v)return null;
 if(allowUploadPath && v.startsWith('/uploads/') && !v.includes('..') && !v.includes('\\'))return v;
 if(privateDownload){const parsed=parsePrivateDownloadUrl(v);return parsed?parsed.href:undefined;}
 try{const u=new URL(v);if(u.protocol==='https:' && !u.username && !u.password)return u.toString();}catch{}
 return undefined;
}
app.get('/api/free-content',async(req,res)=>{
 const q=clean(req.query.q,100).trim(), category=clean(req.query.category,100).trim();
 const {page,limit,offset}=pageParams(req,24,100);const where=["status='published'"];const args=[];
 if(q){where.push('(title LIKE ? OR description LIKE ? OR content LIKE ?)');args.push('%'+q+'%','%'+q+'%','%'+q+'%')}
 if(category){where.push('category=?');args.push(category)}
 const clause=where.join(' AND ');const total=Number((await db.get(`SELECT COUNT(*) count FROM free_content WHERE ${clause}`,args))?.count||0);
 const rows=await db.all(`SELECT id,title,slug,description,category,content_type,thumbnail_url,created_at,updated_at FROM free_content WHERE ${clause} ORDER BY sort_order ASC,created_at DESC LIMIT ? OFFSET ?`,[...args,limit,offset]);
 pageHeaders(res,page,limit,total).json(rows);
});
app.get('/api/free-content/:slug',async(req,res)=>{
 const key=clean(req.params.slug,191).trim();const item=await db.get("SELECT id,title,slug,description,category,content,content_type,file_url,thumbnail_url,created_at,updated_at FROM free_content WHERE status='published' AND (slug=? OR id=?) LIMIT 1",[key,key]);
 if(!item)return send(res,404,'FREE_CONTENT_NOT_FOUND');
 const {file_url,...publicItem}=item;
 res.json({...publicItem,download_url:file_url?`/api/free-content/${encodeURIComponent(item.slug)}/download`:null});
});
app.get('/api/free-content/:slug/download',requireAuth,async(req,res)=>{
 const key=clean(req.params.slug,191).trim();
 const item=await db.get("SELECT id,slug,content_type,file_url FROM free_content WHERE status='published' AND (slug=? OR id=?) LIMIT 1",[key,key]);
 if(!item||!item.file_url)return send(res,404,'FREE_CONTENT_NOT_FOUND');
 if(req.user.status!=='active')return send(res,403,'ACCOUNT_RESTRICTED');
 // The stored destination remains server-side; only the opaque internal endpoint is public.
 if(!parsePrivateDownloadUrl(item.file_url))return send(res,410,'DOWNLOAD_UNAVAILABLE');
 res.setHeader('Cache-Control','no-store, private');
 return streamPrivateDownload(item.file_url,req,res);
});
app.get('/api/admin/free-content',requireAdmin,async(req,res)=>{
 const q=clean(req.query.q,100).trim();const {page,limit,offset}=pageParams(req,50,100);const like='%'+q+'%';
 const total=Number((await db.get('SELECT COUNT(*) count FROM free_content WHERE title LIKE ? OR slug LIKE ? OR category LIKE ?',[like,like,like]))?.count||0);
 const rows=await db.all('SELECT * FROM free_content WHERE title LIKE ? OR slug LIKE ? OR category LIKE ? ORDER BY updated_at DESC LIMIT ? OFFSET ?',[like,like,like,limit,offset]);pageHeaders(res,page,limit,total).json(rows);
});
app.post('/api/admin/free-content',requireAdmin,async(req,res)=>{
 const b=req.body||{},title=clean(b.title,300).trim(),slug=clean(b.slug,191).trim().toLowerCase();
 if(!title)return send(res,422,'TITLE_REQUIRED');if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return send(res,422,'INVALID_SLUG');
 const status=['draft','published'].includes(b.status)?b.status:'draft';const contentType=['download','guide','game','pack','other'].includes(b.content_type)?b.content_type:'download';
 const fileUrl=freeContentUrl(b.file_url,{privateDownload:true});const thumb=freeContentUrl(b.thumbnail_url,{allowUploadPath:true});
 if(fileUrl===undefined||thumb===undefined)return send(res,422,'INVALID_CONTENT_URL');
 const id=clean(b.id,191).trim()||crypto.randomUUID();
 try{await db.run('INSERT INTO free_content (id,title,slug,description,category,content,content_type,file_url,thumbnail_url,status,sort_order,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[id,title,slug,clean(b.description,3000),clean(b.category,100).trim()||null,clean(b.content,20000),contentType,fileUrl,thumb,status,Math.max(0,Math.min(100000,Number.parseInt(b.sort_order,10)||0)),req.user.id]);}
 catch(e){if(/duplicate|unique/i.test(String(e?.code||e?.message)))return send(res,409,'SLUG_OR_ID_EXISTS');throw e}
 await audit(req.user.id,'CREATE_FREE_CONTENT','free_content',id,{slug,status,contentType});res.status(201).json({ok:true,id,slug,status});
});
app.patch('/api/admin/free-content/:id',requireAdmin,async(req,res)=>{
 const old=await db.get('SELECT * FROM free_content WHERE id=?',[req.params.id]);if(!old)return send(res,404,'FREE_CONTENT_NOT_FOUND');const b=req.body||{};
 const title=b.title===undefined?old.title:clean(b.title,300).trim();const slug=b.slug===undefined?old.slug:clean(b.slug,191).trim().toLowerCase();
 if(!title)return send(res,422,'TITLE_REQUIRED');if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return send(res,422,'INVALID_SLUG');
 const status=b.status===undefined?old.status:b.status;if(!['draft','published','archived'].includes(status))return send(res,422,'INVALID_STATUS');
 const contentType=b.content_type===undefined?old.content_type:b.content_type;if(!['download','guide','game','pack','other'].includes(contentType))return send(res,422,'INVALID_CONTENT_TYPE');
 const fileUrl=b.file_url===undefined?old.file_url:freeContentUrl(b.file_url,{privateDownload:true});const thumb=b.thumbnail_url===undefined?old.thumbnail_url:freeContentUrl(b.thumbnail_url,{allowUploadPath:true});if(fileUrl===undefined||thumb===undefined)return send(res,422,'INVALID_CONTENT_URL');
 try{await db.run('UPDATE free_content SET title=?,slug=?,description=?,category=?,content=?,content_type=?,file_url=?,thumbnail_url=?,status=?,sort_order=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[title,slug,b.description===undefined?old.description:clean(b.description,3000),b.category===undefined?old.category:(clean(b.category,100).trim()||null),b.content===undefined?old.content:clean(b.content,20000),contentType,fileUrl,thumb,status,b.sort_order===undefined?old.sort_order:Math.max(0,Math.min(100000,Number.parseInt(b.sort_order,10)||0)),old.id]);}
 catch(e){if(/duplicate|unique/i.test(String(e?.code||e?.message)))return send(res,409,'SLUG_EXISTS');throw e}
 await audit(req.user.id,'UPDATE_FREE_CONTENT','free_content',old.id,{slug,status});res.json({ok:true,id:old.id,slug,status});
});
app.delete('/api/admin/free-content/:id',requireAdmin,async(req,res)=>{const old=await db.get('SELECT id,slug FROM free_content WHERE id=?',[req.params.id]);if(!old)return send(res,404,'FREE_CONTENT_NOT_FOUND');await db.run('DELETE FROM free_content WHERE id=?',[old.id]);await audit(req.user.id,'DELETE_FREE_CONTENT','free_content',old.id,{slug:old.slug});res.json({ok:true,id:old.id});});

app.get('/api/admin/games/:gameId/downloads',requireAdmin,async(req,res)=>{
 if(req.user.role==='admin'&&!(await hasExplicitAdminPermission(req.user.id,'content:read')))return send(res,403,'ADMIN_PERMISSION_REQUIRED');
 const game=await db.get('SELECT id FROM games WHERE id=?',[req.params.gameId]);if(!game)return send(res,404,'GAME_NOT_FOUND');
 res.json(await db.all('SELECT id,game_id,label,private_url,status,created_at,updated_at FROM game_downloads WHERE game_id=? ORDER BY created_at DESC',[game.id]));
});
app.post('/api/admin/games/:gameId/downloads',requireAdmin,async(req,res)=>{
 const permission=String(req.body?.id||'').trim()?'content:edit':'content:create';
 if(req.user.role==='admin'&&!(await hasExplicitAdminPermission(req.user.id,permission)))return send(res,403,'ADMIN_PERMISSION_REQUIRED');
 const game=await db.get('SELECT id FROM games WHERE id=?',[req.params.gameId]);if(!game)return send(res,404,'GAME_NOT_FOUND');
 const label=clean(req.body?.label,200).trim(),rawUrl=clean(req.body?.private_url,2000).trim();const parsed=parsePrivateDownloadUrl(rawUrl);
 if(!label||!parsed)return send(res,422,'INVALID_DOWNLOAD_URL');
 const status=['active','disabled'].includes(req.body?.status)?req.body.status:'active';let id=clean(req.body?.id,191).trim();
 if(id){const old=await db.get('SELECT id FROM game_downloads WHERE id=? AND game_id=?',[id,game.id]);if(!old)return send(res,404,'DOWNLOAD_NOT_FOUND');await db.run('UPDATE game_downloads SET label=?,private_url=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND game_id=?',[label,parsed.href,status,id,game.id]);}
 else{id=crypto.randomUUID();await db.run('INSERT INTO game_downloads (id,game_id,label,private_url,status,created_by) VALUES (?,?,?,?,?,?)',[id,game.id,label,parsed.href,status,req.user.id]);}
 await audit(req.user.id,req.body?.id?'UPDATE_GAME_DOWNLOAD':'CREATE_GAME_DOWNLOAD','game',game.id,{download_id:id,status});res.status(req.body?.id?200:201).json({ok:true,id,label,status});
});
app.delete('/api/admin/games/:gameId/downloads/:downloadId',requireAdmin,async(req,res)=>{
 if(req.user.role==='admin'&&!(await hasExplicitAdminPermission(req.user.id,'content:delete')))return send(res,403,'ADMIN_PERMISSION_REQUIRED');
 const result=await db.run("UPDATE game_downloads SET status='disabled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND game_id=?",[req.params.downloadId,req.params.gameId]);
 if(Number(result?.affectedRows??result?.changes??result?.rowCount??0)!==1)return send(res,404,'DOWNLOAD_NOT_FOUND');
 await audit(req.user.id,'DISABLE_GAME_DOWNLOAD','game',req.params.gameId,{download_id:req.params.downloadId});res.json({ok:true});
});
app.get('/api/admin/content/:type',requireAdmin,async(req,res)=>{const t=tableFor(req.params.type);if(!t)return send(res,404,'UNKNOWN_CONTENT_TYPE');if(req.params.type==='packs'&&req.user.role==='admin'&&!(await hasExplicitAdminPermission(req.user.id,'content:read')))return send(res,403,'ADMIN_PERMISSION_REQUIRED');const {page,limit,offset}=pageParams(req,50,100);const order=req.params.type==='news'||req.params.type==='tutorials'?'COALESCE(published_at,created_at) DESC, created_at DESC':'created_at DESC';const total=Number((await db.get(`SELECT COUNT(*) count FROM ${t}`))?.count||0);let rows=await db.all(`SELECT * FROM ${t} ORDER BY ${order} LIMIT ? OFFSET ?`,[limit,offset]);if(req.params.type==='tutorials'&&rows.length){const ids=rows.map(x=>x.id);const links=await db.all(`SELECT tutorial_id,pack_id FROM tutorial_packs WHERE tutorial_id IN (${ids.map(()=>'?').join(',')}) ORDER BY pack_id`,ids);const map=new Map();for(const x of links){if(!map.has(x.tutorial_id))map.set(x.tutorial_id,[]);map.get(x.tutorial_id).push(x.pack_id)}rows=rows.map(x=>({...x,pack_ids:map.get(x.id)||[]}));}if(req.params.type==='games'){const ids=rows.map(g=>g.id);const links=ids.length?await db.all(`SELECT game_id,pack_id FROM pack_games WHERE game_id IN (${ids.map(()=>'?').join(',')}) ORDER BY pack_id`,ids):[];const packMap=new Map();for(const x of links){if(!packMap.has(x.game_id))packMap.set(x.game_id,[]);packMap.get(x.game_id).push(x.pack_id)}rows=rows.map(g=>({...g,pack:g.pack||packMap.get(g.id)?.[0]||null,pack_ids:packMap.get(g.id)||[]}))}pageHeaders(res,page,limit,total).json(rows)});
app.post('/api/admin/content/:type',requireAdmin,async(req,res)=>{
  const type=req.params.type,t=tableFor(type);if(!t)return send(res,404,'UNKNOWN_CONTENT_TYPE');
  const b={...(req.body||{})};
  if(type==='packs'&&req.user.role==='admin'){const permission=String(b.id||'').trim()?'content:edit':'content:create';if(!(await hasExplicitAdminPermission(req.user.id,permission)))return send(res,403,'ADMIN_PERMISSION_REQUIRED');}
  if(req.user.role==='admin'&&String(b.id||'').trim()&&!(await hasAdminPermission(req.user.id,'content:edit')))return send(res,403,'OWNER_ONLY_CONTENT_EDITS');
  if(b.desc!==undefined&&b.description===undefined)b.description=b.desc;
  if(b.old!==undefined&&b.old_price===undefined)b.old_price=Number(String(b.old).replace(/[^0-9]/g,''))||0;
  const titleField=(type==='games'||type==='packs')?'name':'title';
  const title=clean(b[titleField]||b.name||b.title,300).trim();
  if(!title)return send(res,422,'NAME_REQUIRED');
  if(type==='games'&&b.pack_id!==undefined&&b.pack===undefined)b.pack=b.pack_id;
  const suppliedId=clean(b.id,120).trim();
  if(b.status!==undefined&&!(type==='packs'?['draft','published','disabled'].includes(String(b.status)):['draft','published'].includes(String(b.status))))return send(res,422,'INVALID_CONTENT_STATUS');
  if(type==='tutorials'&&b.access_mode!==undefined&&!['public','pack'].includes(String(b.access_mode)))return send(res,422,'INVALID_TUTORIAL_ACCESS_MODE');
  if(type==='tutorials'&&b.private_url!==undefined){const raw=String(b.private_url||'').trim();if(!raw)b.private_url=null;else{const parsed=parsePrivateDownloadUrl(raw);if(!parsed)return send(res,422,'INVALID_PRIVATE_TUTORIAL_URL');b.private_url=parsed.href;}}
  if(type==='games'&&b.access_mode!==undefined&&!['public','pack'].includes(String(b.access_mode)))return send(res,422,'INVALID_GAME_ACCESS_MODE');
  const tutorialPackIds=type==='tutorials'&&Array.isArray(b.pack_ids)?[...new Set(b.pack_ids.map(x=>clean(x,191).trim()).filter(Boolean))]:null;
  const gamePackIds=type==='games'&&Array.isArray(b.pack_ids)?[...new Set(b.pack_ids.map(x=>clean(x,191).trim()).filter(Boolean))]:null;
  if(gamePackIds!==null&&gamePackIds.length>100)return send(res,422,'TOO_MANY_PACKS');
  if(gamePackIds!==null){for(const pid of gamePackIds)if(!await db.get('SELECT id FROM packs WHERE id=?',[pid]))return send(res,404,'PACK_NOT_FOUND');b.pack=gamePackIds[0]||null;}
  if(type==='tutorials'&&b.access_mode==='pack'&&tutorialPackIds!==null&&!tutorialPackIds.length)return send(res,422,'PACK_REQUIRED_FOR_RESTRICTED_TUTORIAL');
  if(type==='tutorials'&&b.access_mode==='pack'&&tutorialPackIds===null){const current=suppliedId?await db.get('SELECT COUNT(*) count FROM tutorial_packs WHERE tutorial_id=?',[suppliedId]):null;if(!Number(current?.count||0))return send(res,422,'PACK_REQUIRED_FOR_RESTRICTED_TUTORIAL');}
  if(type==='games'&&b.year!==undefined&&b.year!==null&&b.year!==''&&(!Number.isInteger(Number(b.year))||Number(b.year)<1970||Number(b.year)>2100))return send(res,422,'INVALID_GAME_YEAR');
  for(const key of ['price','old_price'])if(type==='packs'&&b[key]!==undefined&&(!Number.isSafeInteger(Number(b[key]))||Number(b[key])<0))return send(res,422,'INVALID_PACK_PRICE');
  const packId=type==='games'&&gamePackIds===null&&b.pack!==undefined?(String(b.pack||'').trim()||null):undefined;
  if(type==='games'&&packId&&!await db.get('SELECT id FROM packs WHERE id=?',[packId]))return send(res,404,'PACK_NOT_FOUND');
  const finalColumns=contentAllowed[type].filter(k=>k!=='id'&&b[k]!==undefined);
  let id,item,created=false;
  try{
    const operation=await db.transaction(async tx=>{
      if(type==='games'&&packId&&!await tx.get('SELECT id FROM packs WHERE id=?',[packId]))return {error:'PACK_NOT_FOUND',status:404};
      // Validate every tutorial-pack reference before inserting or updating the tutorial row.
      // Returning an error from a transaction callback commits unless it throws, so no writes
      // may occur before this validation branch.
      if(type==='tutorials'&&tutorialPackIds!==null){for(const pid of tutorialPackIds){if(!await tx.get('SELECT id FROM packs WHERE id=?',[pid]))return {error:'PACK_NOT_FOUND',status:404};}}
      let contentId=suppliedId;
      if(contentId){
        const existing=await tx.get(`SELECT id FROM ${t} WHERE id=?`,[contentId]);
        if(!existing)return {error:'CONTENT_NOT_FOUND',status:404};
        const updateCols=finalColumns.filter(k=>k!=='id');
        if(!updateCols.length&&!(type==='games'&&packId!==undefined))return {error:'NO_FIELDS_TO_UPDATE',status:422};
        if(updateCols.length)await tx.run(`UPDATE ${t} SET ${updateCols.map(k=>`${k}=?`).join(', ')}, updated_at=CURRENT_TIMESTAMP WHERE id=?`,[...updateCols.map(k=>b[k]),contentId]);
      }else{
        contentId=`${contentIdPrefix[type]}-${crypto.randomUUID()}`;
        const insertCols=['id',...finalColumns];
        const vals=[contentId,...finalColumns.map(k=>b[k])];
        await tx.run(`INSERT INTO ${t} (${insertCols.join(',')}) VALUES (${insertCols.map(()=>'?').join(',')})`,vals);
      }
      if(type==='tutorials'&&tutorialPackIds!==null){
        const previousTutorialPacks=await tx.all('SELECT pack_id FROM tutorial_packs WHERE tutorial_id=?',[contentId]);
        for(const oldLink of previousTutorialPacks)await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'tutorial',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[contentId,oldLink.pack_id]);
        await tx.run('DELETE FROM tutorial_packs WHERE tutorial_id=?',[contentId]);
        for(const pid of tutorialPackIds){
          await tx.run('INSERT INTO tutorial_packs (pack_id,tutorial_id) VALUES (?,?) ON CONFLICT DO NOTHING',[pid,contentId]);
          await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'tutorial',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[contentId,pid]);
        }
      }
      if(type==='games'&&gamePackIds!==null){
        // Preserve existing many-to-many memberships by syncing only after snapshotting entitlements.
        const previousLinks=await tx.all('SELECT pg.pack_id,p.price FROM pack_games pg LEFT JOIN packs p ON p.id=pg.pack_id WHERE pg.game_id=?',[contentId]);
        let hadPaidLink=previousLinks.some(x=>Number(x.price||0)>0);
        for(const oldLink of previousLinks)await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[contentId,oldLink.pack_id]);
        await tx.run('DELETE FROM pack_games WHERE game_id=?',[contentId]);
        let hasPaidLink=false;
        for(const pid of gamePackIds){
          await tx.run('INSERT INTO pack_games (pack_id,game_id) VALUES (?,?) ON CONFLICT DO NOTHING',[pid,contentId]);
          const targetPack=await tx.get('SELECT price FROM packs WHERE id=?',[pid]);
          if(Number(targetPack?.price||0)>0)hasPaidLink=true;
          await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[contentId,pid]);
        }
        const accessMode= b.access_mode===undefined?null:String(b.access_mode);
        const preservePackLock=hasPaidLink||(!gamePackIds.length&&hadPaidLink);
        await tx.run("UPDATE games SET pack=?,access_mode=COALESCE(?,CASE WHEN ? THEN 'pack' ELSE access_mode END),updated_at=CURRENT_TIMESTAMP WHERE id=?",[gamePackIds[0]||null,accessMode,preservePackLock?1:0,contentId]);
      }else if(type==='games'&&packId!==undefined){
        // Legacy clients may still send a single pack ID; add the relation without dropping others.
        if(packId){
          await tx.run('INSERT INTO pack_games (pack_id,game_id) VALUES (?,?) ON CONFLICT DO NOTHING',[packId,contentId]);
          const targetPack=await tx.get('SELECT price FROM packs WHERE id=?',[packId]);
          await tx.run("UPDATE games SET pack=?,access_mode=CASE WHEN ? THEN 'pack' ELSE access_mode END WHERE id=?",[packId,Number(targetPack?.price||0)>0?1:0,contentId]);
          await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[contentId,packId]);
        }else await tx.run('UPDATE games SET pack=NULL WHERE id=?',[contentId]);
      }
      const saved=await tx.get(`SELECT * FROM ${t} WHERE id=?`,[contentId]);
      return {id:contentId,item:saved,created:!suppliedId};
    });
    if(operation.error)return send(res,operation.status,operation.error);
    ({id,item,created}=operation);
  }catch(error){
    if(String(error?.message||'').includes('UNIQUE'))return send(res,409,'CONTENT_CONFLICT');
    throw error;
  }
  await audit(req.user.id,created?'CREATE_CONTENT':'UPDATE_CONTENT',type,id,{title});
  if(created&&item.status==='published')await notifyAll(type==='games'?'game':type==='packs'?'pack':type==='news'?'news':'tutorial','محتوای جدید منتشر شد',`${title} منتشر شد.`).catch(()=>{});
  res.status(created?201:200).json({ok:true,created,id,item});
});
async function deleteContentForAdmin(admin,type,id,options={}){
  const table=tableFor(type);
  if(!table)return {status:422,error:'UNKNOWN_CONTENT_TYPE'};
  if(!admin||admin.status!=='active'||(admin.role!=='owner'&&!(options.allowAdminPermission===true&&admin.role==='admin'&&await hasAdminPermission(admin.id,'content:delete'))))return {status:403,error:'OWNER_ONLY'};
  const cleanId=clean(id,191).trim();
  const eventId=String(options.eventId||'');
  if(eventId){const prior=await db.get('SELECT action_type,result_id,result_value FROM rubika_bot_actions WHERE message_id=?',[eventId]);if(prior?.action_type==='admin_content_delete'&&prior.result_id===cleanId)return {status:200,body:{ok:true,id:cleanId,type,title:cleanId,deleted:true,duplicate:true}};}
  let item=await db.get(`SELECT id,name,title FROM ${table} WHERE id=?`,[cleanId]);
  if(!item)return {status:404,error:'CONTENT_NOT_FOUND'};
  let duplicate=false,operationError='';
  await db.transaction(async tx=>{
    if(eventId){const prior=await tx.get('SELECT action_type,result_id FROM rubika_bot_actions WHERE message_id=?',[eventId]);if(prior?.action_type==='admin_content_delete'&&prior.result_id===cleanId){duplicate=true;return;}}
    if(options.confirmTokenHash){
      const confirmation=await tx.get('SELECT token_hash FROM rubika_bot_delete_confirmations WHERE token_hash=? AND chat_id=? AND sender_id=? AND content_type=? AND content_id=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP',[options.confirmTokenHash,String(options.chatId),String(options.senderId),type,cleanId]);
      if(!confirmation){operationError='INVALID_OR_EXPIRED_CONFIRMATION';return;}
      const claimed=await tx.run('UPDATE rubika_bot_delete_confirmations SET used_at=CURRENT_TIMESTAMP WHERE token_hash=? AND chat_id=? AND sender_id=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP',[options.confirmTokenHash,String(options.chatId),String(options.senderId)]);
      const n=Number(claimed?.affectedRows??claimed?.changes??claimed?.rowCount??0);
      if(n!==1){operationError='INVALID_OR_EXPIRED_CONFIRMATION';return;}
    }
    if(type==='games'){
      await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',pg.game_id,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po JOIN pack_games pg ON pg.pack_id=po.pack_id WHERE pg.game_id=? ON CONFLICT DO NOTHING",[cleanId]);
      await tx.run('DELETE FROM review_reports WHERE review_id IN (SELECT id FROM reviews WHERE game_id=?)',[cleanId]);
      await tx.run('DELETE FROM reviews WHERE game_id=?',[cleanId]);
      await tx.run('DELETE FROM favorites WHERE game_id=?',[cleanId]);
      await tx.run('DELETE FROM ratings WHERE game_id=?',[cleanId]);
      await tx.run('DELETE FROM recently_viewed WHERE game_id=?',[cleanId]);
      await tx.run('DELETE FROM broken_links WHERE game_id=?',[cleanId]);
      await tx.run('DELETE FROM pack_games WHERE game_id=?',[cleanId]);
    }
    if(type==='tutorials'){
      await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'tutorial',tp.tutorial_id,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po JOIN tutorial_packs tp ON tp.pack_id=po.pack_id WHERE tp.tutorial_id=? ON CONFLICT DO NOTHING",[cleanId]);
      await tx.run('DELETE FROM tutorial_packs WHERE tutorial_id=?',[cleanId]);
    }
    if(type==='packs'){
      // A purchased pack is archived, not physically removed: payment/ownership
      // records and the pack metadata remain available for account history.
      await tx.run("UPDATE packs SET status='deleted',updated_at=CURRENT_TIMESTAMP WHERE id=?",[cleanId]);
      return;
    }
    if(type==='tutorials')await tx.run('DELETE FROM tutorial_packs WHERE tutorial_id=?',[cleanId]);
    await tx.run(`DELETE FROM ${table} WHERE id=?`,[cleanId]);
    if(eventId)await tx.run('INSERT INTO rubika_bot_actions (message_id,action_type,result_id,result_value) VALUES (?,?,?,?) ON CONFLICT(message_id) DO NOTHING',[eventId,'admin_content_delete',cleanId,type]);
  });
  if(operationError)return {status:403,error:operationError};
  if(!duplicate)await audit(admin.id,'DELETE_CONTENT',type,cleanId,{});
  return {status:200,body:{ok:true,id:cleanId,type,title:item.name||item.title||cleanId,deleted:true,duplicate}};
}
app.delete('/api/admin/content/:type/:id',requireAdmin,async(req,res)=>{if(req.params.type==='packs'&&req.user.role==='admin'&&!(await hasExplicitAdminPermission(req.user.id,'content:delete')))return send(res,403,'ADMIN_PERMISSION_REQUIRED');const result=await deleteContentForAdmin(req.user,req.params.type,req.params.id,{allowAdminPermission:true});if(result.error)return send(res,result.status,result.error);res.status(result.status).json(result.body)});
app.post('/api/admin/packs/:id/games',requireAdmin,async(req,res)=>{
  if(req.user.role==='admin'&&!(await hasExplicitAdminPermission(req.user.id,'content:edit')))return send(res,403,'ADMIN_PERMISSION_REQUIRED');
  const packId=req.params.id;if(!await db.get('SELECT id FROM packs WHERE id=?',[packId]))return send(res,404,'PACK_NOT_FOUND');
  const requested=Array.isArray(req.body?.game_ids)?req.body.game_ids.map(x=>clean(x,120)).filter(Boolean):[];
  const ids=[];for(const gid of requested){if(await db.get('SELECT id FROM games WHERE id=?',[gid]))ids.push(gid)}
  await db.transaction(async tx=>{
    const pack=await tx.get('SELECT price FROM packs WHERE id=?',[packId]);
    const previous=await tx.all('SELECT game_id FROM pack_games WHERE pack_id=?',[packId]);
    for(const row of previous){if(!ids.includes(row.game_id)){
      await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[row.game_id,packId]);
      if(Number(pack?.price||0)>0)await tx.run("UPDATE games SET access_mode='pack',updated_at=CURRENT_TIMESTAMP WHERE id=?",[row.game_id]);
      await tx.run('UPDATE games SET pack=(SELECT pg2.pack_id FROM pack_games pg2 WHERE pg2.game_id=? AND pg2.pack_id<>? ORDER BY pg2.pack_id LIMIT 1),updated_at=CURRENT_TIMESTAMP WHERE id=? AND pack=?',[row.game_id,packId,row.game_id,packId]);
    }}
    await tx.run('DELETE FROM pack_games WHERE pack_id=?',[packId]);
    for(const gid of ids){
      await tx.run('INSERT INTO pack_games (pack_id,game_id) VALUES (?,?) ON CONFLICT DO NOTHING',[packId,gid]);
      await tx.run("UPDATE games SET pack=COALESCE(pack,?),access_mode=CASE WHEN ? THEN 'pack' ELSE access_mode END,updated_at=CURRENT_TIMESTAMP WHERE id=?",[packId,Number(pack?.price||0)>0?1:0,gid]);
      await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',?,po.pack_id,po.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po.pack_id=? ON CONFLICT DO NOTHING",[gid,packId]);
    }
  });
  await audit(req.user.id,'SET_PACK_GAMES','pack',packId,{count:ids.length});res.json({ok:true,count:ids.length});
});
app.get('/api/admin/audit',requireOwner,async(req,res)=>{const {page,limit,offset}=pageParams(req,50,100);const total=Number((await db.get('SELECT COUNT(*) count FROM audit_logs'))?.count||0);const rows=await db.all('SELECT a.*,u.username FROM audit_logs a LEFT JOIN users u ON u.id=a.admin_user_id ORDER BY a.created_at DESC LIMIT ? OFFSET ?',[limit,offset]);pageHeaders(res,page,limit,total).json(await decorateBlueBadgeFlags(rows.map(r=>({...r,user_id:r.admin_user_id}))))});
app.get('/api/admin/status',requireOwner,async(req,res)=>res.json(await db.all('SELECT * FROM site_status ORDER BY `key`')));
app.patch('/api/admin/status/:key',requireOwner,async(req,res)=>{const status=['operational','degraded','maintenance','down'].includes(req.body?.status)?req.body.status:null;if(!status)return send(res,422,'INVALID_STATUS');await db.run('INSERT INTO site_status (`key`,status,message) VALUES (?,?,?) ON CONFLICT(`key`) DO UPDATE SET status=EXCLUDED.status,message=EXCLUDED.message,updated_at=CURRENT_TIMESTAMP',[req.params.key,status,clean(req.body?.message,500)]);await audit(req.user.id,'UPDATE_STATUS','site_status',req.params.key,{status});res.json({ok:true})});

// Club account read surfaces (Stage 297). XP/Coins are not awarded by ordinary activity.
app.get('/api/club/incentives',requireAuth,async(_req,res)=>{
 const rows=await db.all("SELECT p.id,p.title,p.description,p.start_mode,p.verification_mode,p.request_mode,p.issuance_mode,p.reward_type,p.reward_description,p.starts_at,p.ends_at,p.participant_limit,p.participant_count,p.reward_limit,p.reward_count,p.criteria_json,COALESCE(m.optimized_webp,m.path) image_url,CASE WHEN p.starts_at IS NOT NULL AND p.starts_at>CURRENT_TIMESTAMP THEN 'upcoming' WHEN p.ends_at IS NOT NULL AND p.ends_at<CURRENT_TIMESTAMP THEN 'ended' WHEN (p.participant_limit IS NOT NULL AND p.participant_count>=p.participant_limit) OR (p.reward_limit IS NOT NULL AND p.reward_count>=p.reward_limit) THEN 'full' ELSE 'active' END phase FROM incentive_plans p LEFT JOIN images m ON m.id=p.image_id WHERE p.status='active' ORDER BY CASE WHEN p.starts_at IS NOT NULL AND p.starts_at>CURRENT_TIMESTAMP THEN 0 WHEN p.ends_at IS NOT NULL AND p.ends_at<CURRENT_TIMESTAMP THEN 2 ELSE 1 END,p.starts_at ASC,p.created_at DESC LIMIT 100");
 res.json({ok:true,plans:rows.map(({criteria_json,...p})=>({...p,criteria:validateIncentiveCriteria(JSON.parse(criteria_json||'{}'))||{},participant_count:Number(p.participant_count||0),participant_limit:p.participant_limit===null?null:Number(p.participant_limit),reward_count:Number(p.reward_count||0),reward_limit:p.reward_limit===null?null:Number(p.reward_limit),can_join:p.phase==='active'&&p.start_mode!=='automatic'}))});
});
app.get('/api/club/summary',requireAuth,async(req,res)=>{
 const profile=await db.get('SELECT xp_balance,current_level,blue_badge_awarded_at FROM club_profiles WHERE user_id=?',[req.user.id]);
 const [wallet,xpHistory,coinHistory,achievements,plans,levelRule,currentLevelRule,families,currentFamily]=await Promise.all([
  db.get('SELECT balance FROM club_coin_wallets WHERE user_id=?',[req.user.id]),
  db.all('SELECT amount,source_type,source_id,note,created_at FROM club_xp_ledger WHERE user_id=? ORDER BY created_at DESC LIMIT 10',[req.user.id]),
  db.all('SELECT amount,balance_after,transaction_type,source_type,source_id,note,created_at FROM club_coin_ledger WHERE user_id=? ORDER BY created_at DESC LIMIT 10',[req.user.id]),
  db.all('SELECT a.code,a.name,a.description,ua.created_at FROM user_achievements ua JOIN achievements a ON a.id=ua.achievement_id WHERE ua.user_id=? ORDER BY ua.created_at DESC LIMIT 20',[req.user.id]),
  db.all("SELECT p.id,p.title,p.description,p.reward_type,p.reward_description,p.starts_at,p.ends_at,p.participant_limit,p.participant_count,p.reward_limit,p.reward_count,COALESCE(m.optimized_webp,m.path) image_url FROM incentive_plans p LEFT JOIN images m ON m.id=p.image_id WHERE p.status='active' AND (p.starts_at IS NULL OR p.starts_at<=CURRENT_TIMESTAMP) AND (p.ends_at IS NULL OR p.ends_at>=CURRENT_TIMESTAMP) AND (p.reward_limit IS NULL OR p.reward_count<p.reward_limit) ORDER BY p.created_at DESC LIMIT 20"),
  db.get('SELECT xp_required,title FROM club_level_rules WHERE level=? AND is_active=1',[Number(profile?.current_level||1)+1]),
  db.get('SELECT xp_required,title FROM club_level_rules WHERE level=? AND is_active=1',[Number(profile?.current_level||1)]),
  db.all('SELECT family_key,display_name,start_level,end_level,reference_image_url FROM club_badge_families WHERE is_active=1 ORDER BY start_level'),
  db.get('SELECT family_key,display_name,start_level,end_level,reference_image_url FROM club_badge_families WHERE is_active=1 AND start_level<=? AND end_level>=? ORDER BY start_level DESC LIMIT 1',[Number(profile?.current_level||1),Number(profile?.current_level||1)])
 ]);
 const xpBalance=Number(profile?.xp_balance||0),currentLevel=Number(profile?.current_level||1);
 const currentLevelXp=currentLevelRule?Number(currentLevelRule.xp_required):null,nextLevelXp=levelRule?Number(levelRule.xp_required):null;
 const levelProgress=currentLevelRule?(levelRule?Math.max(0,Math.min(100,((xpBalance-currentLevelXp)/Math.max(1,nextLevelXp-currentLevelXp))*100)):100):null;
 res.json({ok:true,club:{xp:xpBalance,level:currentLevel,coins:Number(wallet?.balance||0),blue_badge_awarded_at:profile?.blue_badge_awarded_at||null,level_title:currentLevelRule?.title||null,current_level_xp:currentLevelXp,next_level_xp:nextLevelXp,xp_to_next_level:nextLevelXp===null?null:Math.max(0,nextLevelXp-xpBalance),level_progress_percent:levelProgress,next_level_title:levelRule?.title||null,badge_family:currentFamily||null,badge_families:families},xp_history:xpHistory,coin_history:coinHistory,achievements,active_incentive_plans:plans});
});
app.get('/api/club/ledger',requireAuth,async(req,res)=>{
 const type=String(req.query.type||'xp');if(!['xp','coins'].includes(type))return send(res,422,'INVALID_CLUB_LEDGER_TYPE');
 const {page,limit,offset}=pageParams(req,20,100),table=type==='xp'?'club_xp_ledger':'club_coin_ledger';
 const total=Number((await db.get(`SELECT COUNT(*) count FROM ${table} WHERE user_id=?`,[req.user.id]))?.count||0);
 const columns=type==='xp'?'id,amount,source_type,source_id,note,created_at':'id,amount,balance_after,transaction_type,source_type,source_id,note,created_at';
 const items=await db.all(`SELECT ${columns} FROM ${table} WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,[req.user.id,limit,offset]);
 pageHeaders(res,page,limit,total).json({ok:true,type,page,limit,total,pages:Math.max(1,Math.ceil(total/limit)),items});
});
app.get('/api/club/blue-badge-history',requireAuth,async(req,res)=>{
 const rows=await db.all("SELECT id,event_type,from_status,to_status,note,created_at FROM blue_badge_events WHERE user_id=? AND event_type='club_level_50_auto_granted' ORDER BY created_at DESC,id DESC LIMIT 50",[req.user.id]);
 res.json({ok:true,events:rows});
});
app.get('/api/club/level-history',requireAuth,async(req,res)=>{
 const {page,limit,offset}=pageParams(req,20,100),total=Number((await db.get('SELECT COUNT(*) count FROM club_level_history WHERE user_id=?',[req.user.id]))?.count||0);
 const items=await db.all('SELECT id,previous_level,new_level,xp_balance,source_type,source_id,actor_id,note,created_at FROM club_level_history WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?',[req.user.id,limit,offset]);
 pageHeaders(res,page,limit,total).json({ok:true,page,limit,total,pages:Math.max(1,Math.ceil(total/limit)),items});
});
app.get('/api/club/store',requireAuth,async(_req,res)=>{
 const rows=await db.all("SELECT s.id,s.item_type,s.catalog_id,s.coin_price,s.inventory,s.purchase_limit,s.delivery_mode,s.starts_at,s.ends_at,p.name item_name,p.img item_image,p.short item_description FROM club_store_items s JOIN packs p ON s.item_type='pack' AND p.id=s.catalog_id WHERE s.status='active' AND p.status='published' AND (s.starts_at IS NULL OR s.starts_at<=CURRENT_TIMESTAMP) AND (s.ends_at IS NULL OR s.ends_at>=CURRENT_TIMESTAMP) ORDER BY s.created_at DESC LIMIT 100");
 res.json({ok:true,items:rows.map(x=>({...x,coin_price:Number(x.coin_price),inventory:x.inventory===null?null:Number(x.inventory)}))});
});
app.get('/api/admin/club/levels',requireOwner,async(_req,res)=>res.json({ok:true,rules:await db.all('SELECT level,xp_required,title,is_active FROM club_level_rules ORDER BY level')}));
app.put('/api/admin/club/levels',requireOwner,async(req,res)=>{
 const rules=req.body?.rules;if(!Array.isArray(rules)||rules.length!==50)return send(res,422,'EXACTLY_50_LEVEL_RULES_REQUIRED');
 const normalized=[];let previous=-1;
 for(let i=0;i<50;i++){const row=rules[i],level=Number(row?.level),xp=Number(row?.xp_required),title=clean(row?.title,120).trim();if(level!==i+1||!Number.isSafeInteger(xp)||xp<0||xp<=previous)return send(res,422,'INVALID_LEVEL_RULE_SEQUENCE');previous=xp;normalized.push({level,xp,title:title||null,is_active:row?.is_active===false?0:1});}
 await db.transaction(async tx=>{
  await tx.run('DELETE FROM club_level_rules');
  for(const row of normalized)await tx.run('INSERT INTO club_level_rules (level,xp_required,title,is_active) VALUES (?,?,?,?)',[row.level,row.xp,row.title,row.is_active]);
  const profilesToRecalculate=await tx.all('SELECT user_id,current_level,xp_balance FROM club_profiles');
  for(const profile of profilesToRecalculate){const previousLevel=Number(profile.current_level||1),rule=await tx.get('SELECT MAX(level) level FROM club_level_rules WHERE is_active=1 AND xp_required<=?',[Number(profile.xp_balance||0)]),newLevel=Number(rule?.level||1);if(previousLevel!==newLevel){await tx.run('UPDATE club_profiles SET current_level=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?',[newLevel,profile.user_id]);const historyId=crypto.randomUUID(),key=`rules:${profile.user_id}:${previousLevel}:${newLevel}:${Date.now()}:${crypto.randomUUID()}`;await tx.run('INSERT INTO club_level_history (id,user_id,previous_level,new_level,xp_balance,source_type,source_id,idempotency_key,actor_id,note) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING',[historyId,profile.user_id,previousLevel,newLevel,Number(profile.xp_balance||0),'level_rules_recalculation','club_level_rules',key,req.user.id,'Level recalculated after owner updated Club level rules']);}}
  const newlyEligible=await tx.all('SELECT user_id FROM club_profiles WHERE current_level>=50 OR blue_badge_awarded_at IS NOT NULL');
  for(const profile of newlyEligible)await ensureClubLevel50BadgeTx(tx,profile.user_id,{actorId:req.user.id});
 });
 await audit(req.user.id,'UPDATE_CLUB_LEVEL_RULES','club_level_rules','all',{count:50,recalculated_existing_profiles:true});res.json({ok:true,count:50,recalculated_existing_profiles:true});
});
app.get('/api/admin/club/badge-families',requireOwner,async(_req,res)=>res.json({ok:true,families:await db.all('SELECT * FROM club_badge_families ORDER BY start_level,family_key')}));
app.put('/api/admin/club/badge-families/:key',requireOwner,async(req,res)=>{
 const key=clean(req.params.key,40),allowed=['newcomer','active','elite','professional','legendary'];if(!allowed.includes(key))return send(res,404,'UNKNOWN_BADGE_FAMILY');
 const start=Number(req.body?.start_level),end=Number(req.body?.end_level),name=clean(req.body?.display_name,120).trim();
 if(!name||!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>50||end<start||end-start>9)return send(res,422,'INVALID_BADGE_FAMILY_RANGE');
 const url=req.body?.reference_image_url==null?null:clean(req.body.reference_image_url,2000).trim();if(url){try{const parsed=new URL(url);if(!['https:'].includes(parsed.protocol))return send(res,422,'INVALID_BADGE_REFERENCE_URL')}catch{return send(res,422,'INVALID_BADGE_REFERENCE_URL')}}
 await db.run('UPDATE club_badge_families SET display_name=?,start_level=?,end_level=?,reference_image_url=?,is_active=1 WHERE family_key=?',[name,start,end,url,key]);await audit(req.user.id,'UPDATE_CLUB_BADGE_FAMILY','club_badge_family',key,{start_level:start,end_level:end});res.json({ok:true,key});
});
app.get('/api/admin/club/store-catalogue',requireOwner,async(_req,res)=>{
 const [packs]=await Promise.all([db.all("SELECT id,name,img,short,price,status FROM packs WHERE status='published' ORDER BY name LIMIT 500")]);res.json({ok:true,packs});
});
app.get('/api/admin/club/store-items',requireOwner,async(_req,res)=>res.json({ok:true,items:await db.all('SELECT s.*,p.name item_name,p.status pack_status FROM club_store_items s LEFT JOIN packs p ON p.id=s.catalog_id ORDER BY s.created_at DESC LIMIT 300')}));
const CLUB_STORE_ORDER_TRANSITIONS=Object.freeze({pending:['preparing','in_delivery','delivered','rejected','cancelled','refunded'],preparing:['in_delivery','delivered','rejected','cancelled','refunded'],in_delivery:['delivered','rejected','cancelled','refunded'],delivered:['refunded'],rejected:[],cancelled:[],refunded:[]});
async function requireClubOrderAccess(req,res,next){if(req.user?.role==='owner')return next();if(req.user?.role!=='admin'||req.user.status!=='active')return send(res,403,'ADMIN_PERMISSION_REQUIRED');const [read,review,deliver]=await Promise.all(['club:orders:read','club:orders:review','club:orders:deliver'].map(permission=>hasAdminPermission(req.user.id,permission)));if(!read&&!review&&!deliver)return send(res,403,'ADMIN_PERMISSION_REQUIRED');req.clubOrderPermissions={read,review,deliver};next();}
app.get('/api/admin/club/orders',requireAuth,requireClubOrderAccess,async(req,res)=>{
 const orders=await decorateBlueBadgeFlags(await db.all('SELECT o.id,o.user_id,o.item_name_snapshot,o.coin_price,o.status,o.delivery_mode,o.created_at,o.updated_at,u.username FROM club_store_orders o LEFT JOIN users u ON u.id=o.user_id ORDER BY o.created_at DESC LIMIT 300'));
 const ids=orders.map(order=>order.id),placeholders=ids.map(()=>'?').join(',');
 const events=ids.length?await db.all('SELECT e.*,u.username actor_username FROM club_store_order_events e LEFT JOIN users u ON u.id=e.actor_user_id WHERE e.order_id IN ('+placeholders+') ORDER BY e.created_at ASC',ids):[];
 const eventMap=new Map();for(const event of events){if(!eventMap.has(event.order_id))eventMap.set(event.order_id,[]);eventMap.get(event.order_id).push(event)}
 const permissions=req.user.role==='owner'?{read:true,review:true,deliver:true}:req.clubOrderPermissions||{};
 res.json({ok:true,orders:orders.map(order=>({...order,event_history:eventMap.get(order.id)||[],allowed_transitions:(CLUB_STORE_ORDER_TRANSITIONS[order.status]||[]).filter(status=>req.user.role==='owner'||(permissions.review&&['preparing','in_delivery'].includes(status))||(permissions.deliver&&status==='delivered'))}))});
});
app.post('/api/admin/club/store-items',requireOwner,async(req,res)=>{
 const type=clean(req.body?.item_type,40),catalogId=clean(req.body?.catalog_id,191),price=Number(req.body?.coin_price),inventory=req.body?.inventory==null||req.body?.inventory===''?null:Number(req.body.inventory),limit=req.body?.purchase_limit==null||req.body?.purchase_limit===''?null:Number(req.body.purchase_limit),mode=req.body?.delivery_mode;
 const startsAt=parseOptionalIsoDate(req.body?.starts_at??null),endsAt=parseOptionalIsoDate(req.body?.ends_at??null);
 if(type!=='pack'||!catalogId||!Number.isSafeInteger(price)||price<1||price>1000000000||!(inventory===null||(Number.isSafeInteger(inventory)&&inventory>=0))||!(limit===null||(Number.isSafeInteger(limit)&&limit>=1))||!['manual','automatic'].includes(mode)||startsAt===false||endsAt===false||(startsAt&&endsAt&&new Date(endsAt)<=new Date(startsAt)))return send(res,422,'INVALID_CLUB_STORE_ITEM');
 const pack=await db.get("SELECT id,name FROM packs WHERE id=? AND status='published'",[catalogId]);if(!pack)return send(res,422,'CATALOGUE_ITEM_NOT_PUBLISHED');
 const id=crypto.randomUUID();try{await db.run("INSERT INTO club_store_items (id,item_type,catalog_id,coin_price,inventory,purchase_limit,delivery_mode,starts_at,ends_at,status,created_by) VALUES (?,?,?,?,?,?,?,?,?,'draft',?)",[id,type,catalogId,price,inventory,limit,mode,startsAt,endsAt,req.user.id]);}catch(error){if(/duplicate|unique|ER_DUP_ENTRY/i.test(String(error?.message||'')))return send(res,409,'CLUB_STORE_ITEM_EXISTS');throw error;}
 await audit(req.user.id,'CREATE_CLUB_STORE_ITEM','club_store_item',id,{catalog_id:catalogId,coin_price:price,starts_at:startsAt,ends_at:endsAt});res.status(201).json({ok:true,id,status:'draft',item_name:pack.name});
});
app.patch('/api/admin/club/store-items/:id',requireOwner,async(req,res)=>{
 const item=await db.get('SELECT * FROM club_store_items WHERE id=?',[clean(req.params.id,191)]);if(!item)return send(res,404,'CLUB_STORE_ITEM_NOT_FOUND');
 const body=req.body&&typeof req.body==='object'&&!Array.isArray(req.body)?req.body:{};const has=key=>Object.prototype.hasOwnProperty.call(body,key);
 const status=has('status')?clean(body.status,20):item.status;
 const price=has('coin_price')?Number(body.coin_price):Number(item.coin_price);
 const inventory=has('inventory')?(body.inventory==null||body.inventory===''?null:Number(body.inventory)):(item.inventory==null?null:Number(item.inventory));
 const limit=has('purchase_limit')?(body.purchase_limit==null||body.purchase_limit===''?null:Number(body.purchase_limit)):(item.purchase_limit==null?null:Number(item.purchase_limit));
 const mode=has('delivery_mode')?clean(body.delivery_mode,20):item.delivery_mode;
 const startsAt=has('starts_at')?parseOptionalIsoDate(body.starts_at):(item.starts_at??null);
 const endsAt=has('ends_at')?parseOptionalIsoDate(body.ends_at):(item.ends_at??null);
 const editable=['status','coin_price','inventory','purchase_limit','delivery_mode','starts_at','ends_at'];
 if(Object.keys(body).some(key=>!editable.includes(key)))return send(res,422,'UNKNOWN_CLUB_STORE_FIELD');
 if(!editable.some(has))return send(res,422,'NO_CLUB_STORE_FIELDS_TO_UPDATE');
 if(!['draft','active','paused','archived'].includes(status)||!Number.isSafeInteger(price)||price<1||price>1000000000||!(inventory===null||(Number.isSafeInteger(inventory)&&inventory>=0))||!(limit===null||(Number.isSafeInteger(limit)&&limit>=1))||!['manual','automatic'].includes(mode)||startsAt===false||endsAt===false||(startsAt&&endsAt&&new Date(endsAt)<=new Date(startsAt)))return send(res,422,'INVALID_CLUB_STORE_ITEM');
 if(status==='active'){const pack=await db.get("SELECT id FROM packs WHERE id=? AND status='published'",[item.catalog_id]);if(!pack)return send(res,409,'CATALOGUE_ITEM_NOT_DELIVERABLE');}
 await db.run('UPDATE club_store_items SET coin_price=?,inventory=?,purchase_limit=?,delivery_mode=?,starts_at=?,ends_at=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[price,inventory,limit,mode,startsAt,endsAt,status,item.id]);
 await audit(req.user.id,'UPDATE_CLUB_STORE_ITEM','club_store_item',item.id,{changed_fields:editable.filter(has),status,coin_price:price,inventory,purchase_limit:limit,delivery_mode:mode,starts_at:startsAt,ends_at:endsAt});res.json({ok:true,id:item.id,status,coin_price:price,inventory,purchase_limit:limit,delivery_mode:mode,starts_at:startsAt,ends_at:endsAt});
});
app.post('/api/club/store/:id/purchase',requireAuth,async(req,res)=>{
 const itemId=clean(req.params.id,191),key=clean(req.body?.idempotency_key,191).trim()||crypto.randomUUID();let result;
 try{result=await db.transaction(async tx=>{
  const prior=await tx.get('SELECT id,user_id,item_id,status,coin_price,item_name_snapshot FROM club_store_orders WHERE idempotency_key=?',[key]);if(prior)return String(prior.user_id)===String(req.user.id)&&String(prior.item_id)===String(itemId)?{existing:true,order:prior}:{error:'IDEMPOTENCY_KEY_CONFLICT'};
  const lock=await tx.run("UPDATE club_store_items SET purchase_limit_lock_version=purchase_limit_lock_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND (purchase_limit IS NULL OR (SELECT COUNT(*) FROM club_store_orders o WHERE o.user_id=? AND o.item_id=club_store_items.id AND o.status NOT IN ('cancelled','rejected','refunded'))<purchase_limit)",[itemId,req.user.id]);
  const racedPrior=await tx.get('SELECT id,user_id,item_id,status,coin_price,item_name_snapshot FROM club_store_orders WHERE idempotency_key=?',[key]);if(racedPrior)return String(racedPrior.user_id)===String(req.user.id)&&String(racedPrior.item_id)===String(itemId)?{existing:true,order:racedPrior}:{error:'IDEMPOTENCY_KEY_CONFLICT'};
  if(!Number(lock?.affectedRows??lock?.changes??lock?.rowCount??0)){const current=await tx.get('SELECT status FROM club_store_items WHERE id=?',[itemId]);return {error:current?.status==='active'?'CLUB_PURCHASE_LIMIT_REACHED':'CLUB_ITEM_NOT_AVAILABLE'};}
  const item=await tx.get("SELECT s.*,p.name item_name,p.status pack_status,p.access_level FROM club_store_items s JOIN packs p ON s.item_type='pack' AND p.id=s.catalog_id WHERE s.id=? AND s.status='active' AND (s.starts_at IS NULL OR s.starts_at<=CURRENT_TIMESTAMP) AND (s.ends_at IS NULL OR s.ends_at>=CURRENT_TIMESTAMP)",[itemId]);if(!item||item.pack_status!=='published'||!(await canAccessContent(req,'packs',item,'view')))return {error:'CLUB_ITEM_NOT_AVAILABLE'};
  if(await tx.get('SELECT 1 FROM pack_ownership WHERE user_id=? AND pack_id=?',[req.user.id,item.catalog_id])||await tx.get("SELECT 1 FROM orders WHERE user_id=? AND item_type='pack' AND item_id=? AND status IN ('paid','completed') LIMIT 1",[req.user.id,item.catalog_id]))return {error:'PACK_ALREADY_OWNED'};
  if(item.inventory!==null){const stock=await tx.run('UPDATE club_store_items SET inventory=inventory-1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND inventory>0',[item.id]);if(!Number(stock?.affectedRows??stock?.changes??stock?.rowCount??0))throw new Error('CLUB_ITEM_OUT_OF_STOCK');}
  const debit=await tx.run('UPDATE club_coin_wallets SET balance=balance-?,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND balance>=?',[Number(item.coin_price),req.user.id,Number(item.coin_price)]);if(!Number(debit?.affectedRows??debit?.changes??debit?.rowCount??0))throw new Error('INSUFFICIENT_GT_COINS');
  const balance=Number((await tx.get('SELECT balance FROM club_coin_wallets WHERE user_id=?',[req.user.id]))?.balance||0),id=crypto.randomUUID(),delivered=item.delivery_mode==='automatic',inventoryReserved=item.inventory===null?0:1;
  await tx.run('INSERT INTO club_store_orders (id,user_id,item_id,item_type,catalog_id,item_name_snapshot,coin_price,status,delivery_mode,idempotency_key,inventory_reserved) VALUES (?,?,?,?,?,?,?,?,?,?,?)',[id,req.user.id,item.id,item.item_type,item.catalog_id,item.item_name,Number(item.coin_price),delivered?'delivered':'pending',item.delivery_mode,key,inventoryReserved]);
  await tx.run('INSERT INTO club_coin_ledger (id,user_id,amount,balance_after,transaction_type,source_type,source_id,idempotency_key,note) VALUES (?,?,?,?,?,?,?,?,?)',[crypto.randomUUID(),req.user.id,-Number(item.coin_price),balance,'debit','club_store_order',id,`club-store:${id}:purchase`,'خرید از فروشگاه باشگاه']);
  await tx.run('INSERT INTO club_store_order_events (id,order_id,actor_user_id,from_status,to_status,reason) VALUES (?,?,?,NULL,?,?)',[crypto.randomUUID(),id,req.user.id,delivered?'delivered':'pending',delivered?'تحویل خودکار':'در انتظار تحویل دستی']);
  if(delivered){const ownership=await tx.run('INSERT INTO pack_ownership (user_id,pack_id,payment_order_id,purchased_at) VALUES (?,?,?,CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING',[req.user.id,item.catalog_id,id]);if(!Number(ownership?.affectedRows??ownership?.changes??ownership?.rowCount??0))throw new Error('PACK_ALREADY_OWNED');await grantPackContentEntitlements(tx,req.user.id,item.catalog_id,id);}
  return {order:{id,status:delivered?'delivered':'pending',coin_price:Number(item.coin_price),item_name_snapshot:item.item_name},balance};
 });}catch(error){const code=String(error?.message||'');if(['CLUB_ITEM_OUT_OF_STOCK','INSUFFICIENT_GT_COINS','PACK_ALREADY_OWNED'].includes(code))return send(res,409,code);if(/duplicate|unique|ER_DUP_ENTRY/i.test(code)){const prior=await db.get('SELECT id,user_id,item_id,status,coin_price,item_name_snapshot FROM club_store_orders WHERE idempotency_key=?',[key]);if(prior)return String(prior.user_id)===String(req.user.id)&&String(prior.item_id)===String(itemId)?res.status(200).json({ok:true,existing:true,order:prior}):send(res,409,'IDEMPOTENCY_KEY_CONFLICT')}console.error('Club store purchase failed:',code);return send(res,409,'CLUB_PURCHASE_CONFLICT')}
 if(result.error)return send(res,['PACK_ALREADY_OWNED','CLUB_PURCHASE_LIMIT_REACHED'].includes(result.error)?409:404,result.error);
 res.status(result.existing?200:201).json({ok:true,...result});
});
app.patch('/api/admin/club/orders/:id',requireAuth,requireClubOrderAccess,async(req,res)=>{
 const id=clean(req.params.id,191),next=clean(req.body?.status,30),reason=clean(req.body?.reason,1000).trim();if(!['preparing','in_delivery','delivered','rejected','cancelled','refunded'].includes(next))return send(res,422,'INVALID_CLUB_ORDER_STATUS');let outcome;if(req.user.role==='admin'){const permission=next==='delivered'?'club:orders:deliver':['preparing','in_delivery'].includes(next)?'club:orders:review':null;if(!permission)return send(res,403,'OWNER_ONLY_CLUB_ORDER_FINANCIAL_ACTION');if(!(await hasAdminPermission(req.user.id,permission)))return send(res,403,'ADMIN_PERMISSION_REQUIRED')}
 try{outcome=await db.transaction(async tx=>{
  const order=await tx.get('SELECT * FROM club_store_orders WHERE id=?',[id]);if(!order)return {missing:true};if(order.status===next)return {existing:true};
  if(!(CLUB_STORE_ORDER_TRANSITIONS[order.status]||[]).includes(next))return {conflict:true};
  if(next==='delivered'){const pack=await tx.get("SELECT id FROM packs WHERE id=? AND status='published'",[order.catalog_id]);if(!pack)return {notDeliverable:true};}
  // Claim the state transition before side effects. A competing request sees zero affected rows
  // and exits before issuing a refund, restoring stock, or changing entitlements.
  const changed=await tx.run('UPDATE club_store_orders SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?',[next,id,order.status]);if(!Number(changed?.affectedRows??changed?.changes??changed?.rowCount??0))return {conflict:true};
  if(next==='delivered'){
   const ownership=await tx.run('INSERT INTO pack_ownership (user_id,pack_id,payment_order_id,purchased_at) VALUES (?,?,?,CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING',[order.user_id,order.catalog_id,order.id]);if(!Number(ownership?.affectedRows??ownership?.changes??ownership?.rowCount??0)){const existingOwnership=await tx.get('SELECT payment_order_id FROM pack_ownership WHERE user_id=? AND pack_id=?',[order.user_id,order.catalog_id]);if(String(existingOwnership?.payment_order_id||'')!==String(order.id))throw new Error('PACK_ALREADY_OWNED')}await grantPackContentEntitlements(tx,order.user_id,order.catalog_id,order.id);
  }
  if(['rejected','cancelled','refunded'].includes(next)){
   const key=`club-store:${order.id}:refund`;
   const credit=await tx.run('UPDATE club_coin_wallets SET balance=balance+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?',[Number(order.coin_price),order.user_id]);if(!Number(credit?.affectedRows??credit?.changes??credit?.rowCount??0))throw new Error('CLUB_REFUND_WALLET_CREDIT_FAILED');
   const balance=Number((await tx.get('SELECT balance FROM club_coin_wallets WHERE user_id=?',[order.user_id]))?.balance||0);
   const inserted=await tx.run('INSERT INTO club_coin_ledger (id,user_id,amount,balance_after,transaction_type,source_type,source_id,idempotency_key,note) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING',[crypto.randomUUID(),order.user_id,Number(order.coin_price),balance,'refund','club_store_order',order.id,key,reason||'Club Store order refund']);if(!Number(inserted?.affectedRows??inserted?.changes??inserted?.rowCount??0))throw new Error('CLUB_REFUND_LEDGER_CONFLICT');
   await tx.run('DELETE FROM pack_content_entitlements WHERE payment_order_id=?',[order.id]);
   await tx.run('DELETE FROM pack_ownership WHERE payment_order_id=?',[order.id]);
   if(order.inventory_reserved===null||order.inventory_reserved===undefined||Number(order.inventory_reserved)===1)await tx.run('UPDATE club_store_items SET inventory=inventory+1 WHERE id=? AND inventory IS NOT NULL',[order.item_id]);
  }
  await tx.run('INSERT INTO club_store_order_events (id,order_id,actor_user_id,from_status,to_status,reason) VALUES (?,?,?,?,?,?)',[crypto.randomUUID(),id,req.user.id,order.status,next,reason||null]);
  return {order_id:id,status:next};
 });}catch(error){const code=String(error?.message||'');console.error('Club order transition failed:',code);return send(res,409,code==='PACK_ALREADY_OWNED'?code:'CLUB_ORDER_TRANSITION_FAILED')}
 if(outcome.missing)return send(res,404,'CLUB_ORDER_NOT_FOUND');if(outcome.conflict)return send(res,409,'CLUB_ORDER_STATE_CONFLICT');if(outcome.notDeliverable)return send(res,409,'CLUB_ORDER_ITEM_NOT_DELIVERABLE');if(outcome.existing)return res.json({ok:true,id,status:next,existing:true});
 await audit(req.user.id,'UPDATE_CLUB_STORE_ORDER','club_store_order',id,{status:next,reason});res.json({ok:true,...outcome});
});
app.get('/api/club/events',requireAuth,async(req,res)=>{
 const rows=await db.all("SELECT e.id,e.title,e.description,e.image_id,COALESCE(m.optimized_webp,m.path) image_url,e.starts_at,e.ends_at,e.registration_opens_at,e.registration_closes_at,e.participant_limit,e.participant_count,e.status,r.status registration_status FROM club_events e LEFT JOIN images m ON m.id=e.image_id LEFT JOIN club_event_registrations r ON r.event_id=e.id AND r.user_id=? WHERE e.status='published' ORDER BY CASE WHEN e.starts_at IS NULL OR e.starts_at>=CURRENT_TIMESTAMP THEN 0 ELSE 1 END,e.starts_at ASC,e.created_at DESC LIMIT 100",[req.user.id]);
 const now=Date.now();res.json({ok:true,events:rows.map(e=>{const start=e.starts_at?new Date(e.starts_at).getTime():null,open=e.registration_opens_at?new Date(e.registration_opens_at).getTime():null,close=e.registration_closes_at?new Date(e.registration_closes_at).getTime():null;const registered=e.registration_status==='registered';const end=e.ends_at?new Date(e.ends_at).getTime():null;const registrationOpen=(open===null||open<=now)&&(close===null||close>=now)&&(start===null||start>now)&&(end===null||end>now);const hasCapacity=e.participant_limit===null||e.participant_limit===undefined||Number(e.participant_count)<Number(e.participant_limit);return {...e,participant_count:Number(e.participant_count||0),participant_limit:e.participant_limit===null?null:Number(e.participant_limit),is_registered:registered,can_register:!registered&&registrationOpen&&hasCapacity,can_cancel:registered&&(start===null||start>now)}})});
});
app.post('/api/club/events/:id/register',requireAuth,async(req,res)=>{
 const id=clean(req.params.id,191);let outcome;
 try{outcome=await db.transaction(async tx=>{
  const event=await tx.get("SELECT id,status,starts_at,registration_opens_at,registration_closes_at,participant_limit,participant_count FROM club_events WHERE id=?",[id]);if(!event||event.status!=='published')return {error:'CLUB_EVENT_NOT_AVAILABLE'};
  const existing=await tx.get('SELECT id,status FROM club_event_registrations WHERE event_id=? AND user_id=?',[id,req.user.id]);if(existing?.status==='registered')return {existing:true,registration_id:existing.id};
  const slot=await tx.run("UPDATE club_events SET participant_count=participant_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='published' AND (participant_limit IS NULL OR participant_count<participant_limit) AND (registration_opens_at IS NULL OR registration_opens_at<=CURRENT_TIMESTAMP) AND (registration_closes_at IS NULL OR registration_closes_at>=CURRENT_TIMESTAMP) AND (starts_at IS NULL OR starts_at>CURRENT_TIMESTAMP) AND (ends_at IS NULL OR ends_at>CURRENT_TIMESTAMP)",[id]);if(!Number(slot?.affectedRows??slot?.changes??slot?.rowCount??0))return {error:Number(event.participant_limit??-1)>=0&&Number(event.participant_count||0)>=Number(event.participant_limit)?'CLUB_EVENT_FULL':'CLUB_EVENT_REGISTRATION_CLOSED'};
  if(existing){const changed=await tx.run("UPDATE club_event_registrations SET status='registered',registered_at=CURRENT_TIMESTAMP,cancelled_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='cancelled'",[existing.id]);if(!Number(changed?.affectedRows??changed?.changes??changed?.rowCount??0)){await tx.run('UPDATE club_events SET participant_count=CASE WHEN participant_count>0 THEN participant_count-1 ELSE 0 END WHERE id=?',[id]);return {existing:true,registration_id:existing.id}}return {registered:true,registration_id:existing.id}}
  const registrationId=crypto.randomUUID(),inserted=await tx.run("INSERT INTO club_event_registrations (id,event_id,user_id,status) VALUES (?,?,?,'registered') ON CONFLICT(event_id,user_id) DO NOTHING",[registrationId,id,req.user.id]);if(!Number(inserted?.affectedRows??inserted?.changes??inserted?.rowCount??0)){await tx.run('UPDATE club_events SET participant_count=CASE WHEN participant_count>0 THEN participant_count-1 ELSE 0 END WHERE id=?',[id]);const prior=await tx.get('SELECT id FROM club_event_registrations WHERE event_id=? AND user_id=?',[id,req.user.id]);return {existing:true,registration_id:prior?.id||null}}return {registered:true,registration_id:registrationId};
 });}catch(error){console.error('Club event registration failed:',error?.message||error);return send(res,409,'CLUB_EVENT_REGISTRATION_CONFLICT')}
 if(outcome.error)return send(res,409,outcome.error);res.status(outcome.existing?200:201).json({ok:true,...outcome});
});
app.post('/api/club/events/:id/cancel',requireAuth,async(req,res)=>{
 const id=clean(req.params.id,191);const outcome=await db.transaction(async tx=>{const registration=await tx.get("SELECT r.id,r.status,e.starts_at FROM club_event_registrations r JOIN club_events e ON e.id=r.event_id WHERE r.event_id=? AND r.user_id=?",[id,req.user.id]);if(!registration)return {missing:true};if(registration.status==='cancelled')return {existing:true};if(registration.starts_at&&new Date(registration.starts_at).getTime()<=Date.now())return {closed:true};const changed=await tx.run("UPDATE club_event_registrations SET status='cancelled',cancelled_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='registered'",[registration.id]);if(!Number(changed?.affectedRows??changed?.changes??changed?.rowCount??0))return {existing:true};await tx.run('UPDATE club_events SET participant_count=CASE WHEN participant_count>0 THEN participant_count-1 ELSE 0 END,updated_at=CURRENT_TIMESTAMP WHERE id=?',[id]);return {cancelled:true}});if(outcome.missing)return send(res,404,'CLUB_EVENT_REGISTRATION_NOT_FOUND');if(outcome.closed)return send(res,409,'CLUB_EVENT_CANCELLATION_CLOSED');res.json({ok:true,...outcome});
});
app.get('/api/admin/club/events',requireOwner,async(_req,res)=>res.json({ok:true,events:await db.all('SELECT e.*,u.username creator_username FROM club_events e LEFT JOIN users u ON u.id=e.created_by ORDER BY e.created_at DESC LIMIT 300')}));
app.post('/api/admin/club/events',requireOwner,async(req,res)=>{
 const title=clean(req.body?.title,200).trim(),description=clean(req.body?.description,5000).trim(),imageId=req.body?.image_id?clean(req.body.image_id,191):null,participantLimit=req.body?.participant_limit==null||req.body.participant_limit===''?null:Number(req.body.participant_limit),startsAt=req.body?.starts_at?new Date(req.body.starts_at):null,endsAt=req.body?.ends_at?new Date(req.body.ends_at):null,opensAt=req.body?.registration_opens_at?new Date(req.body.registration_opens_at):null,closesAt=req.body?.registration_closes_at?new Date(req.body.registration_closes_at):null;
 if(!title)return send(res,422,'INVALID_CLUB_EVENT_TITLE');if(participantLimit!==null&&(!Number.isSafeInteger(participantLimit)||participantLimit<1||participantLimit>1000000))return send(res,422,'INVALID_CLUB_EVENT_LIMIT');if([startsAt,endsAt,opensAt,closesAt].some(d=>d&&!Number.isFinite(d.getTime()))||(startsAt&&endsAt&&endsAt<=startsAt)||(opensAt&&closesAt&&closesAt<opensAt)||(startsAt&&closesAt&&closesAt>startsAt)||(startsAt&&opensAt&&opensAt>startsAt))return send(res,422,'INVALID_CLUB_EVENT_DATES');if(imageId&&!await db.get('SELECT id FROM images WHERE id=?',[imageId]))return send(res,422,'INVALID_CLUB_EVENT_IMAGE');
 const id=crypto.randomUUID();await db.run("INSERT INTO club_events (id,title,description,image_id,starts_at,ends_at,registration_opens_at,registration_closes_at,participant_limit,status,created_by) VALUES (?,?,?,?,?,?,?,?,?,'draft',?)",[id,title,description||null,imageId,startsAt?.toISOString()||null,endsAt?.toISOString()||null,opensAt?.toISOString()||null,closesAt?.toISOString()||null,participantLimit,req.user.id]);await audit(req.user.id,'CREATE_CLUB_EVENT','club_event',id,{title,participant_limit:participantLimit});res.status(201).json({ok:true,id,status:'draft'});
});
app.patch('/api/admin/club/events/:id',requireOwner,async(req,res)=>{
 const id=clean(req.params.id,191),event=await db.get('SELECT * FROM club_events WHERE id=?',[id]);if(!event)return send(res,404,'CLUB_EVENT_NOT_FOUND');const allowed=['draft','published','paused','archived'];if(req.body?.status!==undefined&&!allowed.includes(req.body.status))return send(res,422,'INVALID_CLUB_EVENT_STATUS');const title=req.body?.title!==undefined?clean(req.body.title,200).trim():event.title,description=req.body?.description!==undefined?clean(req.body.description,5000).trim():event.description,imageId=req.body?.image_id!==undefined?(req.body.image_id?clean(req.body.image_id,191):null):event.image_id,limit=req.body?.participant_limit!==undefined?(req.body.participant_limit==null||req.body.participant_limit===''?null:Number(req.body.participant_limit)):event.participant_limit;
 const dates={starts_at:req.body?.starts_at!==undefined?(req.body.starts_at?new Date(req.body.starts_at):null):event.starts_at,ends_at:req.body?.ends_at!==undefined?(req.body.ends_at?new Date(req.body.ends_at):null):event.ends_at,registration_opens_at:req.body?.registration_opens_at!==undefined?(req.body.registration_opens_at?new Date(req.body.registration_opens_at):null):event.registration_opens_at,registration_closes_at:req.body?.registration_closes_at!==undefined?(req.body.registration_closes_at?new Date(req.body.registration_closes_at):null):event.registration_closes_at};
 if(!title)return send(res,422,'INVALID_CLUB_EVENT_TITLE');if(limit!==null&&(!Number.isSafeInteger(Number(limit))||Number(limit)<Number(event.participant_count||0)||Number(limit)>1000000))return send(res,422,'INVALID_CLUB_EVENT_LIMIT');if(Object.values(dates).some(d=>d&&(!Number.isFinite(new Date(d).getTime())))||(dates.starts_at&&dates.ends_at&&new Date(dates.ends_at)<=new Date(dates.starts_at))||(dates.registration_opens_at&&dates.registration_closes_at&&new Date(dates.registration_closes_at)<new Date(dates.registration_opens_at))||(dates.starts_at&&dates.registration_closes_at&&new Date(dates.registration_closes_at)>new Date(dates.starts_at))||(dates.starts_at&&dates.registration_opens_at&&new Date(dates.registration_opens_at)>new Date(dates.starts_at)))return send(res,422,'INVALID_CLUB_EVENT_DATES');if(imageId&&!await db.get('SELECT id FROM images WHERE id=?',[imageId]))return send(res,422,'INVALID_CLUB_EVENT_IMAGE');
 const status=req.body?.status??event.status;await db.run('UPDATE club_events SET title=?,description=?,image_id=?,starts_at=?,ends_at=?,registration_opens_at=?,registration_closes_at=?,participant_limit=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[title,description||null,imageId,dates.starts_at?new Date(dates.starts_at).toISOString():null,dates.ends_at?new Date(dates.ends_at).toISOString():null,dates.registration_opens_at?new Date(dates.registration_opens_at).toISOString():null,dates.registration_closes_at?new Date(dates.registration_closes_at).toISOString():null,limit,status,id]);await audit(req.user.id,'UPDATE_CLUB_EVENT','club_event',id,{status,participant_limit:limit});res.json({ok:true,id,status,participant_limit:limit});
});
app.get('/api/club/community-activity',requireAuth,async(_req,res)=>{
 const rows=await db.all("SELECT * FROM (SELECT 'game' content_type,r.id,r.user_id,r.body,r.created_at,u.username,g.name content_title FROM reviews r JOIN users u ON u.id=r.user_id JOIN games g ON g.id=r.game_id WHERE r.status='approved' AND g.status='published' AND COALESCE(g.access_level,'free')='free' UNION ALL SELECT 'pack' content_type,r.id,r.user_id,r.body,r.created_at,u.username,p.name content_title FROM pack_reviews r JOIN users u ON u.id=r.user_id JOIN packs p ON p.id=r.pack_id WHERE r.status='approved' AND p.status='published' AND COALESCE(p.access_level,'free')='free') community_activity ORDER BY created_at DESC,id DESC LIMIT 20");
 res.json({ok:true,activities:await decorateBlueBadgeFlags(rows)});
});
app.get('/api/club/leaderboard',requireAuth,async(req,res)=>{const rows=await db.all("SELECT p.user_id,u.username,p.xp_balance,p.current_level FROM club_profiles p JOIN users u ON u.id=p.user_id WHERE p.xp_balance>0 AND u.status='active' ORDER BY p.xp_balance DESC,p.updated_at ASC,p.user_id ASC LIMIT 100");const decorated=await decorateBlueBadgeFlags(rows);const me=await db.get("SELECT xp_balance,updated_at FROM club_profiles WHERE user_id=?",[req.user.id]);let myRank=null;if(Number(me?.xp_balance||0)>0){const rank=await db.get("SELECT COUNT(*)+1 rank FROM club_profiles p JOIN users u ON u.id=p.user_id WHERE u.status='active' AND p.xp_balance>0 AND (p.xp_balance>? OR (p.xp_balance=? AND (p.updated_at<? OR (p.updated_at=? AND p.user_id<?))))",[Number(me.xp_balance),Number(me.xp_balance),me.updated_at,me.updated_at,req.user.id]);myRank=Number(rank?.rank||1)}res.json({ok:true,my_rank:myRank,ranking:decorated.map((r,i)=>({...r,rank:i+1,xp:Number(r.xp_balance),level:Number(r.current_level)}))})});
app.get('/api/club/orders',requireAuth,async(req,res)=>{
 const rows=await db.all('SELECT id,item_type,item_name_snapshot,coin_price,status,delivery_mode,created_at,updated_at FROM club_store_orders WHERE user_id=? ORDER BY created_at DESC LIMIT 100',[req.user.id]);
 const ids=rows.map(order=>order.id),placeholders=ids.map(()=>'?').join(',');const events=ids.length?await db.all('SELECT e.*,u.username actor_username FROM club_store_order_events e LEFT JOIN users u ON u.id=e.actor_user_id WHERE e.order_id IN ('+placeholders+') ORDER BY e.created_at ASC',ids):[];const map=new Map();for(const event of events){if(!map.has(event.order_id))map.set(event.order_id,[]);map.get(event.order_id).push(event)}
 res.json({ok:true,orders:rows.map(order=>({...order,event_history:map.get(order.id)||[]}))});
});
app.get(['/club','/club.html'],(_req,res)=>res.sendFile(path.join(ROOT,'club.html')));
app.get(['/vip','/vip.html'],(_req,res)=>res.sendFile(path.join(ROOT,'vip.html')));

app.use((req,res,next)=>{if(req.method==='GET'&&!req.path.startsWith('/api/')&&!req.path.startsWith('/assets/')&&!req.path.startsWith('/uploads/')&&!path.extname(req.path))return res.sendFile(path.join(ROOT,'index.html'));next()});

const BACKUP_TABLES=['rubika_bot_links','rubika_link_codes','rubika_bot_queue','rubika_bot_actions','rubika_bot_delete_confirmations','users','sessions','password_resets','user_settings','games','packs','pack_games','tutorial_packs','free_content','pack_ownership','pack_content_entitlements','game_downloads','news','tutorials','favorites','orders','tickets','ticket_messages','broken_links','notifications','ratings','reviews','review_reports','pack_ratings','pack_reviews','pack_review_reports','audit_logs','site_status','site_settings','images','backups','achievements','user_achievements','recently_viewed','push_subscriptions','analytics_events','telegram_bot_links','telegram_link_codes','telegram_bot_actions','user_restrictions','user_moderation_events','owner_reports','owner_report_messages','admin_permission_profiles','admin_permissions','vip_plans','vip_grants','blue_badge_plans','blue_badge_grants','blue_badge_requests','blue_badge_events','incentive_plans','incentive_participations','incentive_reward_grants','incentive_reward_events','club_profiles','club_xp_ledger','club_coin_wallets','club_coin_ledger','club_level_rules','club_badge_families','club_store_items','club_store_orders','club_store_order_events','club_events','club_event_registrations','club_level_history'];
app.get('/api/admin/backups',requireOwner,async(_req,res)=>res.json(await db.all('SELECT id,filename,created_at FROM backups ORDER BY created_at DESC LIMIT 20')));
app.get('/api/admin/backups/assets-manifest',requireOwner,async(_req,res)=>{const references=await collectUploadAssetReferences(db);const manifest=buildUploadAssetManifest(UPLOAD_DIR,references);if(!manifest.ok)return send(res,503,manifest.error);res.json(manifest)});
app.get('/api/admin/backups/storage',requireOwner,async(_req,res)=>{try{res.json({ok:true,backup:readStorageStats(BACKUP_DIR),uploads:readStorageStats(path.dirname(UPLOAD_DIR)),minimum_free_bytes:BACKUP_MIN_FREE_BYTES})}catch(error){send(res,503,error?.message||'BACKUP_STORAGE_CHECK_UNAVAILABLE')}});
async function createBackupSnapshot(actorUserId) {
 const id=crypto.randomUUID();
 const createdAt=new Date().toISOString();
 const filename='backup-'+createdAt.replace(/[:.]/g,'-')+'-'+id.slice(0,8)+'.zip';
 const dir=BACKUP_DIR;
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const backupRootStat=fs.lstatSync(dir);
 if(!backupRootStat.isDirectory()||backupRootStat.isSymbolicLink())throw new Error('INVALID_BACKUP_DIRECTORY');
 try{fs.chmodSync(dir,0o700)}catch{}
 const data={version:1,created_at:createdAt,tables:{}};
 let bundle;
 // Keep DB rows and their media references in the same transaction snapshot.
 await db.transaction(async tx=>{
  for(const t of BACKUP_TABLES)data.tables[t]=serializeBackupRows(await tx.all(`SELECT * FROM ${t}`));
  const validation=validateBackupPayload(data,BACKUP_TABLES);
  if(!validation.ok)throw new Error(validation.error);
  fs.mkdirSync(UPLOAD_DIR,{recursive:true,mode:0o750});
  const references=await collectUploadAssetReferences(tx);
  const manifest=buildUploadAssetManifest(UPLOAD_DIR,references);
  if(!manifest.ok)throw new Error(manifest.error);
  const estimatedDatabaseBytes=Buffer.byteLength(JSON.stringify(data));
  if(manifest.total_bytes+estimatedDatabaseBytes>256*1024*1024)throw new Error('BACKUP_BUNDLE_SIZE_LIMIT_EXCEEDED');
  assertStorageCapacity(dir,{requiredBytes:manifest.total_bytes+estimatedDatabaseBytes,reserveBytes:BACKUP_MIN_FREE_BYTES});
  const assets=loadManifestAssets(UPLOAD_DIR,manifest);
  bundle=createBackupBundle({backupId:id,createdAt,databaseSnapshot:data,assetManifest:{...manifest,assets}});
 });
 const file=path.join(dir,filename);
 const tempFile=path.join(dir,filename+'.tmp-'+crypto.randomUUID());
 let fd;
 try{
  fd=fs.openSync(tempFile,'wx',0o600);
  fs.writeFileSync(fd,bundle.archive);
  fs.fsyncSync(fd);
  fs.closeSync(fd);fd=null;
  const onDisk=fs.readFileSync(tempFile);
  const verified=readBackupBundle(onDisk);
  if(verified.manifest.backup_id!==id||verified.archive_sha256!==bundle.archive_sha256)throw new Error('BACKUP_BUNDLE_DISK_VERIFY_FAILED');
  fs.renameSync(tempFile,file);
  try{const dirFd=fs.openSync(dir,'r');try{fs.fsyncSync(dirFd)}finally{fs.closeSync(dirFd)}}catch{}
  await db.run('INSERT INTO backups (id,filename,path) VALUES (?,?,?)',[id,filename,file]);
  await audit(actorUserId,'CREATE_BACKUP','backup',id,{filename,format:'combined_zip',archive_size:bundle.archive_size,archive_sha256:bundle.archive_sha256,asset_count:bundle.manifest.asset_count});
 }catch(error){
  if(fd!==undefined&&fd!==null)try{fs.closeSync(fd)}catch{}
  try{fs.unlinkSync(tempFile)}catch{}
  try{fs.unlinkSync(file)}catch{}
  try{await db.run('DELETE FROM backups WHERE id=?',[id])}catch{}
  throw error;
 }
 return {id,filename,size:bundle.archive_size,sha256:bundle.archive_sha256,asset_count:bundle.manifest.asset_count};
}
app.post('/api/admin/backups',requireOwner,async(req,res)=>{
 const backup=await createBackupSnapshot(req.user.id);
 res.json({ok:true,...backup});
});
app.get('/api/admin/backups/:id/download',requireOwner,async(req,res)=>{const b=await db.get('SELECT * FROM backups WHERE id=?',[req.params.id]);const file=b&&resolveBackupFilePath(BACKUP_DIR,b);if(!file)return send(res,404,'BACKUP_NOT_FOUND');res.download(file,b.filename)});
app.post('/api/admin/backups/:id/restore',requireOwner,async(req,res)=>{
 const current=await db.get("SELECT * FROM users WHERE id=? AND role='owner'",[req.user.id]);
 if(!current)return send(res,403,'OWNER_ACCOUNT_PROTECTED');
 if(!String(req.body?.password||'')||!(await bcrypt.compare(String(req.body.password),current.password_hash)))return send(res,403,'INVALID_PASSWORD');
 const b=await db.get('SELECT * FROM backups WHERE id=?',[req.params.id]);
 const backupFile=b&&resolveBackupFilePath(BACKUP_DIR,b);
 if(!backupFile)return send(res,404,'BACKUP_NOT_FOUND');
 let restoreLock;
 try{restoreLock=acquireRestoreLock(BACKUP_DIR,b.id)}catch(error){return send(res,409,error?.message==='RESTORE_ALREADY_IN_PROGRESS'?'RESTORE_ALREADY_IN_PROGRESS':'RESTORE_LOCK_UNAVAILABLE')}
 try{
 let data,bundle=null;
 try{
  if(String(b.filename).endsWith('.zip')){
   bundle=readBackupBundle(fs.readFileSync(backupFile));
   if(bundle.manifest.backup_id!==b.id)return send(res,422,'BACKUP_ID_MISMATCH');
   data=bundle.databaseSnapshot;
  }else data=JSON.parse(fs.readFileSync(backupFile,'utf8'));
 }catch{return send(res,422,'INVALID_BACKUP')}
 const validation=validateBackupPayload(data,BACKUP_TABLES,['free_content','pack_ownership','pack_content_entitlements']);
 if(!validation.ok)return send(res,422,validation.error);
 if(!Object.prototype.hasOwnProperty.call(data.tables,'free_content'))data.tables.free_content=await db.all('SELECT * FROM free_content');
 const ownerRow={...current,role:'owner',status:'active'};
 const ownerIndex=data.tables.users.findIndex(x=>x.id===current.id);
 if(ownerIndex>=0)data.tables.users[ownerIndex]=ownerRow;else data.tables.users.push(ownerRow);
 const activeSession=await db.get('SELECT * FROM sessions WHERE user_id=? AND id IN (?,?) AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1',[req.user.id,hashSessionToken(req.token),legacyHashToken(req.token)]);
 data.tables.sessions=activeSession?[activeSession]:[];
 let stagedAssets=null,restoreInfo=null;
 if(bundle){
  try{assertStorageCapacity(path.dirname(UPLOAD_DIR),{requiredBytes:bundle.manifest.total_asset_bytes,reserveBytes:BACKUP_MIN_FREE_BYTES});stagedAssets=prepareUploadRestoreStage({uploadDirectory:UPLOAD_DIR,backupDirectory:BACKUP_DIR,backupId:b.id,assets:bundle.assets})}
  catch(error){return send(res,422,error?.message||'RESTORE_ASSET_STAGING_FAILED')}
 }
 let safetyBackup;
 try{safetyBackup=await createBackupSnapshot(req.user.id)}
 catch(error){if(stagedAssets)try{discardUploadRestoreStage(stagedAssets)}catch{};throw error}
 try{
  if(stagedAssets)restoreInfo=swapUploadRestoreStage(stagedAssets);
  await db.transaction(async tx=>{
   for(const t of [...BACKUP_TABLES].reverse()){if(t!=='backups')await tx.run(`DELETE FROM ${t}`)}
   for(const t of BACKUP_TABLES){if(t==='backups'||!Object.prototype.hasOwnProperty.call(data.tables,t))continue;for(const row of (data.tables?.[t]||[])){const cols=Object.keys(row);if(!cols.length)continue;const ph=cols.map(()=>'?').join(',');const quotedCols=cols.map(c=>'`'+c+'`').join(',');await tx.run(`INSERT INTO \`${t}\` (${quotedCols}) VALUES (${ph})`,cols.map(c=>row[c]))}}
   // Rebuild legacy ownership/entitlement rows from restored orders and pack links.
   await tx.run("INSERT INTO pack_games (pack_id,game_id) SELECT pack,id FROM games WHERE COALESCE(pack,'')<>'' ON CONFLICT DO NOTHING");
   await tx.run("INSERT INTO pack_ownership (user_id,pack_id,payment_order_id,purchased_at) SELECT user_id,item_id,id,COALESCE(paid_at,approved_at,created_at) FROM orders WHERE user_id IS NOT NULL AND item_type='pack' AND status IN ('paid','completed') ON CONFLICT DO NOTHING");
   await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',pg.game_id,po.pack_id,po.payment_order_id,po.purchased_at FROM pack_ownership po JOIN pack_games pg ON pg.pack_id=po.pack_id WHERE 1=1 ON CONFLICT DO NOTHING");
   await tx.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'tutorial',tp.tutorial_id,po.pack_id,po.payment_order_id,po.purchased_at FROM pack_ownership po JOIN tutorial_packs tp ON tp.pack_id=po.pack_id WHERE 1=1 ON CONFLICT DO NOTHING");
   if(restoreInfo)await tx.run('INSERT INTO site_settings (`key`,value) VALUES (?,?) ON CONFLICT(`key`) DO UPDATE SET value=excluded.value',[`__gametroll_restore_commit__:${b.id}`,JSON.stringify({backup_id:b.id,committed_at:new Date().toISOString()})]);
  });
 }catch(error){
  if(restoreInfo){try{rollbackUploadRestore(restoreInfo)}catch(rollbackError){console.error('Upload restore rollback deferred to startup recovery:',rollbackError?.message||rollbackError)}}
  else if(stagedAssets){try{discardUploadRestoreStage(stagedAssets)}catch{}}
  throw error;
 }
 if(restoreInfo){
  try{finalizeUploadRestore(restoreInfo,{keepJournal:true});clearUploadRestoreJournal(restoreInfo);await db.run('DELETE FROM site_settings WHERE `key`=?',[`__gametroll_restore_commit__:${b.id}`])}
  catch(error){console.error('Upload restore finalization deferred to startup recovery:',error?.message||error)}
 }
 await audit(req.user.id,'RESTORE_BACKUP','backup',req.params.id,{safety_backup_id:safetyBackup.id,safety_backup_filename:safetyBackup.filename,combined_assets_restored:Boolean(bundle),asset_count:bundle?.assets.length||0});
 res.json({ok:true,safety_backup:{id:safetyBackup.id,filename:safetyBackup.filename},assets_restored:Boolean(bundle),asset_count:bundle?.assets.length||0});
 }finally{try{restoreLock?.release()}catch(error){console.error('Restore lock release failed:',error?.message||error)}}
});

const paymentStarter = (user, orderId) => startZarinpalPayment({db, user, orderId, requestPayment, getPaymentGatewayUrl, paymentErrorCode, activePaymentLocks});
const rubikaBot = await setupRubikaBot(app, {db, requireAuth, createDraftContentForAdmin, updateContentDraftForAdmin, publishDraftContentForAdmin, deleteContentForAdmin, updateAdminUser, closeAdminTicket, updateAdminOrderStatus, startPaymentForUser: paymentStarter});
const telegramBot = await setupTelegramBot(app, {db, requireAuth, startPaymentForUser: paymentStarter});
notifyRubikaUser = async (userId, message) => {
  const setting = await db.get('SELECT COALESCE(order_notifications,1) enabled FROM user_settings WHERE user_id=?', [String(userId)]);
  if (setting && Number(setting.enabled) === 0) return false;
  const results = await Promise.allSettled([
    rubikaBot?.notifyUser ? rubikaBot.notifyUser(userId, message) : false,
    telegramBot?.notifyUser ? telegramBot.notifyUser(userId, message) : false
  ]);
  return results.some(result => result.status === 'fulfilled' && result.value === true);
};
notifyRubikaSupportUser = async (userId, message) => {
  const setting = await db.get('SELECT COALESCE(support_notifications,1) enabled FROM user_settings WHERE user_id=?', [String(userId)]);
  if (setting && Number(setting.enabled) === 0) return false;
  const results = await Promise.allSettled([
    rubikaBot?.notifyUser ? rubikaBot.notifyUser(userId, message) : false,
    telegramBot?.notifyUser ? telegramBot.notifyUser(userId, message) : false
  ]);
  return results.some(result => result.status === 'fulfilled' && result.value === true);
};

const restoreRecovery=await recoverPendingUploadRestores({uploadDirectory:UPLOAD_DIR,backupDirectory:BACKUP_DIR,db});
if(restoreRecovery.checked)console.log('Recovered interrupted uploads restore:',JSON.stringify(restoreRecovery));
app.use((err,req,res,next)=>{console.error(err);if(err instanceof multer.MulterError)return send(res,400,'UPLOAD_ERROR');if(res.headersSent)return next(err);send(res,500,'INTERNAL_ERROR')});
app.use((req,res)=>send(res,404,'NOT_FOUND'));
const server=app.listen(PORT,()=>console.log(`TROLL STODIO API running on port ${PORT}`));
let badgeAutomationRunning=false;
const runScheduledBadgeAutomation=async()=>{if(badgeAutomationRunning)return;badgeAutomationRunning=true;try{const result=await runBlueBadgeAutomationOnce();if(result.issued||result.renewed||result.revoked||result.reviewRequired)console.log('Blue-badge automation:',JSON.stringify(result));}catch(error){console.error('Blue-badge automation failed:',error?.message||error)}finally{badgeAutomationRunning=false}};
const badgeAutomationTimer=setInterval(runScheduledBadgeAutomation,15*60*1000);badgeAutomationTimer.unref();
let backupCleanupRunning=false;const runOrphanBackupCleanup=async()=>{if(backupCleanupRunning)return;backupCleanupRunning=true;try{const registered=await db.all('SELECT filename FROM backups');const result=cleanupOrphanBackupFiles(BACKUP_DIR,registered,{gracePeriodMs:60*60*1000});if(result.removed)console.log('Orphan backup cleanup:',JSON.stringify(result));}catch(error){console.error('Orphan backup cleanup failed:',error?.message||error)}finally{backupCleanupRunning=false}};const backupCleanupTimer=setInterval(runOrphanBackupCleanup,60*60*1000);backupCleanupTimer.unref();runOrphanBackupCleanup().catch(()=>{});
let grantExpiryRunning=false,clubLevel50ReconciliationDone=false;const runScheduledGrantExpiry=async()=>{if(grantExpiryRunning)return;grantExpiryRunning=true;try{const result=await expireAccessGrantsOnce();let level50={checked:0,restored:0};if(!clubLevel50ReconciliationDone){level50=await reconcileClubLevel50BadgesOnce();clubLevel50ReconciliationDone=true;}if(result.vip||result.blue_badge||level50.restored)console.log('Access grant expiry / level-50 badge reconciliation:',JSON.stringify({...result,level50}));}catch(error){console.error('Access grant expiry failed:',error?.message||error)}finally{grantExpiryRunning=false}};const grantExpiryTimer=setInterval(runScheduledGrantExpiry,15*60*1000);grantExpiryTimer.unref();runScheduledGrantExpiry().catch(()=>{});
let incentiveAutomationRunning=false;const runScheduledIncentiveAutomation=async()=>{if(incentiveAutomationRunning)return;incentiveAutomationRunning=true;try{const result=await runIncentiveAutomation();if(result.enrolled||result.completed)console.log('Incentive automation:',JSON.stringify(result));}catch(error){console.error('Incentive automation failed:',error?.message||error)}finally{incentiveAutomationRunning=false}};const incentiveAutomationTimer=setInterval(runScheduledIncentiveAutomation,15*60*1000);incentiveAutomationTimer.unref();
let shuttingDown=false;
const shutdown=async(signal)=>{if(shuttingDown)return;shuttingDown=true;console.log(`TROLL STODIO shutting down (${signal})`);server.close(async()=>{try{await db.close()}catch(e){console.error('DB close failed:',e.message)}finally{process.exit(0)}});setTimeout(()=>process.exit(1),10000).unref()};
process.once('SIGTERM',()=>shutdown('SIGTERM'));
process.once('SIGINT',()=>shutdown('SIGINT'));
