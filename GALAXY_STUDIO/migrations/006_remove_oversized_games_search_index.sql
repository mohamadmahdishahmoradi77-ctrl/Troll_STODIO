-- GALAXY STUDIO MySQL compatibility migration.
-- Removes the legacy games search index whose utf8mb4 key length can exceed InnoDB limits.
-- Safe to run repeatedly on MySQL 8+.
SET @gt_idx_exists := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'games' AND index_name = 'idx_games_search'
);
SET @gt_sql := IF(@gt_idx_exists = 1, 'DROP INDEX idx_games_search ON games', 'SELECT 1');
PREPARE gt_stmt FROM @gt_sql;
EXECUTE gt_stmt;
DEALLOCATE PREPARE gt_stmt;
