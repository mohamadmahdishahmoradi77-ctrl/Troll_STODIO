-- GALAXY STUDIO Stage 224: preserve content access acquired through a paid pack.
-- MySQL/MariaDB; take a database backup before manual upgrade.
CREATE TABLE IF NOT EXISTS pack_content_entitlements (
  user_id VARCHAR(191) NOT NULL,
  content_type VARCHAR(30) NOT NULL,
  content_id VARCHAR(191) NOT NULL,
  source_pack_id VARCHAR(191) NOT NULL,
  payment_order_id VARCHAR(191) NOT NULL,
  granted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, content_type, content_id, source_pack_id),
  INDEX idx_pack_content_entitlements_content (content_type, content_id, user_id)
);

SET @db = DATABASE();
SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='games' AND COLUMN_NAME='access_mode';
SET @sql = IF(@c=0, "ALTER TABLE games ADD COLUMN access_mode VARCHAR(20) NOT NULL DEFAULT 'public'", 'SELECT 1');
PREPARE gt_stage224_stmt FROM @sql; EXECUTE gt_stage224_stmt; DEALLOCATE PREPARE gt_stage224_stmt;

-- Backfill permanent content grants for existing paid pack owners.
INSERT IGNORE INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at)
SELECT po.user_id, 'game', pg.game_id, po.pack_id, po.payment_order_id, po.purchased_at
FROM pack_ownership po JOIN pack_games pg ON pg.pack_id=po.pack_id;

INSERT IGNORE INTO pack_content_entitlements (user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at)
SELECT po.user_id, 'tutorial', tp.tutorial_id, po.pack_id, po.payment_order_id, po.purchased_at
FROM pack_ownership po JOIN tutorial_packs tp ON tp.pack_id=po.pack_id;
