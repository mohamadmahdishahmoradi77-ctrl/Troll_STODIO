-- Stage 278: server-verified VIP purchase/renewal order snapshots and idempotent grants.
-- Additive; a database backup is required before applying to an existing installation.
SET @gt_db = DATABASE();
ALTER TABLE orders MODIFY amount BIGINT NULL DEFAULT 0;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='orders' AND COLUMN_NAME='entitlement_snapshot_json';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE orders ADD COLUMN entitlement_snapshot_json TEXT NULL', 'SELECT 1');
PREPARE gt_stage278_stmt FROM @gt_sql; EXECUTE gt_stage278_stmt; DEALLOCATE PREPARE gt_stage278_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='vip_grants' AND COLUMN_NAME='purchase_order_id';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE vip_grants ADD COLUMN purchase_order_id VARCHAR(191) NULL', 'SELECT 1');
PREPARE gt_stage278_stmt FROM @gt_sql; EXECUTE gt_stage278_stmt; DEALLOCATE PREPARE gt_stage278_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='vip_grants' AND INDEX_NAME='uq_vip_grant_purchase_order';
SET @gt_sql = IF(@gt_exists=0, 'CREATE UNIQUE INDEX uq_vip_grant_purchase_order ON vip_grants(purchase_order_id)', 'SELECT 1');
PREPARE gt_stage278_stmt FROM @gt_sql; EXECUTE gt_stage278_stmt; DEALLOCATE PREPARE gt_stage278_stmt;

SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='orders' AND COLUMN_NAME='vip_checkout_key';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE orders ADD COLUMN vip_checkout_key VARCHAR(400) NULL', 'SELECT 1');
PREPARE gt_stage278_stmt FROM @gt_sql; EXECUTE gt_stage278_stmt; DEALLOCATE PREPARE gt_stage278_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='orders' AND INDEX_NAME='uq_vip_pending_checkout';
SET @gt_sql = IF(@gt_exists=0, 'CREATE UNIQUE INDEX uq_vip_pending_checkout ON orders(vip_checkout_key)', 'SELECT 1');
PREPARE gt_stage278_stmt FROM @gt_sql; EXECUTE gt_stage278_stmt; DEALLOCATE PREPARE gt_stage278_stmt;
