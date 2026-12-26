import { isDuplicateColumnError, isDuplicateIndexError } from './mysql-errors.js';
import { normalizeMysqlSql } from './mysql-sql.js';
import { createHash } from 'node:crypto';
import mysql from 'mysql2/promise';

const mysqlEnabled = Boolean(process.env.MYSQL_URL || process.env.MYSQL_HOST || process.env.MYSQL_DATABASE);
const postgresEnabled = Boolean(process.env.DATABASE_URL) && !mysqlEnabled;
if(process.env.NODE_ENV==='production' && !mysqlEnabled) throw new Error('MySQL configuration is required in production');
let sqlite, pool;

// The schema uses VARCHAR for identifiers/short searchable fields so it works with
// MySQL primary keys and indexes, while long user content remains TEXT.
const schema = `
CREATE TABLE IF NOT EXISTS users (
 id VARCHAR(191) PRIMARY KEY, username VARCHAR(191) NOT NULL UNIQUE, email VARCHAR(191) NOT NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL, role VARCHAR(30) NOT NULL DEFAULT 'user', status VARCHAR(30) NOT NULL DEFAULT 'active',
 avatar_url VARCHAR(1000), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
 id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, expires_at TIMESTAMP NOT NULL, revoked_at TIMESTAMP NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS password_resets (
 id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, token_hash VARCHAR(255) NOT NULL UNIQUE, expires_at TIMESTAMP NOT NULL,
 used_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS user_settings (
 user_id VARCHAR(191) PRIMARY KEY, support_notifications TINYINT NOT NULL DEFAULT 1,
 order_notifications TINYINT NOT NULL DEFAULT 1, content_notifications TINYINT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS games (
 id VARCHAR(191) PRIMARY KEY, name VARCHAR(255) NOT NULL, short_description TEXT, description TEXT, img VARCHAR(1000),
 platform VARCHAR(100), console VARCHAR(100), genre VARCHAR(100), year INTEGER, version VARCHAR(100), tags VARCHAR(500), pack VARCHAR(191),
 link VARCHAR(2000), status VARCHAR(30) NOT NULL DEFAULT 'published', access_level VARCHAR(20) NOT NULL DEFAULT 'public', access_mode VARCHAR(20) NOT NULL DEFAULT 'public', created_by VARCHAR(191), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS packs (
 id VARCHAR(191) PRIMARY KEY, name VARCHAR(255) NOT NULL, short TEXT, description TEXT, img VARCHAR(1000), price INTEGER DEFAULT 0,
 old_price INTEGER DEFAULT 0, status VARCHAR(30) NOT NULL DEFAULT 'published', access_level VARCHAR(20) NOT NULL DEFAULT 'public', link VARCHAR(2000), created_by VARCHAR(191), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS pack_games (pack_id VARCHAR(191) NOT NULL, game_id VARCHAR(191) NOT NULL, PRIMARY KEY(pack_id,game_id));
CREATE INDEX IF NOT EXISTS idx_pack_games_game ON pack_games(game_id);
CREATE TABLE IF NOT EXISTS tutorial_packs (pack_id VARCHAR(191) NOT NULL, tutorial_id VARCHAR(191) NOT NULL, PRIMARY KEY(pack_id,tutorial_id));
CREATE INDEX IF NOT EXISTS idx_tutorial_packs_tutorial ON tutorial_packs(tutorial_id);
CREATE TABLE IF NOT EXISTS pack_ownership (user_id VARCHAR(191) NOT NULL, pack_id VARCHAR(191) NOT NULL, payment_order_id VARCHAR(191) NOT NULL, purchased_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,pack_id), UNIQUE(payment_order_id));
CREATE INDEX IF NOT EXISTS idx_pack_ownership_pack ON pack_ownership(pack_id,purchased_at);
CREATE TABLE IF NOT EXISTS pack_content_entitlements (user_id VARCHAR(191) NOT NULL, content_type VARCHAR(30) NOT NULL, content_id VARCHAR(191) NOT NULL, source_pack_id VARCHAR(191) NOT NULL, payment_order_id VARCHAR(191) NOT NULL, granted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,content_type,content_id,source_pack_id));
CREATE INDEX IF NOT EXISTS idx_pack_content_entitlements_content ON pack_content_entitlements(content_type,content_id,user_id);
CREATE TABLE IF NOT EXISTS game_downloads (id VARCHAR(191) PRIMARY KEY, game_id VARCHAR(191) NOT NULL, label VARCHAR(200) NOT NULL, private_url VARCHAR(2000) NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'active', created_by VARCHAR(191), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_game_downloads_game_status ON game_downloads(game_id,status);
CREATE TABLE IF NOT EXISTS news (
 id VARCHAR(191) PRIMARY KEY, title VARCHAR(500) NOT NULL, summary TEXT, content TEXT, img VARCHAR(1000), published_at TIMESTAMP NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'published', access_level VARCHAR(20) NOT NULL DEFAULT 'public', created_by VARCHAR(191), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_news_published ON news(status,published_at,created_at);
CREATE TABLE IF NOT EXISTS tutorials (
 id VARCHAR(191) PRIMARY KEY, title VARCHAR(500) NOT NULL, content TEXT, category VARCHAR(100), img VARCHAR(1000), published_at TIMESTAMP NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'published', access_level VARCHAR(20) NOT NULL DEFAULT 'public', access_mode VARCHAR(20) NOT NULL DEFAULT 'public', private_url VARCHAR(2000) NULL, created_by VARCHAR(191), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS free_content (id VARCHAR(191) PRIMARY KEY, title VARCHAR(300) NOT NULL, slug VARCHAR(191) NOT NULL UNIQUE, description TEXT, category VARCHAR(100), content TEXT, content_type VARCHAR(40) NOT NULL DEFAULT 'download', file_url VARCHAR(2000), thumbnail_url VARCHAR(1000), status VARCHAR(30) NOT NULL DEFAULT 'draft', sort_order INTEGER NOT NULL DEFAULT 0, created_by VARCHAR(191), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_free_content_status_category ON free_content(status,category,sort_order,created_at);
CREATE TABLE IF NOT EXISTS favorites (user_id VARCHAR(191) NOT NULL, game_id VARCHAR(191) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,game_id));
CREATE TABLE IF NOT EXISTS orders (
 id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191), customer_name VARCHAR(255), customer_contact VARCHAR(500), item_type VARCHAR(100) NOT NULL, item_id VARCHAR(191) NOT NULL,
 item_name VARCHAR(500), amount BIGINT DEFAULT 0, entitlement_snapshot_json TEXT NULL, vip_checkout_key VARCHAR(400) NULL, status VARCHAR(30) NOT NULL DEFAULT 'pending', receipt VARCHAR(2000), note TEXT,
 approved_at TIMESTAMP NULL, approved_by VARCHAR(191), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tickets (
 id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, subject VARCHAR(500) NOT NULL, type VARCHAR(100) NOT NULL, description TEXT NOT NULL,
 game_id VARCHAR(191), pack_id VARCHAR(191), priority VARCHAR(30) NOT NULL DEFAULT 'normal', status VARCHAR(30) NOT NULL DEFAULT 'investigating', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ticket_messages (id VARCHAR(191) PRIMARY KEY, ticket_id VARCHAR(191) NOT NULL, user_id VARCHAR(191), is_admin TINYINT NOT NULL DEFAULT 0, message TEXT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS broken_links (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191), game_id VARCHAR(191), pack_id VARCHAR(191), url VARCHAR(2000), reason VARCHAR(1000) NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'open', admin_note TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS notifications (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191), type VARCHAR(100) NOT NULL, title VARCHAR(500) NOT NULL, body TEXT, event_key VARCHAR(191) NULL, read_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS ratings (user_id VARCHAR(191) NOT NULL, game_id VARCHAR(191) NOT NULL, rating INTEGER NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,game_id));
CREATE TABLE IF NOT EXISTS reviews (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, game_id VARCHAR(191) NOT NULL, body TEXT NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'pending', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS review_reports (id VARCHAR(191) PRIMARY KEY, review_id VARCHAR(191) NOT NULL, user_id VARCHAR(191) NOT NULL, reason VARCHAR(1000) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS pack_ratings (user_id VARCHAR(191) NOT NULL, pack_id VARCHAR(191) NOT NULL, rating INTEGER NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,pack_id));
CREATE TABLE IF NOT EXISTS pack_reviews (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, pack_id VARCHAR(191) NOT NULL, body TEXT NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'pending', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS pack_review_reports (id VARCHAR(191) PRIMARY KEY, review_id VARCHAR(191) NOT NULL, user_id VARCHAR(191) NOT NULL, reason VARCHAR(1000) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_pack_reviews_pack ON pack_reviews(pack_id,status);
CREATE INDEX IF NOT EXISTS idx_pack_review_reports_review ON pack_review_reports(review_id);
CREATE TABLE IF NOT EXISTS audit_logs (id VARCHAR(191) PRIMARY KEY, admin_user_id VARCHAR(191), action VARCHAR(100) NOT NULL, entity_type VARCHAR(100), entity_id VARCHAR(191), metadata TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS site_status (\`key\` VARCHAR(191) PRIMARY KEY, status VARCHAR(30) NOT NULL, message TEXT, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS site_settings (\`key\` VARCHAR(191) PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS images (id VARCHAR(191) PRIMARY KEY, owner_id VARCHAR(191), filename VARCHAR(500), mime_type VARCHAR(150), size INTEGER, path VARCHAR(2000), optimized_webp VARCHAR(2000), optimized_avif VARCHAR(2000), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS analytics_events (id VARCHAR(191) PRIMARY KEY,user_id VARCHAR(191),event_name VARCHAR(100) NOT NULL,page VARCHAR(500),meta TEXT,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS push_subscriptions (id VARCHAR(191) PRIMARY KEY,user_id VARCHAR(191) NOT NULL,endpoint VARCHAR(2000) NOT NULL,endpoint_hash CHAR(64) NULL UNIQUE,p256dh VARCHAR(500) NOT NULL,auth VARCHAR(500) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS backups (id VARCHAR(191) PRIMARY KEY, filename VARCHAR(500) NOT NULL, path VARCHAR(2000) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS user_restrictions (user_id VARCHAR(191) PRIMARY KEY, blocked_until TIMESTAMP NOT NULL, reason TEXT NOT NULL, created_by VARCHAR(191), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS user_moderation_events (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, actor_user_id VARCHAR(191), action VARCHAR(50) NOT NULL, reason TEXT, duration_days INTEGER, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS owner_reports (id VARCHAR(191) PRIMARY KEY, admin_user_id VARCHAR(191) NOT NULL, title VARCHAR(255) NOT NULL, category VARCHAR(50) NOT NULL, priority VARCHAR(20) NOT NULL DEFAULT 'normal', status VARCHAR(30) NOT NULL DEFAULT 'new', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS owner_report_messages (id VARCHAR(191) PRIMARY KEY, report_id VARCHAR(191) NOT NULL, sender_user_id VARCHAR(191) NOT NULL, message TEXT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_user_moderation_events_user ON user_moderation_events(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_owner_reports_admin ON owner_reports(admin_user_id,updated_at);
CREATE INDEX IF NOT EXISTS idx_owner_report_messages_report ON owner_report_messages(report_id,created_at);
CREATE TABLE IF NOT EXISTS achievements (id VARCHAR(191) PRIMARY KEY, code VARCHAR(100) NOT NULL UNIQUE, name VARCHAR(200) NOT NULL, description VARCHAR(500) NOT NULL, icon VARCHAR(20) NOT NULL DEFAULT '🏆', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS user_achievements (user_id VARCHAR(191) NOT NULL, achievement_id VARCHAR(191) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,achievement_id));
CREATE TABLE IF NOT EXISTS recently_viewed (user_id VARCHAR(191) NOT NULL, game_id VARCHAR(191) NOT NULL, viewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,game_id));
CREATE TABLE IF NOT EXISTS admin_permission_profiles (admin_user_id VARCHAR(191) PRIMARY KEY, configured_by VARCHAR(191) NOT NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS admin_permissions (admin_user_id VARCHAR(191) NOT NULL, permission_key VARCHAR(100) NOT NULL, granted_by VARCHAR(191) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(admin_user_id,permission_key));
CREATE TABLE IF NOT EXISTS vip_plans (id VARCHAR(191) PRIMARY KEY, name VARCHAR(200) NOT NULL, description TEXT, status VARCHAR(30) NOT NULL DEFAULT 'active', default_duration_days INTEGER, price_amount BIGINT NOT NULL DEFAULT 0, reward_request_mode VARCHAR(20) NOT NULL DEFAULT 'automatic', reward_issuance_mode VARCHAR(20) NOT NULL DEFAULT 'automatic', permissions_json TEXT NOT NULL, created_by VARCHAR(191) NOT NULL, version INT NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS vip_grants (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, plan_id VARCHAR(191), incentive_participation_id VARCHAR(191) NULL, purchase_order_id VARCHAR(191) NULL, plan_snapshot_json TEXT NULL, source VARCHAR(50) NOT NULL DEFAULT 'owner', status VARCHAR(30) NOT NULL DEFAULT 'active', starts_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at TIMESTAMP NULL, permissions_json TEXT NOT NULL, issued_by VARCHAR(191) NOT NULL, revoked_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS blue_badge_plans (id VARCHAR(191) PRIMARY KEY, name VARCHAR(200) NOT NULL, description TEXT, status VARCHAR(30) NOT NULL DEFAULT 'active', issuance_method VARCHAR(40) NOT NULL DEFAULT 'request_review', renewal_policy VARCHAR(40) NOT NULL DEFAULT 'owner_only', criteria_json TEXT NOT NULL, loss_behavior VARCHAR(40) NOT NULL DEFAULT 'owner_review', created_by VARCHAR(191) NOT NULL, version INT NOT NULL DEFAULT 1, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS blue_badge_grants (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, plan_id VARCHAR(191), incentive_participation_id VARCHAR(191) NULL, request_id VARCHAR(191) NULL, automation_key VARCHAR(64) NULL, eligibility_lost_at TIMESTAMP NULL, plan_snapshot_json TEXT NULL, source VARCHAR(50) NOT NULL DEFAULT 'owner', status VARCHAR(30) NOT NULL DEFAULT 'active', starts_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at TIMESTAMP NULL, issued_by VARCHAR(191) NOT NULL, revoked_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS blue_badge_requests (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, plan_id VARCHAR(191) NOT NULL, grant_id VARCHAR(191) NULL, pending_key VARCHAR(64) NULL, plan_snapshot_json TEXT NULL, status VARCHAR(30) NOT NULL DEFAULT 'pending', request_note TEXT, reviewed_by VARCHAR(191), reviewed_at TIMESTAMP NULL, review_note TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS blue_badge_events (id VARCHAR(191) PRIMARY KEY, grant_id VARCHAR(191), request_id VARCHAR(191), user_id VARCHAR(191) NOT NULL, plan_id VARCHAR(191), actor_id VARCHAR(191), event_type VARCHAR(60) NOT NULL, from_status VARCHAR(30), to_status VARCHAR(30), note TEXT, metadata_json TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS incentive_plans (id VARCHAR(191) PRIMARY KEY, title VARCHAR(200) NOT NULL, description TEXT, status VARCHAR(30) NOT NULL DEFAULT 'pending_approval', start_mode VARCHAR(20) NOT NULL DEFAULT 'manual', verification_mode VARCHAR(20) NOT NULL DEFAULT 'manual', reward_type VARCHAR(40) NOT NULL DEFAULT 'custom', reward_description VARCHAR(500), reward_config_json TEXT, request_mode VARCHAR(20) NOT NULL DEFAULT 'automatic', issuance_mode VARCHAR(20) NOT NULL DEFAULT 'automatic', criteria_json TEXT NOT NULL, starts_at TIMESTAMP NULL, ends_at TIMESTAMP NULL, participant_limit INTEGER, participant_count INTEGER NOT NULL DEFAULT 0, reward_limit INTEGER, reward_count INTEGER NOT NULL DEFAULT 0, image_id VARCHAR(191), created_by VARCHAR(191) NOT NULL, approved_by VARCHAR(191), approved_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS incentive_participations (id VARCHAR(191) PRIMARY KEY, plan_id VARCHAR(191) NOT NULL, user_id VARCHAR(191) NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'in_progress', progress_current INTEGER NOT NULL DEFAULT 0, progress_target INTEGER NOT NULL DEFAULT 1, completion_note TEXT, request_note TEXT, review_note TEXT, reviewed_by VARCHAR(191), reviewed_at TIMESTAMP NULL, claimed_at TIMESTAMP NULL, config_snapshot_json TEXT NULL, reward_status VARCHAR(30) NOT NULL DEFAULT 'not_issued', enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TIMESTAMP NULL, reward_issued_at TIMESTAMP NULL, reward_slot_reserved_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(plan_id,user_id));
CREATE INDEX IF NOT EXISTS idx_incentive_plans_status ON incentive_plans(status,starts_at,ends_at);
CREATE TABLE IF NOT EXISTS incentive_reward_grants (id VARCHAR(191) PRIMARY KEY, participation_id VARCHAR(191) NOT NULL, reward_kind VARCHAR(40) NOT NULL, grant_id VARCHAR(191), status VARCHAR(30) NOT NULL DEFAULT 'pending', detail_json TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(participation_id,reward_kind));
CREATE TABLE IF NOT EXISTS incentive_reward_events (id VARCHAR(191) PRIMARY KEY, participation_id VARCHAR(191) NOT NULL, actor_id VARCHAR(191), event_type VARCHAR(60) NOT NULL, from_status VARCHAR(30), to_status VARCHAR(30), note TEXT, metadata_json TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_incentive_reward_events_participation ON incentive_reward_events(participation_id,created_at);
CREATE INDEX IF NOT EXISTS idx_incentive_participations_user ON incentive_participations(user_id,status);
CREATE INDEX IF NOT EXISTS idx_incentive_participations_review ON incentive_participations(status,updated_at);
CREATE INDEX IF NOT EXISTS idx_vip_grants_user_status ON vip_grants(user_id,status,expires_at);
CREATE INDEX IF NOT EXISTS idx_blue_badge_grants_user_status ON blue_badge_grants(user_id,status,expires_at);
CREATE INDEX IF NOT EXISTS idx_blue_badge_requests_status ON blue_badge_requests(status,created_at);
CREATE INDEX IF NOT EXISTS idx_blue_badge_events_grant ON blue_badge_events(grant_id,created_at);
CREATE INDEX IF NOT EXISTS idx_blue_badge_events_user ON blue_badge_events(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_blue_badge_events_request ON blue_badge_events(request_id,created_at);
CREATE INDEX IF NOT EXISTS idx_user_achievements_user ON user_achievements(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_recently_viewed_user ON recently_viewed(user_id,viewed_at);

CREATE INDEX IF NOT EXISTS idx_games_advanced ON games(status,console,platform,genre,year,pack,created_at);
CREATE INDEX IF NOT EXISTS idx_images_created ON images(created_at,owner_id);
CREATE INDEX IF NOT EXISTS idx_images_owner ON images(owner_id,created_at);
CREATE INDEX IF NOT EXISTS idx_games_name ON games(name);
CREATE INDEX IF NOT EXISTS idx_packs_name ON packs(name);
CREATE INDEX IF NOT EXISTS idx_news_title ON news(title);
CREATE INDEX IF NOT EXISTS idx_tutorials_title ON tutorials(title);
CREATE INDEX IF NOT EXISTS idx_reviews_user ON reviews(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_pack_reviews_user ON pack_reviews(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_pack_checkout ON orders(user_id,item_type,item_id,status,created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_user ON tickets(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_reviews_game ON reviews(game_id,status);
CREATE INDEX IF NOT EXISTS idx_games_status_created ON games(status,created_at);
CREATE INDEX IF NOT EXISTS idx_packs_status_created ON packs(status,created_at);
CREATE INDEX IF NOT EXISTS idx_favorites_user_created ON favorites(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_tickets_user_updated ON tickets(user_id,updated_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user_expiry ON sessions(user_id,expires_at,revoked_at);
CREATE INDEX IF NOT EXISTS idx_password_resets_user_expiry ON password_resets(user_id,expires_at,used_at);
CREATE INDEX IF NOT EXISTS idx_reviews_game_created ON reviews(game_id,status,created_at);
CREATE INDEX IF NOT EXISTS idx_pack_reviews_pack_created ON pack_reviews(pack_id,status,created_at);

CREATE TABLE IF NOT EXISTS club_profiles (user_id VARCHAR(191) PRIMARY KEY, xp_balance BIGINT NOT NULL DEFAULT 0, current_level INT NOT NULL DEFAULT 1, blue_badge_awarded_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS club_xp_ledger (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, amount BIGINT NOT NULL, source_type VARCHAR(40) NOT NULL, source_id VARCHAR(191) NOT NULL, idempotency_key VARCHAR(191) NOT NULL UNIQUE, note VARCHAR(500), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_club_xp_user_created ON club_xp_ledger(user_id,created_at);
CREATE TABLE IF NOT EXISTS club_coin_wallets (user_id VARCHAR(191) PRIMARY KEY, balance BIGINT NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS club_coin_ledger (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, amount BIGINT NOT NULL, balance_after BIGINT NOT NULL, transaction_type VARCHAR(40) NOT NULL, source_type VARCHAR(40) NOT NULL, source_id VARCHAR(191) NOT NULL, idempotency_key VARCHAR(191) NOT NULL UNIQUE, note VARCHAR(500), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_club_coin_user_created ON club_coin_ledger(user_id,created_at);
CREATE TABLE IF NOT EXISTS club_level_rules (level INTEGER PRIMARY KEY, xp_required BIGINT NOT NULL, title VARCHAR(120), is_active INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS club_badge_families (family_key VARCHAR(40) PRIMARY KEY, display_name VARCHAR(120) NOT NULL, start_level INTEGER NOT NULL, end_level INTEGER NOT NULL, reference_image_url VARCHAR(2000), is_active INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS club_store_items (id VARCHAR(191) PRIMARY KEY, item_type VARCHAR(40) NOT NULL, catalog_id VARCHAR(191) NOT NULL, coin_price BIGINT NOT NULL, inventory INTEGER, purchase_limit INTEGER, purchase_limit_lock_version BIGINT NOT NULL DEFAULT 0, delivery_mode VARCHAR(20) NOT NULL DEFAULT 'manual', starts_at TIMESTAMP NULL, ends_at TIMESTAMP NULL, status VARCHAR(20) NOT NULL DEFAULT 'draft', created_by VARCHAR(191) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(item_type,catalog_id));
CREATE INDEX IF NOT EXISTS idx_club_store_status ON club_store_items(status,created_at);
CREATE TABLE IF NOT EXISTS club_store_orders (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, item_id VARCHAR(191) NOT NULL, item_type VARCHAR(40) NOT NULL, catalog_id VARCHAR(191) NOT NULL, item_name_snapshot VARCHAR(500) NOT NULL, coin_price BIGINT NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'pending', delivery_mode VARCHAR(20) NOT NULL, idempotency_key VARCHAR(191) NOT NULL UNIQUE, inventory_reserved INTEGER NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_club_orders_user ON club_store_orders(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_club_orders_status ON club_store_orders(status,created_at);
CREATE TABLE IF NOT EXISTS club_store_order_events (id VARCHAR(191) PRIMARY KEY, order_id VARCHAR(191) NOT NULL, actor_user_id VARCHAR(191), from_status VARCHAR(30), to_status VARCHAR(30) NOT NULL, reason TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_club_order_events_order ON club_store_order_events(order_id,created_at);
CREATE TABLE IF NOT EXISTS club_events (id VARCHAR(191) PRIMARY KEY, title VARCHAR(200) NOT NULL, description TEXT, image_id VARCHAR(191), starts_at TIMESTAMP NULL, ends_at TIMESTAMP NULL, registration_opens_at TIMESTAMP NULL, registration_closes_at TIMESTAMP NULL, participant_limit INTEGER, participant_count INTEGER NOT NULL DEFAULT 0, status VARCHAR(20) NOT NULL DEFAULT 'draft', created_by VARCHAR(191) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_club_events_status_start ON club_events(status,starts_at);
CREATE INDEX IF NOT EXISTS idx_club_events_registration ON club_events(registration_opens_at,registration_closes_at);
CREATE TABLE IF NOT EXISTS club_event_registrations (id VARCHAR(191) PRIMARY KEY, event_id VARCHAR(191) NOT NULL, user_id VARCHAR(191) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'registered', registered_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, cancelled_at TIMESTAMP NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(event_id,user_id));
CREATE INDEX IF NOT EXISTS idx_club_event_reg_user ON club_event_registrations(user_id,status,registered_at);
CREATE INDEX IF NOT EXISTS idx_club_event_reg_event ON club_event_registrations(event_id,status,registered_at);
CREATE TABLE IF NOT EXISTS club_level_history (id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, previous_level INTEGER NOT NULL, new_level INTEGER NOT NULL, xp_balance BIGINT NOT NULL, source_type VARCHAR(40) NOT NULL, source_id VARCHAR(191), idempotency_key VARCHAR(255) NOT NULL UNIQUE, actor_id VARCHAR(191), note VARCHAR(500), created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_club_level_history_user_created ON club_level_history(user_id,created_at,id);
`;

