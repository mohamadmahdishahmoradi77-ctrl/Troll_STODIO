-- GALAXY STUDIO Stage232: speed up existing-pack ownership and pending checkout lookups.
-- MySQL/MariaDB; safe to re-run. Back up before manual production migrations.
SET @db = DATABASE();
SELECT COUNT(*) INTO @c FROM information_schema.statistics
 WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND INDEX_NAME='idx_orders_pack_checkout';
SET @sql = IF(@c=0,
 'CREATE INDEX idx_orders_pack_checkout ON orders(user_id,item_type,item_id,status,created_at)',
 'SELECT 1');
PREPARE gt_stage232_stmt FROM @sql; EXECUTE gt_stage232_stmt; DEALLOCATE PREPARE gt_stage232_stmt;
