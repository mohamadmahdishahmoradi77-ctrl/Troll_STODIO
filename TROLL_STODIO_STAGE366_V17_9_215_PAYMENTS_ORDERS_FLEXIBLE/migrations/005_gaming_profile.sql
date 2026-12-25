-- Idempotent gaming-profile migration. Safe to run repeatedly on MySQL 8+.

CREATE TABLE IF NOT EXISTS achievements (
  id VARCHAR(191) PRIMARY KEY,
  code VARCHAR(100) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  description VARCHAR(500) NOT NULL,
  icon VARCHAR(20) NOT NULL DEFAULT '🏆',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id VARCHAR(191) NOT NULL,
  achievement_id VARCHAR(191) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,achievement_id)
);

CREATE TABLE IF NOT EXISTS recently_viewed (
  user_id VARCHAR(191) NOT NULL,
  game_id VARCHAR(191) NOT NULL,
  viewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,game_id)
);

SET @gt_idx_exists := (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'user_achievements' AND index_name = 'idx_user_achievements_user');
SET @gt_sql := IF(@gt_idx_exists = 0, 'CREATE INDEX idx_user_achievements_user ON user_achievements(user_id,created_at)', 'SELECT 1');
PREPARE gt_stmt FROM @gt_sql; EXECUTE gt_stmt; DEALLOCATE PREPARE gt_stmt;

SET @gt_idx_exists := (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'recently_viewed' AND index_name = 'idx_recently_viewed_user');
SET @gt_sql := IF(@gt_idx_exists = 0, 'CREATE INDEX idx_recently_viewed_user ON recently_viewed(user_id,viewed_at)', 'SELECT 1');
PREPARE gt_stmt FROM @gt_sql; EXECUTE gt_stmt; DEALLOCATE PREPARE gt_stmt;
