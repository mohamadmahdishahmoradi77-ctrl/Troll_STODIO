-- Stage 321: link incentive plans to an uploaded media-library image.
-- Image IDs refer to the existing images table; no arbitrary external URL is stored.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_plans' AND COLUMN_NAME='image_id';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_plans ADD COLUMN image_id VARCHAR(191) NULL', 'SELECT 1');
PREPARE gt_stage036_stmt FROM @gt_sql; EXECUTE gt_stage036_stmt; DEALLOCATE PREPARE gt_stage036_stmt;
