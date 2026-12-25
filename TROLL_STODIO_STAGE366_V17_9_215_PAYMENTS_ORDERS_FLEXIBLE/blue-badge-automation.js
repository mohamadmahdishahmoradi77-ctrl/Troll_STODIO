import { randomUUID, createHash } from 'node:crypto';
const CRITERIA_KEYS = new Set(['minAccountDays', 'minReviews', 'minFavorites', 'minPaidOrders', 'minGamesViewed']);

export function normalizeBadgeCriteria(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'INVALID_BADGE_CRITERIA' };
  const out = {};
  for (const [key, raw] of Object.entries(value)) {
    if (key === 'durationDays') {
      if (!Number.isInteger(raw) || raw < 1 || raw > 3650) return { ok: false, error: 'INVALID_BADGE_DURATION' };
      out.durationDays = raw;
      continue;
    }
    if (!CRITERIA_KEYS.has(key)) return { ok: false, error: 'UNSUPPORTED_BADGE_CRITERION' };
    if (!Number.isInteger(raw) || raw < 0 || raw > 1000000) return { ok: false, error: 'INVALID_BADGE_CRITERION_VALUE' };
    out[key] = raw;
  }
  const criteria = Object.keys(out).filter(key => key !== 'durationDays');
  if (!criteria.length) return { ok: false, error: 'BADGE_CRITERIA_REQUIRED' };
  return { ok: true, value: out };
}

export function badgeCriteriaMet(criteria, stats) {
  if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria)) return false;
  const keys = Object.keys(criteria).filter(key => key !== 'durationDays');
  if (!keys.length || keys.some(key => !CRITERIA_KEYS.has(key))) return false;
  return keys.every(key => Number.isFinite(Number(criteria[key])) && Number(stats[key] || 0) >= Number(criteria[key]));
}

function daysSince(value, now) {
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(String(value || ''));
  return Number.isFinite(timestamp) ? Math.max(0, Math.floor((now - timestamp) / 86400000)) : -1;
}

async function getUserStats(db, user, now) {
  const [reviews, packReviews, favorites, paidOrders, viewed] = await Promise.all([
    db.get("SELECT COUNT(*) count FROM reviews WHERE user_id=? AND status='approved'", [user.id]),
    db.get("SELECT COUNT(*) count FROM pack_reviews WHERE user_id=? AND status='approved'", [user.id]),
    db.get('SELECT COUNT(*) count FROM favorites WHERE user_id=?', [user.id]),
    db.get("SELECT COUNT(*) count FROM orders WHERE user_id=? AND status IN ('paid','completed')", [user.id]),
    db.get('SELECT COUNT(*) count FROM recently_viewed WHERE user_id=?', [user.id])
  ]);
  return {
    minAccountDays: daysSince(user.created_at, now),
    minReviews: Number(reviews?.count || 0) + Number(packReviews?.count || 0),
    minFavorites: Number(favorites?.count || 0),
    minPaidOrders: Number(paidOrders?.count || 0),
    minGamesViewed: Number(viewed?.count || 0)
  };
}

function expiryFromNow(durationDays, now) {
  return durationDays ? new Date(now + durationDays * 86400000).toISOString() : null;
}

