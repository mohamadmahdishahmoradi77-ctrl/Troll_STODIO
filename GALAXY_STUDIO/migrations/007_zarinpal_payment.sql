-- GALAXY STUDIO — ZarinPal payment fields
-- Safe to run more than once. Requires MySQL/MariaDB with information_schema access.

SET @db = DATABASE();

-- gateway
SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='gateway';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN gateway VARCHAR(40) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- authority
SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='authority';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN authority VARCHAR(100) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ref_id
SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='ref_id';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN ref_id VARCHAR(100) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- paid_at
SELECT COUNT(*) INTO @c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND COLUMN_NAME='paid_at';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD COLUMN paid_at TIMESTAMP NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- gateway + authority index
SELECT COUNT(*) INTO @c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND INDEX_NAME='idx_orders_gateway_authority';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD INDEX idx_orders_gateway_authority (gateway, authority)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ref_id index
SELECT COUNT(*) INTO @c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders' AND INDEX_NAME='idx_orders_ref_id';
SET @sql = IF(@c=0, 'ALTER TABLE orders ADD INDEX idx_orders_ref_id (ref_id)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
