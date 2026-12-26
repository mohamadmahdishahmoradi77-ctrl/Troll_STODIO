import mysql from 'mysql2/promise';

const url = process.env.MYSQL_URL ? new URL(process.env.MYSQL_URL) : null;
const host = url?.hostname || process.env.MYSQL_HOST || '127.0.0.1';
const port = Number(url?.port || process.env.MYSQL_PORT || 3306);
const database = decodeURIComponent(url?.pathname.replace(/^\//, '') || process.env.MYSQL_DATABASE || process.env.DB_NAME || '');
const user = url ? decodeURIComponent(url.username) : (process.env.MYSQL_USER || process.env.DB_USER);
const password = url ? decodeURIComponent(url.password) : (process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || '');

if (!database || !user) {
  console.error('Set MYSQL_DATABASE and MYSQL_USER, or provide MYSQL_URL.');
  process.exit(2);
}

const requiredTables = [
  'users', 'sessions', 'password_resets', 'user_settings', 'games', 'packs', 'pack_games', 'tutorial_packs', 'pack_ownership',
  'pack_content_entitlements', 'game_downloads', 'news', 'tutorials', 'free_content', 'favorites', 'orders', 'tickets', 'ticket_messages',
  'broken_links', 'notifications', 'ratings', 'reviews', 'review_reports', 'pack_ratings', 'pack_reviews', 'pack_review_reports',
  'audit_logs', 'site_status', 'site_settings', 'images', 'analytics_events', 'push_subscriptions', 'backups', 'user_restrictions',
  'user_moderation_events', 'owner_reports', 'owner_report_messages', 'achievements', 'user_achievements', 'recently_viewed',
  'admin_permission_profiles', 'admin_permissions', 'vip_plans', 'vip_grants', 'blue_badge_plans', 'blue_badge_grants',
  'blue_badge_requests', 'blue_badge_events', 'incentive_plans', 'incentive_participations', 'incentive_reward_grants',
  'incentive_reward_events', 'rubika_bot_links', 'rubika_link_codes', 'rubika_bot_queue', 'rubika_bot_actions',
  'rubika_bot_delete_confirmations', 'telegram_bot_links', 'telegram_link_codes', 'telegram_bot_actions', 'club_profiles', 'club_xp_ledger', 'club_coin_wallets', 'club_coin_ledger', 'club_level_rules', 'club_badge_families', 'club_store_items', 'club_store_orders', 'club_store_order_events', 'club_events', 'club_event_registrations', 'club_level_history'
];

// Columns used by authentication, account recovery, authorization, orders, moderation and payment flows.
const requiredColumns = {
  users: ['id','username','email','password_hash','role','status'],
  sessions: ['id','user_id','expires_at','revoked_at'],
  password_resets: ['id','user_id','token_hash','expires_at','used_at'],
  games: ['id','name','status','access_level','access_mode','created_at'],
  packs: ['id','name','status','access_level','price'],
  news: ['id','title','status','access_level'],
  tutorials: ['id','title','status','access_level','access_mode','private_url'],
  orders: ['id','user_id','item_type','item_id','item_name','amount','status','gateway','authority','ref_id','paid_at','entitlement_snapshot_json','vip_checkout_key','delivery_code','delivery_channel','delivery_status','delivery_requested_at','delivery_reviewed_at','delivery_reviewed_by'],
  tickets: ['id','user_id','subject','status'],
  ticket_messages: ['id','ticket_id','user_id','message'],
  images: ['id','owner_id','path','mime_type','optimized_webp','optimized_avif'],
  push_subscriptions: ['id','user_id','endpoint','endpoint_hash','p256dh','auth'],
  user_restrictions: ['user_id','blocked_until','reason'],
  user_moderation_events: ['id','user_id','action'],
  owner_reports: ['id','admin_user_id','status'],
  owner_report_messages: ['id','report_id','sender_user_id','message'],
  incentive_plans: ['id','title','description','status','start_mode','verification_mode','request_mode','issuance_mode','reward_type','reward_config_json','criteria_json','starts_at','ends_at','participant_limit','participant_count','reward_limit','reward_count','image_id'],
  incentive_participations: ['id','plan_id','user_id','status','config_snapshot_json','reward_status','request_note','review_note','reviewed_by','reviewed_at','claimed_at','reward_slot_reserved_at'],
  incentive_reward_grants: ['id','participation_id','reward_kind','grant_id','status','detail_json'],
  incentive_reward_events: ['id','participation_id','actor_id','event_type','from_status','to_status','note','metadata_json','created_at'],
  vip_plans: ['id','name','default_duration_days','price_amount','permissions_json','version','reward_request_mode','reward_issuance_mode'],
  vip_grants: ['id','user_id','plan_id','incentive_participation_id','purchase_order_id','plan_snapshot_json','source','status','starts_at','expires_at','permissions_json','issued_by','revoked_at'],
  blue_badge_plans: ['id','name','status','issuance_method','renewal_policy','criteria_json','loss_behavior','created_by','version'],
  blue_badge_grants: ['id','user_id','plan_id','incentive_participation_id','request_id','automation_key','eligibility_lost_at','plan_snapshot_json','source','status','starts_at','expires_at','issued_by','revoked_at'],
  blue_badge_requests: ['id','user_id','plan_id','grant_id','pending_key','plan_snapshot_json','status','request_note','reviewed_by','reviewed_at','review_note'],
  blue_badge_events: ['id','grant_id','request_id','user_id','plan_id','actor_id','event_type','from_status','to_status','note','metadata_json','created_at'],
  rubika_bot_queue: ['message_id','chat_id','sender_id','status','attempts'],
  telegram_bot_actions: ['update_id','action_type','result_id','result_value'],
  free_content: ['id','title','slug','content_type','file_url','status','created_by'],
  game_downloads: ['id','game_id','label','private_url','status','created_by'],
  tutorial_packs: ['pack_id','tutorial_id'],
  pack_ownership: ['user_id','pack_id','payment_order_id','purchased_at'],
  pack_content_entitlements: ['user_id','content_type','content_id','source_pack_id','payment_order_id','granted_at'],
  admin_permission_profiles: ['admin_user_id','configured_by','updated_at'],
  admin_permissions: ['admin_user_id','permission_key','granted_by'],
  notifications: ['id','user_id','type','title','body','event_key','read_at'],
  analytics_events: ['id','user_id','event_name','page','meta','created_at'],
  club_profiles: ['user_id','xp_balance','current_level','blue_badge_awarded_at'],
  club_xp_ledger: ['id','user_id','amount','source_type','source_id','idempotency_key'],
  club_coin_wallets: ['user_id','balance'],
  club_coin_ledger: ['id','user_id','amount','balance_after','transaction_type','idempotency_key'],
  club_level_rules: ['level','xp_required','is_active'],
  club_badge_families: ['family_key','display_name','start_level','end_level'],
  club_store_items: ['id','item_type','catalog_id','coin_price','inventory','purchase_limit','purchase_limit_lock_version','delivery_mode','starts_at','ends_at','status'],
  club_store_orders: ['id','user_id','item_id','item_type','catalog_id','item_name_snapshot','coin_price','status','delivery_mode','idempotency_key','inventory_reserved'],
  club_store_order_events: ['id','order_id','actor_user_id','from_status','to_status','reason','created_at'],
  club_events: ['id','title','description','image_id','starts_at','ends_at','registration_opens_at','registration_closes_at','participant_limit','participant_count','status','created_by'],
  club_event_registrations: ['id','event_id','user_id','status','registered_at','cancelled_at','updated_at'],
  club_level_history: ['id','user_id','previous_level','new_level','xp_balance','source_type','source_id','idempotency_key','actor_id','note','created_at']
};

const requiredIndexes = [
  ['pack_games', 'idx_pack_games_game'], ['news', 'idx_news_published'], ['games', 'idx_games_advanced'],
  ['sessions', 'idx_sessions_user_expiry'], ['password_resets', 'idx_password_resets_user_expiry'],
  ['user_moderation_events', 'idx_user_moderation_events_user'], ['owner_reports', 'idx_owner_reports_admin'],
  ['owner_report_messages', 'idx_owner_report_messages_report'], ['incentive_reward_events', 'idx_incentive_reward_events_participation'],
  ['blue_badge_events', 'idx_blue_badge_events_grant'], ['blue_badge_events', 'idx_blue_badge_events_user'], ['blue_badge_events', 'idx_blue_badge_events_request'],
  ['blue_badge_requests', 'uq_blue_badge_requests_pending_key'], ['blue_badge_grants', 'uq_blue_badge_grants_automation_key'],
  ['free_content','idx_free_content_status_category'], ['game_downloads','idx_game_downloads_game_status'],
  ['tutorial_packs','idx_tutorial_packs_tutorial'], ['pack_ownership','idx_pack_ownership_pack'],
  ['pack_content_entitlements','idx_pack_content_entitlements_content'], ['incentive_plans','idx_incentive_plans_status'],
  ['incentive_participations','idx_incentive_participations_user'], ['incentive_participations','idx_incentive_participations_review'],
  ['vip_grants','idx_vip_grants_user_status'], ['blue_badge_grants','idx_blue_badge_grants_user_status'],
  ['blue_badge_requests','idx_blue_badge_requests_status'], ['notifications','uq_notifications_event_key'],
  ['orders','uq_vip_pending_checkout'], ['vip_grants','uq_vip_grant_purchase_order'],
  ['orders','idx_orders_gateway_authority'], ['orders','idx_orders_ref_id'], ['orders','idx_orders_pack_checkout'],
  ['analytics_events','idx_analytics_created_at'], ['orders','idx_orders_analytics_period'],
  ['incentive_reward_events','idx_incentive_reward_events_period'],
  ['club_xp_ledger','idx_club_xp_user_created'], ['club_coin_ledger','idx_club_coin_user_created'],
  ['club_store_items','idx_club_store_status'], ['club_store_orders','idx_club_orders_user'], ['club_store_orders','idx_club_orders_status'], ['club_store_order_events','idx_club_order_events_order'], ['club_events','idx_club_events_status_start'], ['club_events','idx_club_events_registration'], ['club_event_registrations','idx_club_event_reg_user'], ['club_event_registrations','idx_club_event_reg_event'], ['club_level_history','idx_club_level_history_user_created'],
  ['vip_grants','uq_vip_incentive_participation'], ['blue_badge_grants','uq_badge_incentive_participation']
];

const requiredUniqueIndexes = [
  ['pack_ownership',['payment_order_id']],
  ['club_store_items',['item_type','catalog_id']],
  ['club_store_orders',['idempotency_key']],
  ['club_xp_ledger',['idempotency_key']],
  ['club_coin_ledger',['idempotency_key']],
  ['club_event_registrations',['event_id','user_id']],
  ['club_level_history',['idempotency_key']],
  ['incentive_reward_grants',['participation_id','reward_kind']],
  ['vip_grants',['purchase_order_id']],
  ['vip_grants',['incentive_participation_id']],
  ['blue_badge_grants',['automation_key']],
  ['blue_badge_grants',['incentive_participation_id']],
  ['blue_badge_requests',['pending_key']],
  ['orders',['vip_checkout_key']],
  ['orders',['delivery_code']],
  ['notifications',['event_key']]
];

const pool = mysql.createPool({
  host, port, database, user, password, waitForConnections: true, connectionLimit: 1, charset: 'utf8mb4',
  connectTimeout: 8000
});

try {
  const [tableRows] = await pool.query('SELECT table_name FROM information_schema.tables WHERE table_schema=?', [database]);
  const foundTables = new Set(tableRows.map(row => row.TABLE_NAME || row.table_name));
  const missingTables = requiredTables.filter(table => !foundTables.has(table));

  const [columnRows] = await pool.query('SELECT table_name, column_name FROM information_schema.columns WHERE table_schema=?', [database]);
  const foundColumns = new Map();
  for (const row of columnRows) {
    const table = row.TABLE_NAME || row.table_name;
    const column = row.COLUMN_NAME || row.column_name;
    if (!foundColumns.has(table)) foundColumns.set(table, new Set());
    foundColumns.get(table).add(column);
  }
  const missingColumns = [];
  for (const [table, columns] of Object.entries(requiredColumns)) {
    for (const column of columns) if (!foundColumns.get(table)?.has(column)) missingColumns.push(`${table}.${column}`);
  }

  const [indexRows] = await pool.query('SELECT table_name,index_name,column_name,non_unique,seq_in_index FROM information_schema.statistics WHERE table_schema=? ORDER BY table_name,index_name,seq_in_index', [database]);
  const foundIndexes = new Set(indexRows.map(row => `${row.TABLE_NAME || row.table_name}.${row.INDEX_NAME || row.index_name}`));
  const missingIndexes = requiredIndexes.map(([table, index]) => `${table}.${index}`).filter(index => !foundIndexes.has(index));
  const indexGroups = new Map();
  for (const row of indexRows) {
    if (Number(row.NON_UNIQUE ?? row.non_unique) !== 0) continue;
    const table = row.TABLE_NAME || row.table_name, name = row.INDEX_NAME || row.index_name;
    const key = `${table}.${name}`;
    if (!indexGroups.has(key)) indexGroups.set(key, []);
    indexGroups.get(key).push({position:Number(row.SEQ_IN_INDEX ?? row.seq_in_index),column:row.COLUMN_NAME || row.column_name});
  }
  const missingUniqueIndexes = requiredUniqueIndexes.filter(([table,columns]) => ![...indexGroups.entries()].some(([key,parts]) => key.startsWith(`${table}.`) && parts.sort((a,b)=>a.position-b.position).map(x=>x.column).join('|')===columns.join('|'))).map(([table,columns])=>`${table}(${columns.join(',')})`);
  const oversizedSearchIndex = foundIndexes.has('games.idx_games_search');

  const [schemaRows] = await pool.query('SELECT DEFAULT_CHARACTER_SET_NAME AS charset_name, DEFAULT_COLLATION_NAME AS collation_name FROM information_schema.schemata WHERE SCHEMA_NAME=?', [database]);
  const charset = schemaRows[0] || null;
  const charsetIsUtf8mb4 = Boolean(charset?.charset_name?.toLowerCase().startsWith('utf8mb4'));
  const result = {
    ok: missingTables.length === 0 && missingColumns.length === 0 && missingIndexes.length === 0 && missingUniqueIndexes.length === 0 && !oversizedSearchIndex && charsetIsUtf8mb4,
    tableCount: foundTables.size,
    missingTables,
    missingColumns,
    missingIndexes,
    missingUniqueIndexes,
    oversizedSearchIndex,
    charset,
    charsetIsUtf8mb4
  };
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
} catch (error) {
  console.error(`MySQL schema check failed: ${error.code || error.name || 'ERROR'}: ${error.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
