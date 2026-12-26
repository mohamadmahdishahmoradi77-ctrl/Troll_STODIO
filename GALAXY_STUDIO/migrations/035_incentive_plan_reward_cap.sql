-- Stage 320: optional reward cap and an idempotent reservation marker.
-- Safe to rerun: each column is checked before ALTER TABLE.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_plans' AND COLUMN_NAME='reward_limit';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_plans ADD COLUMN reward_limit INT NULL', 'SELECT 1');
PREPARE gt_stage035_stmt FROM @gt_sql; EXECUTE gt_stage035_stmt; DEALLOCATE PREPARE gt_stage035_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_plans' AND COLUMN_NAME='reward_count';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_plans ADD COLUMN reward_count INT NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE gt_stage035_stmt FROM @gt_sql; EXECUTE gt_stage035_stmt; DEALLOCATE PREPARE gt_stage035_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_participations' AND COLUMN_NAME='reward_slot_reserved_at';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_participations ADD COLUMN reward_slot_reserved_at TIMESTAMP NULL', 'SELECT 1');
PREPARE gt_stage035_stmt FROM @gt_sql; EXECUTE gt_stage035_stmt; DEALLOCATE PREPARE gt_stage035_stmt;
UPDATE incentive_participations
SET reward_slot_reserved_at=COALESCE(reward_slot_reserved_at,reward_issued_at,completed_at,created_at)
WHERE reward_slot_reserved_at IS NULL AND (reward_issued_at IS NOT NULL OR reward_status IN ('pending_delivery','issued','revoked','expired') OR (status='approved_ready_to_claim' AND reward_status='approved'));
UPDATE incentive_plans i
SET reward_count=(SELECT COUNT(*) FROM incentive_participations p WHERE p.plan_id=i.id AND p.reward_slot_reserved_at IS NOT NULL);
