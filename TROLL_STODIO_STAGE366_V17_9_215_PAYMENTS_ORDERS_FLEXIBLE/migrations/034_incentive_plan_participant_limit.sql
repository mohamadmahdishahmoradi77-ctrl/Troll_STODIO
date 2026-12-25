-- Stage 319: optional participant cap with an atomic enrollment counter.
-- Safe to rerun: each column is checked before ALTER TABLE.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_plans' AND COLUMN_NAME='participant_limit';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_plans ADD COLUMN participant_limit INT NULL', 'SELECT 1');
PREPARE gt_stage034_stmt FROM @gt_sql; EXECUTE gt_stage034_stmt; DEALLOCATE PREPARE gt_stage034_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_plans' AND COLUMN_NAME='participant_count';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_plans ADD COLUMN participant_count INT NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE gt_stage034_stmt FROM @gt_sql; EXECUTE gt_stage034_stmt; DEALLOCATE PREPARE gt_stage034_stmt;
UPDATE incentive_plans i
SET participant_count=(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=i.id);
