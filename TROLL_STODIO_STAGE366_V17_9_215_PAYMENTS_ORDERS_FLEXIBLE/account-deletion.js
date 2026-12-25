const imageReferencePredicate = alias => `(
  ${alias}.id IN (SELECT image_id FROM incentive_plans WHERE image_id IS NOT NULL)
  OR EXISTS (SELECT 1 FROM games g WHERE g.img IN (${alias}.path,${alias}.optimized_webp,${alias}.optimized_avif))
  OR EXISTS (SELECT 1 FROM packs p WHERE p.img IN (${alias}.path,${alias}.optimized_webp,${alias}.optimized_avif))
  OR EXISTS (SELECT 1 FROM news n WHERE n.img IN (${alias}.path,${alias}.optimized_webp,${alias}.optimized_avif))
  OR EXISTS (SELECT 1 FROM tutorials t WHERE t.img IN (${alias}.path,${alias}.optimized_webp,${alias}.optimized_avif))
  OR EXISTS (SELECT 1 FROM free_content f WHERE f.thumbnail_url IN (${alias}.path,${alias}.optimized_webp,${alias}.optimized_avif))
  OR EXISTS (SELECT 1 FROM club_badge_families b WHERE b.reference_image_url IN (${alias}.path,${alias}.optimized_webp,${alias}.optimized_avif))
  OR EXISTS (SELECT 1 FROM users u WHERE u.id<>? AND u.avatar_url IN (${alias}.path,${alias}.optimized_webp,${alias}.optimized_avif))
)`;

const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function redactAuditMetadata(metadata, identifiers = {}) {
  if (metadata == null || metadata === '') return metadata ?? null;
  const sensitive = [identifiers.userId, identifiers.email, identifiers.username]
    .filter(value => typeof value === 'string' && value.length >= 3)
    .map(value => String(value));
  if (!sensitive.length) return metadata;
  const redactText = value => {
    let result = String(value);
    for (const value of sensitive) {
      result = result.replace(new RegExp(escapeRegExp(value), 'gi'), '[deleted]');
    }
    return result;
  };
  try {
    const parsed = JSON.parse(String(metadata));
    const visit = value => {
      if (typeof value === 'string') return redactText(value);
      if (Array.isArray(value)) return value.map(visit);
      if (value && typeof value === 'object') {
        const next = {};
        for (const [key, child] of Object.entries(value)) next[key] = visit(child);
        return next;
      }
      return value;
    };
    return JSON.stringify(visit(parsed));
  } catch {
    return redactText(metadata);
  }
}

/** Remove or anonymize account-owned references inside the caller's transaction.
 * Referenced media is detached from its former owner, not deleted. */
export async function cleanupAccountReferences(tx, userId, ownerId, identifiers = {}) {
  if (!tx || !userId || !ownerId || String(userId) === String(ownerId)) {
    throw new Error('ACCOUNT_CLEANUP_OWNER_REQUIRED');
  }

  const imageRows = await tx.all(
    `SELECT i.path,i.optimized_webp,i.optimized_avif FROM images i WHERE i.owner_id=? AND NOT ${imageReferencePredicate('i')}`,
    [userId, userId]
  );
  await tx.run(
    `UPDATE images SET owner_id=NULL WHERE owner_id=? AND ${imageReferencePredicate('images')}`,
    [userId, userId]
  );
  await tx.run('DELETE FROM images WHERE owner_id=?', [userId]);

  const metadataIdentifiers = [userId, identifiers.email, identifiers.username].filter(value => typeof value === 'string' && value.length >= 3);
  const metadataSearch = metadataIdentifiers.map(() => "INSTR(COALESCE(metadata,''),?)>0");
  const auditWhere = ['admin_user_id=?','entity_id=?',...metadataSearch].join(' OR ');
  const auditRows = await tx.all(`SELECT id,entity_id,metadata FROM audit_logs WHERE ${auditWhere}`, [userId,userId,...metadataIdentifiers]);
  for (const row of auditRows) {
    const subjectDeleted = String(row.entity_id || '') === String(userId);
    const metadata = subjectDeleted ? JSON.stringify({redacted:'account_deleted'}) : redactAuditMetadata(row.metadata,{userId,email:identifiers.email,username:identifiers.username});
    await tx.run('UPDATE audit_logs SET admin_user_id=CASE WHEN admin_user_id=? THEN NULL ELSE admin_user_id END,entity_id=CASE WHEN entity_id=? THEN NULL ELSE entity_id END,metadata=? WHERE id=?', [userId,userId,metadata,row.id]);
  }

  await tx.run('UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=? AND revoked_at IS NULL', [userId]);
  await tx.run('DELETE FROM sessions WHERE user_id=?', [userId]);
  await tx.run('DELETE FROM pack_content_entitlements WHERE user_id=?', [userId]);
  await tx.run('DELETE FROM pack_ownership WHERE user_id=?', [userId]);

  const ownerAssignments = [
    ['incentive_plans','created_by'], ['vip_plans','created_by'], ['blue_badge_plans','created_by'],
    ['club_store_items','created_by'], ['vip_grants','issued_by'], ['blue_badge_grants','issued_by'],
    ['admin_permission_profiles','configured_by'], ['admin_permissions','granted_by']
  ];
  for (const [table, column] of ownerAssignments) {
    await tx.run(`UPDATE ${table} SET ${column}=? WHERE ${column}=?`, [ownerId, userId]);
  }

  const nullableReferences = [
    ['incentive_plans','approved_by'], ['incentive_participations','reviewed_by'],
    ['blue_badge_requests','reviewed_by'], ['user_restrictions','created_by'],
    ['packs','created_by'], ['free_content','created_by'], ['game_downloads','created_by']
  ];
  for (const [table, column] of nullableReferences) {
    await tx.run(`UPDATE ${table} SET ${column}=NULL WHERE ${column}=?`, [userId]);
  }

  await tx.run(
    'DELETE FROM rubika_bot_actions WHERE message_id IN (SELECT message_id FROM rubika_bot_queue WHERE chat_id IN (SELECT chat_id FROM rubika_bot_links WHERE user_id=?))',
    [userId]
  );
  await tx.run(
    'DELETE FROM rubika_bot_delete_confirmations WHERE chat_id IN (SELECT chat_id FROM rubika_bot_links WHERE user_id=?)',
    [userId]
  );
  await tx.run(
    'DELETE FROM rubika_bot_queue WHERE chat_id IN (SELECT chat_id FROM rubika_bot_links WHERE user_id=?)',
    [userId]
  );
  await tx.run('DELETE FROM telegram_link_codes WHERE user_id=?', [userId]);

  return imageRows;
}