export async function runBlueBadgeAutomation({ db, audit = async () => {}, recordEvent = async () => {}, queueNotification = async () => {}, queueOwnerNotifications = async () => {}, syncLedger = async () => {}, now = Date.now() }) {
  const plans = await db.all("SELECT p.* FROM blue_badge_plans p WHERE (p.status='active' AND p.issuance_method IN ('automatic','hybrid')) OR EXISTS (SELECT 1 FROM blue_badge_grants g WHERE g.plan_id=p.id AND g.source='automatic' AND g.status='active') ORDER BY p.created_at");
  const users = await db.all("SELECT id,role,status,created_at FROM users WHERE status='active' AND role<>'owner' ORDER BY created_at");
  const result = { plans: plans.length, users: users.length, issued: 0, renewed: 0, revoked: 0, reviewRequired: 0, skipped: 0, eligibilityLost: 0 };
  const transact = fn => typeof db.transaction === 'function' ? db.transaction(fn) : fn(db);
  const changed = value => Number(value?.affectedRows ?? value?.changes ?? value?.rowCount ?? 0) > 0;

  for (const plan of plans) {
    let criteria;
    try { criteria = JSON.parse(plan.criteria_json || '{}'); } catch { criteria = null; }
    const normalized = criteria ? normalizeBadgeCriteria(criteria) : {ok:false};
    const durationDays = normalized.ok ? (normalized.value.durationDays || null) : null;
    const canIssueNew = plan.status === 'active' && ['automatic','hybrid'].includes(plan.issuance_method) && normalized.ok && (!['auto_renew','reearn'].includes(plan.renewal_policy)||!!durationDays) && (plan.loss_behavior!=='keep_until_expiry'||!!durationDays);

    for (const user of users) {
      const stats = await getUserStats(db, user, now);
      const grants = await db.all('SELECT * FROM blue_badge_grants WHERE user_id=? AND plan_id=? ORDER BY created_at DESC', [user.id, plan.id]);
      const isActive=grant=>grant.status==='active'&&!grant.revoked_at&&(!grant.expires_at||Date.parse(String(grant.expires_at))>now);
      const current = grants.find(grant => grant.source === 'automatic' && isActive(grant));
      const previousAutomatic = grants.find(grant => grant.source === 'automatic');
      const snapshotSource=current;
      let effectivePlan=plan,effectiveCriteria=normalized.ok?normalized.value:null,effectiveDuration=durationDays;
      if(snapshotSource?.plan_snapshot_json){try{const snap=JSON.parse(snapshotSource.plan_snapshot_json);if(snap&&snap.criteria){const saved=normalizeBadgeCriteria(snap.criteria);if(saved.ok){effectivePlan={...plan,name:snap.name||plan.name,renewal_policy:snap.renewal_policy||plan.renewal_policy,loss_behavior:snap.loss_behavior||plan.loss_behavior};effectiveCriteria=saved.value;effectiveDuration=saved.value.durationDays||null;}}}catch{}}
      const eligible = !!effectiveCriteria && badgeCriteriaMet(effectiveCriteria, stats);
      const activeOther = grants.find(grant => grant.source !== 'automatic' && isActive(grant));

      if (!eligible) {
        if (current && effectivePlan.loss_behavior === 'revoke_immediately') {
          const revoked = await transact(async tx => {
            const update = await tx.run("UPDATE blue_badge_grants SET status='revoked',revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND source='automatic' AND ((expires_at IS NULL AND ? IS NULL) OR expires_at=?)", [current.id,current.expires_at,current.expires_at]);
            if (!changed(update)) return false;
            await syncLedger(tx,current.id,'revoked');
            await recordEvent(tx,{grantId:current.id,userId:user.id,planId:plan.id,eventType:'eligibility_lost_revoked',fromStatus:'active',toStatus:'revoked',metadata:{criteria:effectiveCriteria,stats}});
            await queueNotification(tx,{userId:user.id,type:'content',title:'نشان آبی لغو شد',body:`شرایط احراز نشان آبی «${effectivePlan.name}» دیگر برقرار نبود و نشان طبق سیاست طرح لغو شد.`,eventKey:`badge:auto-revoke:${current.id}`});
            return true;
          });
          if (revoked) { await audit(plan.created_by, 'AUTO_REVOKE_BLUE_BADGE', 'blue_badge_grant', current.id, { user_id: user.id, plan_id: plan.id, reason: 'eligibility_lost' }); result.revoked++; }
        } else if (current && (effectivePlan.loss_behavior === 'owner_review' || (effectivePlan.loss_behavior === 'keep_until_expiry' && !current.expires_at)) && !current.eligibility_lost_at) {
          const review = await transact(async tx => {
            const grant = await tx.get("SELECT * FROM blue_badge_grants WHERE id=? AND status='active' AND eligibility_lost_at IS NULL",[current.id]);
            if (!grant) return null;
            const pending = await tx.get("SELECT id FROM blue_badge_requests WHERE grant_id=? AND status='pending' LIMIT 1",[current.id]);
            if (pending) return null;
            const reviewId = randomUUID(),pendingKey=createHash('sha256').update(`${user.id}:${plan.id}`).digest('hex');
            const note = `SYSTEM_ELIGIBILITY_LOST:${current.id}\nEligibility conditions are no longer met. Owner must decide whether to keep this grant or revoke it${current.expires_at?' before its expiry.':'; this legacy grant has no expiry date.'}`;
            const inserted=await tx.run("INSERT INTO blue_badge_requests (id,user_id,plan_id,grant_id,pending_key,status,request_note,plan_snapshot_json) VALUES (?,?,?,?,?,'pending',?,?) ON CONFLICT(pending_key) DO NOTHING", [reviewId, user.id, plan.id, current.id, pendingKey, note,grant.plan_snapshot_json||current.plan_snapshot_json||null]);
            if(!changed(inserted))return null;
            await tx.run('UPDATE blue_badge_grants SET eligibility_lost_at=CURRENT_TIMESTAMP,request_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND eligibility_lost_at IS NULL',[reviewId,current.id]);
            await recordEvent(tx,{grantId:current.id,requestId:reviewId,userId:user.id,planId:plan.id,eventType:'eligibility_lost_owner_review',fromStatus:'active',toStatus:'active',metadata:{criteria:effectiveCriteria,stats}});
            await queueOwnerNotifications(tx,'بررسی نشان آبی لازم است',`کاربر شرایط طرح «${effectivePlan.name}» را از دست داده است؛ مالک باید دربارهٔ نگه‌داشتن تا انقضا یا لغو نشان تصمیم بگیرد.`,`badge:owner-review:${reviewId}`);
            await queueNotification(tx,{userId:user.id,type:'content',title:'وضعیت نشان آبی نیازمند بررسی است',body:`شرایط طرح «${effectivePlan.name}» دیگر برقرار نیست؛ نشان فعلاً فعال است و مالک دربارهٔ ادامه یا لغو آن تصمیم می‌گیرد.`,eventKey:`badge:owner-review:${reviewId}:user`});
            return reviewId;
          });
          if (review) { await audit(plan.created_by, 'BLUE_BADGE_REVIEW_REQUIRED', 'blue_badge_request', review, { user_id: user.id, plan_id: plan.id, grant_id: current.id }); result.reviewRequired++; }
        } else if (current && effectivePlan.loss_behavior === 'keep_until_expiry' && !current.eligibility_lost_at) {
          const marked = await transact(async tx => {
            const update = await tx.run("UPDATE blue_badge_grants SET eligibility_lost_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND eligibility_lost_at IS NULL",[current.id]);
            if (!changed(update)) return false;
            const eventId=await recordEvent(tx,{grantId:current.id,userId:user.id,planId:plan.id,eventType:'eligibility_lost_keep_until_expiry',fromStatus:'active',toStatus:'active',metadata:{expires_at:current.expires_at,criteria:effectiveCriteria,stats}});
            await queueNotification(tx,{userId:user.id,type:'content',title:'شرایط نشان آبی تغییر کرد',body:`شرایط طرح «${effectivePlan.name}» دیگر برقرار نیست؛ نشان طبق سیاست طرح تا زمان انقضای فعلی باقی می‌ماند.`,eventKey:`badge:event:${eventId}:user`});
            return true;
          });
          if (marked) result.eligibilityLost++;
        }
        continue;
      }

      if (current) {
        if (current.eligibility_lost_at) {
          await transact(async tx => {
            const update=await tx.run('UPDATE blue_badge_grants SET eligibility_lost_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=\'active\' AND eligibility_lost_at IS NOT NULL',[current.id]);
            if(changed(update)){
              const eventId=await recordEvent(tx,{grantId:current.id,userId:user.id,planId:plan.id,eventType:'eligibility_recovered',fromStatus:'active',toStatus:'active',metadata:{criteria:effectiveCriteria,stats}});
              await queueNotification(tx,{userId:user.id,type:'content',title:'شرایط نشان آبی دوباره برقرار شد',body:`شرایط طرح «${effectivePlan.name}» دوباره برقرار شده است.`,eventKey:`badge:event:${eventId}:user`});
            }
          });
        }
        if (effectivePlan.renewal_policy === 'auto_renew' && effectiveDuration && current.expires_at) {
          const expiry = Date.parse(String(current.expires_at));
          if (!Number.isFinite(expiry) || expiry <= now + 15 * 60 * 1000) {
            const newExpiry = expiryFromNow(effectiveDuration, now);
            const renewed = await transact(async tx => {
              const update=await tx.run("UPDATE blue_badge_grants SET expires_at=?,eligibility_lost_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='active' AND source='automatic' AND expires_at=?", [newExpiry, current.id,current.expires_at]);
              if(!changed(update))return false;
              await recordEvent(tx,{grantId:current.id,userId:user.id,planId:plan.id,eventType:'automatically_renewed',fromStatus:'active',toStatus:'active',metadata:{previous_expires_at:current.expires_at,expires_at:newExpiry,renewal_policy:effectivePlan.renewal_policy}});
              await queueNotification(tx,{userId:user.id,type:'content',title:'نشان آبی تمدید شد',body:`اعتبار نشان آبی «${effectivePlan.name}» تا ${newExpiry} تمدید شد.`,eventKey:`badge:renew:${current.id}:${newExpiry}`});
              return true;
            });
            if(renewed){await audit(plan.created_by, 'AUTO_RENEW_BLUE_BADGE', 'blue_badge_grant', current.id, { user_id: user.id, plan_id: plan.id, expires_at: newExpiry });result.renewed++;}
          }
        }
        continue;
      }

      if(!canIssueNew)continue;
      let canIssue = !previousAutomatic;
      if (previousAutomatic && effectivePlan.renewal_policy === 'reearn') canIssue = true;
      if (previousAutomatic && effectivePlan.renewal_policy === 'auto_renew' && effectiveDuration) canIssue = true;
      if (!canIssue || activeOther) continue;
      const id = `badge-auto-${randomUUID()}`;
      const expires = expiryFromNow(durationDays, now),planSnapshot=JSON.stringify({snapshot_version:1,plan_version:Number(plan.version||1),name:plan.name,description:plan.description,issuance_method:plan.issuance_method,renewal_policy:effectivePlan.renewal_policy,loss_behavior:plan.loss_behavior,criteria:normalized.value,captured_at:new Date(now).toISOString()}),automationKey=createHash('sha256').update(`blue-badge-auto:${user.id}:${plan.id}:${previousAutomatic?.id||'initial'}`).digest('hex');
      const issued = await transact(async tx => {
        const existing=await tx.get("SELECT id FROM blue_badge_grants WHERE user_id=? AND plan_id=? AND status='active' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) LIMIT 1",[user.id,plan.id]);
        if(existing)return false;
        const inserted=await tx.run('INSERT INTO blue_badge_grants (id,user_id,plan_id,automation_key,source,expires_at,issued_by,plan_snapshot_json) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(automation_key) DO NOTHING', [id, user.id, plan.id, automationKey, 'automatic', expires, plan.created_by,planSnapshot]);
        if(!changed(inserted))return false;
        await recordEvent(tx,{grantId:id,userId:user.id,planId:plan.id,eventType:'automatically_issued',fromStatus:null,toStatus:'active',metadata:{expires_at:expires,criteria:normalized.value,stats,renewal_policy:effectivePlan.renewal_policy,loss_behavior:plan.loss_behavior}});
        await queueNotification(tx,{userId:user.id,type:'content',title:'نشان آبی فعال شد',body:`نشان آبی طرح «${plan.name}» برای حساب شما فعال شد${expires?' و تا '+expires+' معتبر است.':' و دائمی است.'}`,eventKey:`badge:auto-issued:${id}`});
        return true;
      });
      if(issued){await audit(plan.created_by, 'AUTO_GRANT_BLUE_BADGE', 'blue_badge_grant', id, { user_id: user.id, plan_id: plan.id, expires_at: expires, criteria: normalized.value });result.issued++;}
    }
  }
  return result;
}
