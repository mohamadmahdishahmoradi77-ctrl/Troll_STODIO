-- Stage 316: allow Club Store items to have an optional availability window.
-- Safe to rerun: add each column only when it is absent.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='club_store_items' AND COLUMN_NAME='starts_at';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE club_store_items ADD COLUMN starts_at TIMESTAMP NULL', 'SELECT 1');
PREPARE gt_stage033_stmt FROM @gt_sql; EXECUTE gt_stage033_stmt; DEALLOCATE PREPARE gt_stage033_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='club_store_items' AND COLUMN_NAME='ends_at';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE club_store_items ADD COLUMN ends_at TIMESTAMP NULL', 'SELECT 1');
PREPARE gt_stage033_stmt FROM @gt_sql; EXECUTE gt_stage033_stmt; DEALLOCATE PREPARE gt_stage033_stmt;
