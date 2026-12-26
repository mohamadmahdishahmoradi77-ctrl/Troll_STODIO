-- GALAXY STUDIO — Delivery verification / contact routing
-- Safe to run more than once on MySQL/MariaDB.
SET @db = DATABASE();

SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='delivery_code';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN delivery_code VARCHAR(32) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='delivery_channel';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN delivery_channel VARCHAR(40) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='delivery_status';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN delivery_status VARCHAR(30) NOT NULL DEFAULT ''none''', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='delivery_requested_at';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN delivery_requested_at TIMESTAMP NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='delivery_reviewed_at';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN delivery_reviewed_at TIMESTAMP NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='delivery_reviewed_by';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN delivery_reviewed_by VARCHAR(191) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SELECT COUNT(*) INTO @c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND INDEX_NAME='idx_orders_delivery_code';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD UNIQUE INDEX idx_orders_delivery_code (delivery_code)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