async function mysqlQuery(sql, params=[]) { return pool.query(sql, params); }

function parseMysqlConfig(){
  if(process.env.MYSQL_URL){
    const u = new URL(process.env.MYSQL_URL);
    return {host:u.hostname,port:Number(u.port||3306),user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),database:u.pathname.replace(/^\//,'')};
  }
  return {
    host:process.env.MYSQL_HOST||'127.0.0.1', port:Number(process.env.MYSQL_PORT||3306),
    user:process.env.MYSQL_USER||process.env.DB_USER||'root', password:process.env.MYSQL_PASSWORD||process.env.DB_PASSWORD||'',
    database:process.env.MYSQL_DATABASE||process.env.DB_NAME||'game_troll'
  };
}

async function ensureMysqlSchema(){
  // Create every table first. On an older database, CREATE TABLE IF NOT EXISTS
  // leaves the existing table untouched, so indexes may refer to columns that
  // are added by the compatibility migrations below. Defer all schema indexes
  // until those column migrations have completed.
  const statements = schema.split(';').map(s=>s.trim()).filter(Boolean);
  const tableStatements = statements.filter(s=>/^CREATE TABLE\b/i.test(s));
  const indexStatements = statements
    .filter(s=>/^CREATE INDEX IF NOT EXISTS\b/i.test(s))
    .map(s=>s.replace(/^CREATE INDEX IF NOT EXISTS/i,'CREATE INDEX'));
  for(const statement of tableStatements) await pool.query(statement);
  return indexStatements;
}

async function ensureMysqlIndexes(indexStatements){
  // MySQL does not support CREATE INDEX IF NOT EXISTS on all supported versions.
  for(const statement of indexStatements){
    try { await pool.query(statement); }
    catch(e){
      if(isDuplicateIndexError(e)) continue;
      throw e;
    }
  }
}

if(mysqlEnabled){
  pool = mysql.createPool({...parseMysqlConfig(),waitForConnections:true,connectionLimit:Number(process.env.DB_POOL_SIZE||5),charset:'utf8mb4',supportBigNumbers:true,bigNumberStrings:false});
  await pool.query('SELECT 1');
  const deferredSchemaIndexes = await ensureMysqlSchema();
  const migrations = [
    'ALTER TABLE games ADD COLUMN short_description TEXT',
    'ALTER TABLE games ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT \'published\'',
    'ALTER TABLE games ADD COLUMN tags VARCHAR(500)',
    "ALTER TABLE games ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'public'",
    "ALTER TABLE games ADD COLUMN access_mode VARCHAR(20) NOT NULL DEFAULT 'public'",
    'ALTER TABLE games ADD COLUMN created_by VARCHAR(191)',
    'ALTER TABLE packs ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT \'published\'',
    'ALTER TABLE packs ADD COLUMN description TEXT',
    'ALTER TABLE packs ADD COLUMN old_price INTEGER DEFAULT 0',
    "ALTER TABLE packs ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'public'",
    'ALTER TABLE packs ADD COLUMN created_by VARCHAR(191)',
    'ALTER TABLE news ADD COLUMN summary TEXT',
    'ALTER TABLE news ADD COLUMN content TEXT',
    'ALTER TABLE news ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT \'published\'',
    "ALTER TABLE news ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'public'",
    'ALTER TABLE tutorials ADD COLUMN content TEXT',
    'ALTER TABLE tutorials ADD COLUMN category VARCHAR(100)',
    'ALTER TABLE tutorials ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT \'published\'',
    "ALTER TABLE tutorials ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'public'",
    "ALTER TABLE tutorials ADD COLUMN access_mode VARCHAR(20) NOT NULL DEFAULT 'public'",
    'ALTER TABLE tutorials ADD COLUMN private_url VARCHAR(2000) NULL',
    'ALTER TABLE orders ADD COLUMN gateway VARCHAR(40) NULL',
    'ALTER TABLE orders ADD COLUMN authority VARCHAR(100) NULL',
    'ALTER TABLE orders ADD COLUMN ref_id VARCHAR(100) NULL',
    'ALTER TABLE orders ADD COLUMN entitlement_snapshot_json TEXT NULL',
    'ALTER TABLE orders ADD COLUMN vip_checkout_key VARCHAR(400) NULL',
    'ALTER TABLE notifications ADD COLUMN event_key VARCHAR(191) NULL',
    'ALTER TABLE orders MODIFY amount BIGINT NULL DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN paid_at TIMESTAMP NULL',
    'ALTER TABLE orders ADD COLUMN delivery_code VARCHAR(32) NULL',
    'ALTER TABLE orders ADD COLUMN delivery_channel VARCHAR(40) NULL',
    "ALTER TABLE orders ADD COLUMN delivery_status VARCHAR(30) NOT NULL DEFAULT 'none'",
    'ALTER TABLE orders ADD COLUMN delivery_requested_at TIMESTAMP NULL',
    'ALTER TABLE orders ADD COLUMN delivery_reviewed_at TIMESTAMP NULL',
    'ALTER TABLE orders ADD COLUMN delivery_reviewed_by VARCHAR(191) NULL',
    'ALTER TABLE images ADD COLUMN optimized_webp VARCHAR(2000) NULL',
    'ALTER TABLE images ADD COLUMN optimized_avif VARCHAR(2000) NULL',
    'ALTER TABLE vip_grants ADD COLUMN incentive_participation_id VARCHAR(191) NULL',
    'ALTER TABLE vip_grants ADD COLUMN purchase_order_id VARCHAR(191) NULL',
    'ALTER TABLE vip_plans ADD COLUMN version INT NOT NULL DEFAULT 1',
    'ALTER TABLE vip_grants ADD COLUMN plan_snapshot_json LONGTEXT NULL',
    'ALTER TABLE blue_badge_grants ADD COLUMN incentive_participation_id VARCHAR(191) NULL',
    'ALTER TABLE blue_badge_grants ADD COLUMN request_id VARCHAR(191) NULL',
    'ALTER TABLE blue_badge_grants ADD COLUMN automation_key VARCHAR(64) NULL',
    'ALTER TABLE blue_badge_grants ADD COLUMN eligibility_lost_at TIMESTAMP NULL',
    'ALTER TABLE blue_badge_plans ADD COLUMN version INT NOT NULL DEFAULT 1',
    'ALTER TABLE blue_badge_grants ADD COLUMN plan_snapshot_json TEXT NULL',
    'ALTER TABLE blue_badge_requests ADD COLUMN plan_snapshot_json TEXT NULL',
    'ALTER TABLE blue_badge_requests ADD COLUMN grant_id VARCHAR(191) NULL',
    'ALTER TABLE blue_badge_requests ADD COLUMN pending_key VARCHAR(64) NULL',
    'ALTER TABLE incentive_plans ADD COLUMN reward_config_json TEXT NULL',
    'ALTER TABLE vip_plans ADD COLUMN price_amount BIGINT NOT NULL DEFAULT 0',
    "ALTER TABLE incentive_plans ADD COLUMN request_mode VARCHAR(20) NOT NULL DEFAULT 'automatic'",
    "ALTER TABLE incentive_plans ADD COLUMN issuance_mode VARCHAR(20) NOT NULL DEFAULT 'automatic'",
    'ALTER TABLE incentive_participations ADD COLUMN request_note TEXT NULL',
    'ALTER TABLE incentive_participations ADD COLUMN review_note TEXT NULL',
    'ALTER TABLE incentive_participations ADD COLUMN reviewed_by VARCHAR(191) NULL',
    'ALTER TABLE incentive_participations ADD COLUMN reviewed_at TIMESTAMP NULL',
    'ALTER TABLE incentive_participations ADD COLUMN claimed_at TIMESTAMP NULL',
    'ALTER TABLE incentive_participations ADD COLUMN config_snapshot_json TEXT NULL',
    "ALTER TABLE vip_plans ADD COLUMN reward_request_mode VARCHAR(20) NOT NULL DEFAULT 'automatic'",
    "ALTER TABLE vip_plans ADD COLUMN reward_issuance_mode VARCHAR(20) NOT NULL DEFAULT 'automatic'",
    'ALTER TABLE club_store_items ADD COLUMN starts_at TIMESTAMP NULL',
    'ALTER TABLE club_store_items ADD COLUMN ends_at TIMESTAMP NULL',
    'ALTER TABLE club_store_items ADD COLUMN purchase_limit_lock_version BIGINT NOT NULL DEFAULT 0',
    'ALTER TABLE club_store_orders ADD COLUMN inventory_reserved TINYINT NULL',
    'ALTER TABLE incentive_plans ADD COLUMN participant_limit INT NULL',
    'ALTER TABLE incentive_plans ADD COLUMN participant_count INT NOT NULL DEFAULT 0',
    'ALTER TABLE incentive_plans ADD COLUMN reward_limit INT NULL',
    'ALTER TABLE incentive_plans ADD COLUMN reward_count INT NOT NULL DEFAULT 0',
    'ALTER TABLE incentive_participations ADD COLUMN reward_slot_reserved_at TIMESTAMP NULL',
    'ALTER TABLE incentive_plans ADD COLUMN image_id VARCHAR(191) NULL'
  ];
  for(const q of migrations){ try{await pool.query(q)}catch(e){if(!isDuplicateColumnError(e))throw e} }
  await pool.query("UPDATE incentive_participations SET reward_slot_reserved_at=COALESCE(reward_slot_reserved_at,reward_issued_at,completed_at,created_at) WHERE reward_slot_reserved_at IS NULL AND (reward_issued_at IS NOT NULL OR reward_status IN ('pending_delivery','issued','revoked','expired') OR (status='approved_ready_to_claim' AND reward_status='approved'))");
  await pool.query('UPDATE incentive_plans i SET participant_count=(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=i.id),reward_count=(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=i.id AND p.reward_slot_reserved_at IS NOT NULL)');
  const [notificationEventIndex] = await pool.query("SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='notifications' AND index_name='uq_notifications_event_key'");
  if(!notificationEventIndex.length)await pool.query('CREATE UNIQUE INDEX uq_notifications_event_key ON notifications(event_key)');
  const [vipCheckoutIndex] = await pool.query("SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='orders' AND index_name='uq_vip_pending_checkout'");
  if(!vipCheckoutIndex.length)await pool.query('CREATE UNIQUE INDEX uq_vip_pending_checkout ON orders(vip_checkout_key)');
  const [vipPurchaseIndex] = await pool.query("SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='vip_grants' AND index_name='uq_vip_grant_purchase_order'");
  if(!vipPurchaseIndex.length)await pool.query('CREATE UNIQUE INDEX uq_vip_grant_purchase_order ON vip_grants(purchase_order_id)');
  await pool.query("UPDATE vip_grants g JOIN vip_plans p ON p.id=g.plan_id SET g.plan_snapshot_json=JSON_OBJECT('snapshot_version',1,'plan_version',COALESCE(p.version,1),'plan_id',p.id,'plan_name',p.name,'description',p.description,'default_duration_days',p.default_duration_days,'price_amount',p.price_amount,'permissions',CAST(p.permissions_json AS JSON),'captured_at',g.created_at) WHERE g.plan_snapshot_json IS NULL");
  await pool.query("UPDATE incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id SET p.config_snapshot_json=JSON_OBJECT('snapshot_version',1,'title',i.title,'description',i.description,'start_mode',i.start_mode,'verification_mode',i.verification_mode,'request_mode',i.request_mode,'issuance_mode',i.issuance_mode,'reward_type',i.reward_type,'reward_description',i.reward_description,'reward_config',i.reward_config_json,'criteria',i.criteria_json,'starts_at',i.starts_at,'ends_at',i.ends_at,'captured_at',UTC_TIMESTAMP()) WHERE p.config_snapshot_json IS NULL");
  await pool.query('CREATE TABLE IF NOT EXISTS analytics_events (id VARCHAR(191) PRIMARY KEY,user_id VARCHAR(191) NULL,event_name VARCHAR(100) NOT NULL,page VARCHAR(500),meta TEXT,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  await pool.query('CREATE TABLE IF NOT EXISTS push_subscriptions (id VARCHAR(191) PRIMARY KEY,user_id VARCHAR(191) NOT NULL,endpoint VARCHAR(2000) NOT NULL,endpoint_hash CHAR(64) NULL UNIQUE,p256dh VARCHAR(500) NOT NULL,auth VARCHAR(500) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  // Hash the full endpoint instead of indexing a 2000-character utf8mb4 URL.
  const [hashColumn] = await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='push_subscriptions' AND column_name='endpoint_hash'");
  if(!hashColumn.length) await pool.query('ALTER TABLE push_subscriptions ADD COLUMN endpoint_hash CHAR(64) NULL');
  await pool.query('UPDATE push_subscriptions SET endpoint_hash=SHA2(endpoint,256) WHERE endpoint_hash IS NULL');
  const [hashIndex] = await pool.query("SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='push_subscriptions' AND column_name='endpoint_hash' AND non_unique=0");
  if(!hashIndex.length) await pool.query('CREATE UNIQUE INDEX uq_push_endpoint_hash ON push_subscriptions(endpoint_hash)');
  try{await pool.query('CREATE INDEX idx_analytics_event_date ON analytics_events(event_name,created_at)')}catch(e){if(!isDuplicateIndexError(e))throw e}
  try{await pool.query('CREATE INDEX idx_analytics_created_at ON analytics_events(created_at,event_name)')}catch(e){if(!isDuplicateIndexError(e))throw e}
  try{await pool.query('CREATE INDEX idx_orders_analytics_period ON orders(created_at,status,item_type,gateway)')}catch(e){if(!isDuplicateIndexError(e))throw e}
  try{await pool.query('CREATE INDEX idx_incentive_reward_events_period ON incentive_reward_events(created_at,event_type)')}catch(e){if(!isDuplicateIndexError(e))throw e}
  const paymentIndexes = [
    'CREATE INDEX idx_orders_gateway_authority ON orders(gateway,authority)',
    'CREATE INDEX idx_orders_ref_id ON orders(ref_id)',
    'CREATE UNIQUE INDEX idx_orders_delivery_code ON orders(delivery_code)'
  ];
  for(const q of paymentIndexes){ try{await pool.query(q)}catch(e){if(!isDuplicateIndexError(e))throw e} }
  for(const [table,index] of [['vip_grants','uq_vip_incentive_participation'],['blue_badge_grants','uq_badge_incentive_participation']]){
    const [found]=await pool.query('SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',[table,index]);
    if(!found.length)await pool.query(`CREATE UNIQUE INDEX ${index} ON ${table}(incentive_participation_id)`);
  }
  for(const [index,columns] of [['idx_blue_badge_events_grant','grant_id,created_at'],['idx_blue_badge_events_user','user_id,created_at'],['idx_blue_badge_events_request','request_id,created_at']]){const [found]=await pool.query('SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=\'blue_badge_events\' AND index_name=?',[index]);if(!found.length)await pool.query(`CREATE INDEX ${index} ON blue_badge_events (${columns})`)}
  await pool.query("UPDATE blue_badge_requests r JOIN blue_badge_plans p ON p.id=r.plan_id SET r.plan_snapshot_json=JSON_OBJECT('snapshot_version',1,'plan_version',COALESCE(p.version,1),'name',p.name,'description',p.description,'issuance_method',p.issuance_method,'renewal_policy',p.renewal_policy,'loss_behavior',p.loss_behavior,'criteria',CAST(p.criteria_json AS JSON),'captured_at',r.created_at) WHERE r.plan_snapshot_json IS NULL");
  await pool.query("UPDATE blue_badge_grants g JOIN blue_badge_plans p ON p.id=g.plan_id SET g.plan_snapshot_json=JSON_OBJECT('snapshot_version',1,'plan_version',COALESCE(p.version,1),'name',p.name,'description',p.description,'issuance_method',p.issuance_method,'renewal_policy',p.renewal_policy,'loss_behavior',p.loss_behavior,'criteria',CAST(p.criteria_json AS JSON),'captured_at',g.created_at) WHERE g.plan_snapshot_json IS NULL");
  await pool.query("UPDATE blue_badge_requests r JOIN (SELECT user_id,plan_id,MIN(id) keep_id FROM blue_badge_requests WHERE status='pending' GROUP BY user_id,plan_id HAVING COUNT(*)>1) d ON d.user_id=r.user_id AND d.plan_id=r.plan_id SET r.status='superseded',r.pending_key=NULL,r.reviewed_at=CURRENT_TIMESTAMP,r.review_note=COALESCE(r.review_note,'Duplicate pending request superseded during migration'),r.updated_at=CURRENT_TIMESTAMP WHERE r.status='pending' AND r.id<>d.keep_id");
  await pool.query("UPDATE blue_badge_requests SET pending_key=SHA2(CONCAT(user_id,':',plan_id),256) WHERE status='pending' AND pending_key IS NULL");
  const [badgePendingKeyIndex]=await pool.query("SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='blue_badge_requests' AND index_name='uq_blue_badge_requests_pending_key'");if(!badgePendingKeyIndex.length)await pool.query('CREATE UNIQUE INDEX uq_blue_badge_requests_pending_key ON blue_badge_requests(pending_key)');
  const [badgeAutomationIndex]=await pool.query("SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='blue_badge_grants' AND index_name='uq_blue_badge_grants_automation_key'");if(!badgeAutomationIndex.length)await pool.query('CREATE UNIQUE INDEX uq_blue_badge_grants_automation_key ON blue_badge_grants(automation_key)');
  await ensureMysqlIndexes(deferredSchemaIndexes);
} else if(postgresEnabled){
  // PostgreSQL support is retained only for controlled legacy-data migration/compatibility.
  const pgLib = await import('pg');
  const {Pool} = pgLib.default || pgLib;
  pool = new Pool({connectionString:process.env.DATABASE_URL,max:5,ssl:{rejectUnauthorized:false}});
  await pool.query(schema.replaceAll('VARCHAR(191)','TEXT').replaceAll('VARCHAR(255)','TEXT').replaceAll('VARCHAR(500)','TEXT').replaceAll('VARCHAR(100)','TEXT').replaceAll('VARCHAR(30)','TEXT').replaceAll('VARCHAR(1000)','TEXT').replaceAll('VARCHAR(2000)','TEXT').replaceAll('TINYINT','INTEGER'));
  await pool.query('CREATE INDEX IF NOT EXISTS idx_analytics_created_at ON analytics_events(created_at,event_name)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_orders_analytics_period ON orders(created_at,status,item_type,gateway)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_incentive_reward_events_period ON incentive_reward_events(created_at,event_type)');
  for(const table of ['games','packs','news','tutorials']) await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS access_level VARCHAR(20) NOT NULL DEFAULT 'public'`);
  await pool.query("ALTER TABLE games ADD COLUMN IF NOT EXISTS access_mode VARCHAR(20) NOT NULL DEFAULT 'public'");
  await pool.query("ALTER TABLE tutorials ADD COLUMN IF NOT EXISTS access_mode VARCHAR(20) NOT NULL DEFAULT 'public'");
  await pool.query('ALTER TABLE tutorials ADD COLUMN IF NOT EXISTS private_url VARCHAR(2000) NULL');
  await pool.query('ALTER TABLE club_store_items ADD COLUMN IF NOT EXISTS starts_at TIMESTAMP NULL');
  await pool.query('ALTER TABLE club_store_items ADD COLUMN IF NOT EXISTS ends_at TIMESTAMP NULL');
  await pool.query('ALTER TABLE club_store_items ADD COLUMN IF NOT EXISTS purchase_limit_lock_version BIGINT NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE club_store_orders ADD COLUMN IF NOT EXISTS inventory_reserved INTEGER NULL');
  await pool.query('ALTER TABLE vip_grants ADD COLUMN IF NOT EXISTS incentive_participation_id VARCHAR(191) NULL');
  await pool.query('ALTER TABLE vip_grants ADD COLUMN IF NOT EXISTS purchase_order_id VARCHAR(191) NULL');
  await pool.query('ALTER TABLE vip_plans ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1');
  await pool.query('ALTER TABLE vip_plans ADD COLUMN IF NOT EXISTS price_amount BIGINT NOT NULL DEFAULT 0');
  await pool.query("ALTER TABLE vip_plans ADD COLUMN IF NOT EXISTS reward_request_mode VARCHAR(20) NOT NULL DEFAULT 'automatic'");
  await pool.query("ALTER TABLE vip_plans ADD COLUMN IF NOT EXISTS reward_issuance_mode VARCHAR(20) NOT NULL DEFAULT 'automatic'");
  await pool.query('ALTER TABLE vip_grants ADD COLUMN IF NOT EXISTS plan_snapshot_json TEXT NULL');
  await pool.query("UPDATE vip_grants g SET plan_snapshot_json=json_build_object('snapshot_version',1,'plan_version',COALESCE(p.version,1),'plan_id',p.id,'plan_name',p.name,'description',p.description,'default_duration_days',p.default_duration_days,'price_amount',p.price_amount,'permissions',p.permissions_json::json,'captured_at',g.created_at)::text FROM vip_plans p WHERE p.id=g.plan_id AND g.plan_snapshot_json IS NULL");
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS entitlement_snapshot_json TEXT NULL');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS vip_checkout_key VARCHAR(400) NULL');
  await pool.query('ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_key VARCHAR(191) NULL');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_event_key ON notifications(event_key)');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_pending_checkout ON orders(vip_checkout_key)');
  await pool.query('ALTER TABLE orders ALTER COLUMN amount TYPE BIGINT');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_grant_purchase_order ON vip_grants(purchase_order_id)');
  await pool.query('ALTER TABLE blue_badge_grants ADD COLUMN IF NOT EXISTS incentive_participation_id VARCHAR(191) NULL');
  await pool.query('ALTER TABLE blue_badge_grants ADD COLUMN IF NOT EXISTS request_id VARCHAR(191) NULL');
  await pool.query('ALTER TABLE blue_badge_grants ADD COLUMN IF NOT EXISTS automation_key VARCHAR(64) NULL');
  await pool.query('ALTER TABLE blue_badge_grants ADD COLUMN IF NOT EXISTS eligibility_lost_at TIMESTAMP NULL');
  await pool.query('ALTER TABLE blue_badge_plans ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1');
  await pool.query('ALTER TABLE blue_badge_grants ADD COLUMN IF NOT EXISTS plan_snapshot_json TEXT NULL');
  await pool.query('ALTER TABLE blue_badge_requests ADD COLUMN IF NOT EXISTS plan_snapshot_json TEXT NULL');
  await pool.query("UPDATE blue_badge_requests r SET plan_snapshot_json=json_build_object('snapshot_version',1,'plan_version',COALESCE(p.version,1),'name',p.name,'description',p.description,'issuance_method',p.issuance_method,'renewal_policy',p.renewal_policy,'loss_behavior',p.loss_behavior,'criteria',p.criteria_json::json,'captured_at',r.created_at)::text FROM blue_badge_plans p WHERE p.id=r.plan_id AND r.plan_snapshot_json IS NULL");
  await pool.query("UPDATE blue_badge_grants g SET plan_snapshot_json=json_build_object('snapshot_version',1,'plan_version',COALESCE(p.version,1),'name',p.name,'description',p.description,'issuance_method',p.issuance_method,'renewal_policy',p.renewal_policy,'loss_behavior',p.loss_behavior,'criteria',p.criteria_json::json,'captured_at',g.created_at)::text FROM blue_badge_plans p WHERE p.id=g.plan_id AND g.plan_snapshot_json IS NULL");
  await pool.query('ALTER TABLE blue_badge_requests ADD COLUMN IF NOT EXISTS grant_id VARCHAR(191) NULL');
  await pool.query('ALTER TABLE blue_badge_requests ADD COLUMN IF NOT EXISTS pending_key VARCHAR(64) NULL');
  await pool.query('CREATE TABLE IF NOT EXISTS blue_badge_events (id VARCHAR(191) PRIMARY KEY,grant_id VARCHAR(191),request_id VARCHAR(191),user_id VARCHAR(191) NOT NULL,plan_id VARCHAR(191),actor_id VARCHAR(191),event_type VARCHAR(60) NOT NULL,from_status VARCHAR(30),to_status VARCHAR(30),note TEXT,metadata_json TEXT,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  {const rows=(await pool.query("SELECT id,user_id,plan_id FROM blue_badge_requests WHERE status='pending' ORDER BY created_at,id")).rows;const seen=new Set();for(const row of rows){const key=createHash('sha256').update(`${row.user_id}:${row.plan_id}`).digest('hex');if(seen.has(key))await pool.query("UPDATE blue_badge_requests SET status='superseded',pending_key=NULL,reviewed_at=CURRENT_TIMESTAMP,review_note=COALESCE(review_note,'Duplicate pending request superseded during migration'),updated_at=CURRENT_TIMESTAMP WHERE id=$1",[row.id]);else{seen.add(key);await pool.query('UPDATE blue_badge_requests SET pending_key=$1 WHERE id=$2',[key,row.id])}}}
  await pool.query('CREATE INDEX IF NOT EXISTS idx_blue_badge_events_grant ON blue_badge_events(grant_id,created_at)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_blue_badge_events_user ON blue_badge_events(user_id,created_at)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_blue_badge_events_request ON blue_badge_events(request_id,created_at)');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_blue_badge_requests_pending_key ON blue_badge_requests(pending_key)');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_blue_badge_grants_automation_key ON blue_badge_grants(automation_key)');
  await pool.query('ALTER TABLE incentive_plans ADD COLUMN IF NOT EXISTS reward_config_json TEXT NULL');
  await pool.query('ALTER TABLE incentive_plans ADD COLUMN IF NOT EXISTS participant_limit INTEGER NULL');
  await pool.query('ALTER TABLE incentive_plans ADD COLUMN IF NOT EXISTS participant_count INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE incentive_plans ADD COLUMN IF NOT EXISTS reward_limit INTEGER NULL');
  await pool.query('ALTER TABLE incentive_plans ADD COLUMN IF NOT EXISTS reward_count INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE incentive_participations ADD COLUMN IF NOT EXISTS reward_slot_reserved_at TIMESTAMP NULL');
  await pool.query('ALTER TABLE incentive_plans ADD COLUMN IF NOT EXISTS image_id VARCHAR(191) NULL');
  await pool.query("UPDATE incentive_participations SET reward_slot_reserved_at=COALESCE(reward_slot_reserved_at,reward_issued_at,completed_at,created_at) WHERE reward_slot_reserved_at IS NULL AND (reward_issued_at IS NOT NULL OR reward_status IN ('pending_delivery','issued','revoked','expired') OR (status='approved_ready_to_claim' AND reward_status='approved'))");
  await pool.query('UPDATE incentive_plans i SET participant_count=(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=i.id),reward_count=(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=i.id AND p.reward_slot_reserved_at IS NOT NULL)');
  await pool.query('ALTER TABLE incentive_participations ADD COLUMN IF NOT EXISTS config_snapshot_json TEXT NULL');
  await pool.query("UPDATE incentive_participations p SET config_snapshot_json=json_build_object('snapshot_version',1,'title',i.title,'description',i.description,'start_mode',i.start_mode,'verification_mode',i.verification_mode,'request_mode',i.request_mode,'issuance_mode',i.issuance_mode,'reward_type',i.reward_type,'reward_description',i.reward_description,'reward_config',i.reward_config_json,'criteria',i.criteria_json,'starts_at',i.starts_at,'ends_at',i.ends_at,'captured_at',CURRENT_TIMESTAMP)::text FROM incentive_plans i WHERE i.id=p.plan_id AND p.config_snapshot_json IS NULL");
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_incentive_participation ON vip_grants(incentive_participation_id)');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_badge_incentive_participation ON blue_badge_grants(incentive_participation_id)');
} else {
  const sqliteLib = await import('better-sqlite3');
  const Database = sqliteLib.default || sqliteLib;
  sqlite = new Database(process.env.DB_PATH || './game-troll.sqlite');
  sqlite.pragma('journal_mode = WAL');
  sqlite.exec(schema.replaceAll('TIMESTAMP','TEXT').replaceAll(/VARCHAR\(\d+\)/g,'TEXT').replaceAll('TINYINT','INTEGER'));
  {const cols=sqlite.pragma('table_info(club_store_items)');if(!cols.some(c=>c.name==='starts_at'))sqlite.exec('ALTER TABLE club_store_items ADD COLUMN starts_at TEXT NULL');if(!cols.some(c=>c.name==='ends_at'))sqlite.exec('ALTER TABLE club_store_items ADD COLUMN ends_at TEXT NULL')}
  {const cols=sqlite.pragma('table_info(club_store_items)');if(!cols.some(c=>c.name==='purchase_limit_lock_version'))sqlite.exec('ALTER TABLE club_store_items ADD COLUMN purchase_limit_lock_version BIGINT NOT NULL DEFAULT 0')}
  {const cols=sqlite.pragma('table_info(club_store_orders)');if(!cols.some(c=>c.name==='inventory_reserved'))sqlite.exec('ALTER TABLE club_store_orders ADD COLUMN inventory_reserved INTEGER NULL')}
  for(const table of ['games','packs','news','tutorials']){const cols=sqlite.pragma(`table_info(${table})`);if(!cols.some(c=>c.name==='access_level'))sqlite.exec(`ALTER TABLE ${table} ADD COLUMN access_level TEXT NOT NULL DEFAULT 'public'`)}
  {const cols=sqlite.pragma('table_info(games)');if(!cols.some(c=>c.name==='access_mode'))sqlite.exec("ALTER TABLE games ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'public'")}
  {const cols=sqlite.pragma('table_info(tutorials)');if(!cols.some(c=>c.name==='access_mode'))sqlite.exec("ALTER TABLE tutorials ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'public'")}
  {const cols=sqlite.pragma('table_info(tutorials)');if(!cols.some(c=>c.name==='private_url'))sqlite.exec('ALTER TABLE tutorials ADD COLUMN private_url TEXT NULL')}
  for(const table of ['vip_grants','blue_badge_grants']){const cols=sqlite.pragma(`table_info(${table})`);if(!cols.some(c=>c.name==='incentive_participation_id'))sqlite.exec(`ALTER TABLE ${table} ADD COLUMN incentive_participation_id TEXT NULL`)}
  {const cols=sqlite.pragma('table_info(blue_badge_grants)');if(!cols.some(c=>c.name==='request_id'))sqlite.exec('ALTER TABLE blue_badge_grants ADD COLUMN request_id TEXT NULL');if(!cols.some(c=>c.name==='automation_key'))sqlite.exec('ALTER TABLE blue_badge_grants ADD COLUMN automation_key TEXT NULL');if(!cols.some(c=>c.name==='eligibility_lost_at'))sqlite.exec('ALTER TABLE blue_badge_grants ADD COLUMN eligibility_lost_at TEXT NULL')}
  {const cols=sqlite.pragma('table_info(blue_badge_requests)');if(!cols.some(c=>c.name==='grant_id'))sqlite.exec('ALTER TABLE blue_badge_requests ADD COLUMN grant_id TEXT NULL');if(!cols.some(c=>c.name==='pending_key'))sqlite.exec('ALTER TABLE blue_badge_requests ADD COLUMN pending_key TEXT NULL')}
  {const cols=sqlite.pragma('table_info(blue_badge_plans)');if(!cols.some(c=>c.name==='version'))sqlite.exec('ALTER TABLE blue_badge_plans ADD COLUMN version INTEGER NOT NULL DEFAULT 1')}
  {const cols=sqlite.pragma('table_info(blue_badge_grants)');if(!cols.some(c=>c.name==='plan_snapshot_json'))sqlite.exec('ALTER TABLE blue_badge_grants ADD COLUMN plan_snapshot_json TEXT NULL')}
  {const cols=sqlite.pragma('table_info(blue_badge_requests)');if(!cols.some(c=>c.name==='plan_snapshot_json'))sqlite.exec('ALTER TABLE blue_badge_requests ADD COLUMN plan_snapshot_json TEXT NULL')}
  sqlite.exec("UPDATE blue_badge_requests SET plan_snapshot_json=(SELECT json_object('snapshot_version',1,'plan_version',COALESCE(p.version,1),'name',p.name,'description',p.description,'issuance_method',p.issuance_method,'renewal_policy',p.renewal_policy,'loss_behavior',p.loss_behavior,'criteria',json(p.criteria_json),'captured_at',blue_badge_requests.created_at) FROM blue_badge_plans p WHERE p.id=blue_badge_requests.plan_id) WHERE plan_snapshot_json IS NULL");
  sqlite.exec("UPDATE blue_badge_grants SET plan_snapshot_json=(SELECT json_object('snapshot_version',1,'plan_version',COALESCE(p.version,1),'name',p.name,'description',p.description,'issuance_method',p.issuance_method,'renewal_policy',p.renewal_policy,'loss_behavior',p.loss_behavior,'criteria',json(p.criteria_json),'captured_at',blue_badge_grants.created_at) FROM blue_badge_plans p WHERE p.id=blue_badge_grants.plan_id) WHERE plan_snapshot_json IS NULL");
  {const rows=sqlite.prepare("SELECT id,user_id,plan_id FROM blue_badge_requests WHERE status='pending' ORDER BY created_at,id").all(),seen=new Set(),update=sqlite.prepare('UPDATE blue_badge_requests SET pending_key=? WHERE id=?'),supersede=sqlite.prepare("UPDATE blue_badge_requests SET status='superseded',pending_key=NULL,reviewed_at=CURRENT_TIMESTAMP,review_note=COALESCE(review_note,'Duplicate pending request superseded during migration'),updated_at=CURRENT_TIMESTAMP WHERE id=?");for(const row of rows){const key=createHash('sha256').update(`${row.user_id}:${row.plan_id}`).digest('hex');if(seen.has(key))supersede.run(row.id);else{seen.add(key);update.run(key,row.id)}}sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_blue_badge_requests_pending_key ON blue_badge_requests(pending_key)');sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_blue_badge_grants_automation_key ON blue_badge_grants(automation_key)')}
  {const cols=sqlite.pragma('table_info(vip_grants)');if(!cols.some(c=>c.name==='purchase_order_id'))sqlite.exec('ALTER TABLE vip_grants ADD COLUMN purchase_order_id TEXT NULL')}
  {const cols=sqlite.pragma('table_info(vip_plans)');if(!cols.some(c=>c.name==='version'))sqlite.exec('ALTER TABLE vip_plans ADD COLUMN version INTEGER NOT NULL DEFAULT 1')}
  {const cols=sqlite.pragma('table_info(vip_grants)');if(!cols.some(c=>c.name==='plan_snapshot_json'))sqlite.exec('ALTER TABLE vip_grants ADD COLUMN plan_snapshot_json TEXT NULL')}
  {const cols=sqlite.pragma('table_info(vip_plans)');if(!cols.some(c=>c.name==='price_amount'))sqlite.exec('ALTER TABLE vip_plans ADD COLUMN price_amount INTEGER NOT NULL DEFAULT 0');if(!cols.some(c=>c.name==='reward_request_mode'))sqlite.exec("ALTER TABLE vip_plans ADD COLUMN reward_request_mode TEXT NOT NULL DEFAULT 'automatic'");if(!cols.some(c=>c.name==='reward_issuance_mode'))sqlite.exec("ALTER TABLE vip_plans ADD COLUMN reward_issuance_mode TEXT NOT NULL DEFAULT 'automatic'")}
  sqlite.exec("UPDATE vip_grants SET plan_snapshot_json=(SELECT json_object('snapshot_version',1,'plan_version',COALESCE(p.version,1),'plan_id',p.id,'plan_name',p.name,'description',p.description,'default_duration_days',p.default_duration_days,'price_amount',p.price_amount,'permissions',json(p.permissions_json),'captured_at',vip_grants.created_at) FROM vip_plans p WHERE p.id=vip_grants.plan_id) WHERE plan_snapshot_json IS NULL");
  {const cols=sqlite.pragma('table_info(orders)');if(!cols.some(c=>c.name==='entitlement_snapshot_json'))sqlite.exec('ALTER TABLE orders ADD COLUMN entitlement_snapshot_json TEXT NULL')}
  {const cols=sqlite.pragma('table_info(orders)');if(!cols.some(c=>c.name==='vip_checkout_key'))sqlite.exec('ALTER TABLE orders ADD COLUMN vip_checkout_key TEXT NULL')}
  {const cols=sqlite.pragma('table_info(notifications)');if(!cols.some(c=>c.name==='event_key'))sqlite.exec('ALTER TABLE notifications ADD COLUMN event_key TEXT NULL')}
  sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_event_key ON notifications(event_key)')
  sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_pending_checkout ON orders(vip_checkout_key)')
  {const cols=sqlite.pragma('table_info(incentive_plans)');if(!cols.some(c=>c.name==='reward_config_json'))sqlite.exec('ALTER TABLE incentive_plans ADD COLUMN reward_config_json TEXT NULL')}
  {const cols=sqlite.pragma('table_info(incentive_plans)');for(const [name,ddl] of [['participant_limit','ALTER TABLE incentive_plans ADD COLUMN participant_limit INTEGER NULL'],['participant_count','ALTER TABLE incentive_plans ADD COLUMN participant_count INTEGER NOT NULL DEFAULT 0'],['reward_limit','ALTER TABLE incentive_plans ADD COLUMN reward_limit INTEGER NULL'],['reward_count','ALTER TABLE incentive_plans ADD COLUMN reward_count INTEGER NOT NULL DEFAULT 0'],['image_id','ALTER TABLE incentive_plans ADD COLUMN image_id TEXT NULL']])if(!cols.some(c=>c.name===name))sqlite.exec(ddl)}
  {const cols=sqlite.pragma('table_info(incentive_participations)');if(!cols.some(c=>c.name==='reward_slot_reserved_at'))sqlite.exec('ALTER TABLE incentive_participations ADD COLUMN reward_slot_reserved_at TEXT NULL')}
  sqlite.exec("UPDATE incentive_participations SET reward_slot_reserved_at=COALESCE(reward_slot_reserved_at,reward_issued_at,completed_at,created_at) WHERE reward_slot_reserved_at IS NULL AND (reward_issued_at IS NOT NULL OR reward_status IN ('pending_delivery','issued','revoked','expired') OR (status='approved_ready_to_claim' AND reward_status='approved'))");
  sqlite.exec('UPDATE incentive_plans SET participant_count=(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=incentive_plans.id),reward_count=(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=incentive_plans.id AND p.reward_slot_reserved_at IS NOT NULL)');
  {const cols=sqlite.pragma('table_info(vip_plans)');if(!cols.some(c=>c.name==='price_amount'))sqlite.exec('ALTER TABLE vip_plans ADD COLUMN price_amount INTEGER NOT NULL DEFAULT 0')}
  for(const [table,name,ddl] of [['incentive_plans','request_mode',"ALTER TABLE incentive_plans ADD COLUMN request_mode TEXT NOT NULL DEFAULT 'automatic'"],['incentive_plans','issuance_mode',"ALTER TABLE incentive_plans ADD COLUMN issuance_mode TEXT NOT NULL DEFAULT 'automatic'"],['incentive_participations','request_note','ALTER TABLE incentive_participations ADD COLUMN request_note TEXT NULL'],['incentive_participations','review_note','ALTER TABLE incentive_participations ADD COLUMN review_note TEXT NULL'],['incentive_participations','reviewed_by','ALTER TABLE incentive_participations ADD COLUMN reviewed_by TEXT NULL'],['incentive_participations','reviewed_at','ALTER TABLE incentive_participations ADD COLUMN reviewed_at TEXT NULL'],['incentive_participations','claimed_at','ALTER TABLE incentive_participations ADD COLUMN claimed_at TEXT NULL'],['incentive_participations','config_snapshot_json','ALTER TABLE incentive_participations ADD COLUMN config_snapshot_json TEXT NULL'],['vip_plans','reward_request_mode',"ALTER TABLE vip_plans ADD COLUMN reward_request_mode TEXT NOT NULL DEFAULT 'automatic'"],['vip_plans','reward_issuance_mode',"ALTER TABLE vip_plans ADD COLUMN reward_issuance_mode TEXT NOT NULL DEFAULT 'automatic'"]]){const cols=sqlite.pragma(`table_info(${table})`);if(!cols.some(c=>c.name===name))sqlite.exec(ddl)}
  sqlite.exec("UPDATE incentive_participations SET config_snapshot_json=(SELECT json_object('snapshot_version',1,'title',i.title,'description',i.description,'start_mode',i.start_mode,'verification_mode',i.verification_mode,'request_mode',i.request_mode,'issuance_mode',i.issuance_mode,'reward_type',i.reward_type,'reward_description',i.reward_description,'reward_config',i.reward_config_json,'criteria',i.criteria_json,'starts_at',i.starts_at,'ends_at',i.ends_at,'captured_at',CURRENT_TIMESTAMP) FROM incentive_plans i WHERE i.id=incentive_participations.plan_id) WHERE config_snapshot_json IS NULL");
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_incentive_participations_review ON incentive_participations(status,updated_at)')
  sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_grant_purchase_order ON vip_grants(purchase_order_id)');
  sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_incentive_participation ON vip_grants(incentive_participation_id)');
  sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_badge_incentive_participation ON blue_badge_grants(incentive_participation_id)');
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_blue_badge_events_grant ON blue_badge_events(grant_id,created_at)');
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_blue_badge_events_user ON blue_badge_events(user_id,created_at)');
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_blue_badge_events_request ON blue_badge_events(request_id,created_at)');
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_analytics_created_at ON analytics_events(created_at,event_name)');
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_orders_analytics_period ON orders(created_at,status,item_type,gateway)');
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_incentive_reward_events_period ON incentive_reward_events(created_at,event_type)');
}

const isMysql = mysqlEnabled;
const isPg = postgresEnabled;

function toPg(sql){let n=0;return sql.replaceAll('?',()=>`$${++n}`)}

// SQLite uses one connection for the process. Keep ordinary queries outside an
// active transaction so concurrent requests cannot accidentally join its work.
let sqliteTransactionActive=false;
let sqliteTransactionGate=null;
let sqliteTransactionQueue=Promise.resolve();
function sqliteAccessWait(){return sqliteTransactionActive?sqliteTransactionGate:null}
async function waitForSQLiteAccess(){let gate=sqliteAccessWait();while(gate){await gate;gate=sqliteAccessWait()}}

export const db={
 async all(sql,params=[]){
   if(isMysql){const [rows]=await mysqlQuery(normalizeMysqlSql(sql),params);return rows}
   if(isPg)return (await pool.query(toPg(sql),params)).rows;
   if(sqliteTransactionActive)await waitForSQLiteAccess();
   return sqlite.prepare(sql).all(...params)
 },
 async get(sql,params=[]){
   if(isMysql){const [rows]=await mysqlQuery(normalizeMysqlSql(sql),params);return rows[0]}
   if(isPg)return (await pool.query(toPg(sql),params)).rows[0];
   if(sqliteTransactionActive)await waitForSQLiteAccess();
   return sqlite.prepare(sql).get(...params)
 },
 async run(sql,params=[]){
   if(isMysql){const [result]=await mysqlQuery(normalizeMysqlSql(sql),params);return result}
   if(isPg)return pool.query(toPg(sql),params);
   if(sqliteTransactionActive)await waitForSQLiteAccess();
   return sqlite.prepare(sql).run(...params)
 },
 async upsert(table,columns,values){
   const ph=columns.map(()=>'?').join(',');
   const up=columns.filter(c=>c!=='id').map(c=>`${c}=VALUES(${c})`).join(',');
   if(isMysql){
     const [rows]=await pool.query(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${ph}) ON DUPLICATE KEY UPDATE ${up}, updated_at=CURRENT_TIMESTAMP`,values);
     return await db.get(`SELECT * FROM ${table} WHERE id=?`,[values[columns.indexOf('id')]]);
   }
   if(isPg){
     const pgPh=columns.map((_,i)=>`$${i+1}`).join(',');
     const pgUp=columns.filter(c=>c!=='id').map(c=>`${c}=EXCLUDED.${c}`).join(',');
     return (await pool.query(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${pgPh}) ON CONFLICT(id) DO UPDATE SET ${pgUp}, updated_at=CURRENT_TIMESTAMP RETURNING *`,values)).rows[0]
   }
   if(sqliteTransactionActive)await waitForSQLiteAccess();
   const sqliteUp=columns.filter(c=>c!=='id').map(c=>`${c}=excluded.${c}`).join(',');
   sqlite.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${ph}) ON CONFLICT(id) DO UPDATE SET ${sqliteUp}, updated_at=CURRENT_TIMESTAMP`).run(...values);
   return sqlite.prepare(`SELECT * FROM ${table} WHERE id=?`).get(values[columns.indexOf('id')]);
 },
 async close(){if(isMysql&&pool)await pool.end();else if(isPg&&pool)await pool.end();else if(sqlite)sqlite.close()},
 async transaction(fn){
   if(isMysql){
     const c=await pool.getConnection();
     try{await c.beginTransaction();const tx={all:async(s,p=[])=>{const [r]=await c.query(normalizeMysqlSql(s),p);return r},get:async(s,p=[])=>{const [r]=await c.query(normalizeMysqlSql(s),p);return r[0]},run:async(s,p=[])=>{const [r]=await c.query(normalizeMysqlSql(s),p);return r}};const r=await fn(tx);await c.commit();return r}catch(e){await c.rollback();throw e}finally{c.release()}
   }
   if(isPg){const c=await pool.connect();try{await c.query('BEGIN');const tx={all:async(s,p=[])=> (await c.query(toPg(s),p)).rows,get:async(s,p=[])=> (await c.query(toPg(s),p)).rows[0],run:async(s,p=[])=>c.query(toPg(s),p)};const r=await fn(tx);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}
   let releaseQueue;
   const previous=sqliteTransactionQueue;
   sqliteTransactionQueue=new Promise(resolve=>{releaseQueue=resolve});
   await previous;
   let releaseGate;
   sqliteTransactionActive=true;
   sqliteTransactionGate=new Promise(resolve=>{releaseGate=resolve});
   const tx={all:async(s,p=[])=>sqlite.prepare(s).all(...p),get:async(s,p=[])=>sqlite.prepare(s).get(...p),run:async(s,p=[])=>sqlite.prepare(s).run(...p)};
   try{
     sqlite.exec('BEGIN IMMEDIATE');
     const result=await fn(tx);
     sqlite.exec('COMMIT');
     return result;
   }catch(error){
     try{sqlite.exec('ROLLBACK')}catch{}
     throw error;
   }finally{
     sqliteTransactionActive=false;
     releaseGate();
     releaseQueue();
   }
 }
};

// Seed achievements only after the database API is initialized.
const achievementSeed=[['first_favorite','اولین علاقه‌مندی','اولین بازی را به علاقه‌مندی‌ها اضافه کردی.','❤️'],['first_review','اولین دیدگاه','اولین دیدگاهت را ثبت کردی.','⭐'],['first_order','اولین سفارش','اولین سفارش خودت را ثبت کردی.','🛒'],['explorer','کاوشگر','حداقل ۱۰ بازی را مشاهده کردی.','🧭']];
for(const [code,name,description,icon] of achievementSeed){if(isMysql)await db.run('INSERT IGNORE INTO achievements (id,code,name,description,icon) VALUES (?,?,?,?,?)',['ach-'+code,code,name,description,icon]);else if(isPg)await db.run('INSERT INTO achievements (id,code,name,description,icon) VALUES (?,?,?,?,?) ON CONFLICT(code) DO NOTHING',['ach-'+code,code,name,description,icon]);else await db.run('INSERT OR IGNORE INTO achievements (id,code,name,description,icon) VALUES (?,?,?,?,?)',['ach-'+code,code,name,description,icon]);}
// Seed only the five named badge families and preserve supplied reference URLs. Ranges stay unset until the user's boundary decision is finalized.
const clubBadgeFamilySeed=[
 ['newcomer','تازه‌وارد',null],
 ['active','فعال','https://images.openai.com/static-rsc-4/Kz2On0iO8sUgkuiIy2V6M6VVNfN_tG5FYefzUNO2BvQcKDC3LUR8By55HPCvO1CT_tXnLmC4A9pi7Iju7QPp69ixF_2V_pChCB8oFhhAdubpFE1Tc2yYnlinyYB36vbiCCbRo7eA5M-ujQ3ylLNcOikuzsZbp0y7zfVCjsQOttqCqCFTnzpOaJ4gEbdtV8xP?purpose=fullsize'],
 ['elite','نخبگان','https://images.openai.com/static-rsc-4/EhJeWcHwqpoQ6LriW26nnp5xcPpA6hA5EGBN1-5WxjOmtGwSBcTTw9UB1d6qTe7kGDW6OuBqGavhK8Bqlgyswix-7rVC5ypyHQ97fPl2EagKzbET31foVfMFr6Pni6KNaSWE_TBwYHDAYmOUQxqh7oQQxQL_UeptYEdRzI-Wf1C0mPbZU3wSO9o1kgkw1O7c?purpose=fullsize'],
 ['professional','حرفه‌ای','https://images.openai.com/static-rsc-4/Bn8QgVaCLivCydrpiX10lwMV_Fo4I2ecQg51wlMWrYjkVMoisot94VAYZzbWwr6f-MYaZvJijrX0jFdX5uohIp6F2CG1UNGbOwiZLQRRPOEje2QtVuhQv8UJSm0vkwKWgcynxyxIxquqSPSEkLRYp1uVbdDgkJaOlTrS6WN8Q0IZLJOiHkN2e3IbAFqQb653?purpose=fullsize'],
 ['legendary','افسانه‌ای','https://images.openai.com/static-rsc-4/HoUzAQnDd7toGtCvnZMvS116WK8HOBnXWpRMK8Q0jBSCDm4QsfSnj5tKcrZ0-sJIjmrszzqBys6WeW7fs6kdY6uEidd33q1NWvnBHBGpLWLVj2cp2Wcvr3DOO9MwYfPYoXfFdFhUHtWwn6k0Z8Sm6yo_LFW28KDOKkUzA8tFviorif7FqAk4ilrvo8dOM1pt?purpose=fullsize']
];
for(const [key,name,url] of clubBadgeFamilySeed){if(isMysql)await db.run('INSERT IGNORE INTO club_badge_families (family_key,display_name,start_level,end_level,reference_image_url,is_active) VALUES (?,?,0,0,?,0)',[key,name,url]);else if(isPg)await db.run('INSERT INTO club_badge_families (family_key,display_name,start_level,end_level,reference_image_url,is_active) VALUES (?,?,0,0,?,0) ON CONFLICT(family_key) DO NOTHING',[key,name,url]);else await db.run('INSERT OR IGNORE INTO club_badge_families (family_key,display_name,start_level,end_level,reference_image_url,is_active) VALUES (?,?,0,0,?,0)',[key,name,url]);}

// Backfill existing game-to-pack links without deleting or changing records.
if(isMysql){await db.run("INSERT IGNORE INTO pack_games (pack_id,game_id) SELECT pack,id FROM games WHERE COALESCE(pack,'')<>''");}
else if(isPg){await db.run("INSERT INTO pack_games (pack_id,game_id) SELECT pack,id FROM games WHERE COALESCE(pack,'')<>'' ON CONFLICT DO NOTHING");}
else {db.run("INSERT INTO pack_games (pack_id,game_id) SELECT pack,id FROM games WHERE COALESCE(pack,'')<>'' ON CONFLICT DO NOTHING");}

// Permanent pack ownership is stored independently of sessions and current pack publication.
// Backfill existing verified paid/completed pack orders without changing purchase history.
if(isMysql){
  await db.run("INSERT IGNORE INTO pack_ownership (user_id,pack_id,payment_order_id,purchased_at) SELECT user_id,item_id,id,COALESCE(paid_at,approved_at,created_at) FROM orders WHERE user_id IS NOT NULL AND item_type='pack' AND status IN ('paid','completed')");
}else if(isPg){
  await db.run("INSERT INTO pack_ownership (user_id,pack_id,payment_order_id,purchased_at) SELECT user_id,item_id,id,COALESCE(paid_at,approved_at,created_at) FROM orders WHERE user_id IS NOT NULL AND item_type='pack' AND status IN ('paid','completed') ON CONFLICT DO NOTHING");
}else{
  db.run("INSERT INTO pack_ownership (user_id,pack_id,payment_order_id,purchased_at) SELECT user_id,item_id,id,COALESCE(paid_at,approved_at,created_at) FROM orders WHERE user_id IS NOT NULL AND item_type='pack' AND status IN ('paid','completed') ON CONFLICT DO NOTHING");
}

// Snapshot pack content entitlements. These rows preserve access if the owner later removes or moves content.
if(isMysql){
 await db.run("INSERT IGNORE INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',pg.game_id,po.pack_id,po.payment_order_id,po.purchased_at FROM pack_ownership po JOIN pack_games pg ON pg.pack_id=po.pack_id");
 await db.run("INSERT IGNORE INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'tutorial',tp.tutorial_id,po.pack_id,po.payment_order_id,po.purchased_at FROM pack_ownership po JOIN tutorial_packs tp ON tp.pack_id=po.pack_id");
}else if(isPg){
 await db.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',pg.game_id,po.pack_id,po.payment_order_id,po.purchased_at FROM pack_ownership po JOIN pack_games pg ON pg.pack_id=po.pack_id WHERE 1=1 ON CONFLICT DO NOTHING");
 await db.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'tutorial',tp.tutorial_id,po.pack_id,po.payment_order_id,po.purchased_at FROM pack_ownership po JOIN tutorial_packs tp ON tp.pack_id=po.pack_id WHERE 1=1 ON CONFLICT DO NOTHING");
}else{
 db.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'game',pg.game_id,po.pack_id,po.payment_order_id,po.purchased_at FROM pack_ownership po JOIN pack_games pg ON pg.pack_id=po.pack_id WHERE 1=1 ON CONFLICT DO NOTHING");
 db.run("INSERT INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at) SELECT po.user_id,'tutorial',tp.tutorial_id,po.pack_id,po.payment_order_id,po.purchased_at FROM pack_ownership po JOIN tutorial_packs tp ON tp.pack_id=po.pack_id WHERE 1=1 ON CONFLICT DO NOTHING");
}

// Normalize legacy ticket statuses. The ticket workflow intentionally has only three states.
await db.run("UPDATE tickets SET status='investigating' WHERE status IN ('new','open','pending')");
await db.run("UPDATE tickets SET status='closed' WHERE status='resolved'");
