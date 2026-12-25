-- Stage 276: preserve the incentive configuration captured when a user joins.
-- Additive and repeatable. Legacy backfill reflects current plan values at migration time,
-- not necessarily the historical values that existed when older users joined.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_participations' AND COLUMN_NAME='config_snapshot_json';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_participations ADD COLUMN config_snapshot_json TEXT NULL', 'SELECT 1');
PREPARE gt_stage276_stmt FROM @gt_sql; EXECUTE gt_stage276_stmt; DEALLOCATE PREPARE gt_stage276_stmt;
UPDATE incentive_participations p JOIN incentive_plans i ON i.id=p.plan_id
SET p.config_snapshot_json=JSON_OBJECT('snapshot_version',1,'title',i.title,'description',i.description,'start_mode',i.start_mode,'verification_mode',i.verification_mode,'request_mode',i.request_mode,'issuance_mode',i.issuance_mode,'reward_type',i.reward_type,'reward_description',i.reward_description,'reward_config',i.reward_config_json,'criteria',i.criteria_json,'starts_at',i.starts_at,'ends_at',i.ends_at,'captured_at',UTC_TIMESTAMP())
WHERE p.config_snapshot_json IS NULL;
