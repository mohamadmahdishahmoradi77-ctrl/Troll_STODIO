-- Stage 324: serialize per-item purchase-limit checks and remember whether stock was reserved.
-- Legacy order rows keep inventory_reserved=NULL so refunds retain the pre-migration fallback.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='club_store_items' AND COLUMN_NAME='purchase_limit_lock_version';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE club_store_items ADD COLUMN purchase_limit_lock_version BIGINT NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE gt_stage037_stmt FROM @gt_sql; EXECUTE gt_stage037_stmt; DEALLOCATE PREPARE gt_stage037_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='club_store_orders' AND COLUMN_NAME='inventory_reserved';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE club_store_orders ADD COLUMN inventory_reserved TINYINT NULL', 'SELECT 1');
PREPARE gt_stage037_stmt FROM @gt_sql; EXECUTE gt_stage037_stmt; DEALLOCATE PREPARE gt_stage037_stmt;
