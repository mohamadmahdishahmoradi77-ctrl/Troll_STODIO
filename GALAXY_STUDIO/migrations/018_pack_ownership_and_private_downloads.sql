-- GALAXY STUDIO Stage 221: durable pack ownership, multi-pack tutorials, private game downloads.
-- MySQL/MariaDB; safe for repeated execution. Back up existing data before manual upgrades.
CREATE TABLE IF NOT EXISTS tutorial_packs (
  pack_id VARCHAR(191) NOT NULL,
  tutorial_id VARCHAR(191) NOT NULL,
  PRIMARY KEY (pack_id, tutorial_id),
  INDEX idx_tutorial_packs_tutorial (tutorial_id)
);

CREATE TABLE IF NOT EXISTS pack_ownership (
  user_id VARCHAR(191) NOT NULL,
  pack_id VARCHAR(191) NOT NULL,
  payment_order_id VARCHAR(191) NOT NULL,
  purchased_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, pack_id),
  UNIQUE KEY uq_pack_ownership_payment_order (payment_order_id),
  INDEX idx_pack_ownership_pack (pack_id, purchased_at)
);

CREATE TABLE IF NOT EXISTS game_downloads (
  id VARCHAR(191) PRIMARY KEY,
  game_id VARCHAR(191) NOT NULL,
  label VARCHAR(200) NOT NULL,
  private_url VARCHAR(2000) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'active',
  created_by VARCHAR(191) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_game_downloads_game_status (game_id, status)
);

SET @db = DATABASE();
SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='tutorials' AND COLUMN_NAME='access_mode';
SET @sql = IF(@c=0, "ALTER TABLE tutorials ADD COLUMN access_mode VARCHAR(20) NOT NULL DEFAULT 'public'", 'SELECT 1');
PREPARE gt_stage221_stmt FROM @sql; EXECUTE gt_stage221_stmt; DEALLOCATE PREPARE gt_stage221_stmt;

-- Preserve purchases already verified by the previous order workflow.
INSERT IGNORE INTO pack_ownership (user_id, pack_id, payment_order_id, purchased_at)
SELECT user_id, item_id, id, COALESCE(paid_at, approved_at, created_at)
FROM orders
WHERE user_id IS NOT NULL AND item_type='pack' AND status IN ('paid','completed');
