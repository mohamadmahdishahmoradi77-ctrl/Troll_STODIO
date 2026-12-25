-- Stage 274: append-only reward and participation event history.
-- MySQL/MariaDB; safe to rerun and compatible with the runtime schema initializer.
CREATE TABLE IF NOT EXISTS incentive_reward_events (
 id VARCHAR(191) PRIMARY KEY,
 participation_id VARCHAR(191) NOT NULL,
 actor_id VARCHAR(191) NULL,
 event_type VARCHAR(60) NOT NULL,
 from_status VARCHAR(30) NULL,
 to_status VARCHAR(30) NULL,
 note TEXT NULL,
 metadata_json TEXT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_reward_events' AND INDEX_NAME='idx_incentive_reward_events_participation';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_incentive_reward_events_participation ON incentive_reward_events(participation_id,created_at)', 'SELECT 1');
PREPARE gt_stage274_stmt FROM @gt_sql; EXECUTE gt_stage274_stmt; DEALLOCATE PREPARE gt_stage274_stmt;
