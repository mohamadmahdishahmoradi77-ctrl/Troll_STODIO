-- GALAXY STUDIO Stage240: private guide file delivery through the authenticated server stream.
-- Idempotent MySQL/MariaDB column migration; take a backup before production migration.
SET @db = DATABASE();
SELECT COUNT(*) INTO @c FROM information_schema.columns
 WHERE TABLE_SCHEMA=@db AND TABLE_NAME='tutorials' AND COLUMN_NAME='private_url';
SET @sql = IF(@c=0,
 'ALTER TABLE tutorials ADD COLUMN private_url VARCHAR(2000) NULL',
 'SELECT 1');
PREPARE gt_stage240_stmt FROM @sql; EXECUTE gt_stage240_stmt; DEALLOCATE PREPARE gt_stage240_stmt;
