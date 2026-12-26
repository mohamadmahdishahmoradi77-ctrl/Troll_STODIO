-- Stage 282: explicit linkage, concurrency-safe pending requests and append-only badge history.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_grants' AND COLUMN_NAME='request_id';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE blue_badge_grants ADD COLUMN request_id VARCHAR(191) NULL', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_grants' AND COLUMN_NAME='automation_key';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE blue_badge_grants ADD COLUMN automation_key VARCHAR(64) NULL', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_grants' AND COLUMN_NAME='eligibility_lost_at';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE blue_badge_grants ADD COLUMN eligibility_lost_at TIMESTAMP NULL', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_requests' AND COLUMN_NAME='grant_id';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE blue_badge_requests ADD COLUMN grant_id VARCHAR(191) NULL', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_requests' AND COLUMN_NAME='pending_key';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE blue_badge_requests ADD COLUMN pending_key VARCHAR(64) NULL', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
-- Keep the earliest pending request per user/plan and close any pre-existing concurrent duplicates.
UPDATE blue_badge_requests r
JOIN (SELECT user_id,plan_id,MIN(id) keep_id FROM blue_badge_requests WHERE status='pending' GROUP BY user_id,plan_id HAVING COUNT(*)>1) d
  ON d.user_id=r.user_id AND d.plan_id=r.plan_id
SET r.status='superseded',r.pending_key=NULL,r.reviewed_at=CURRENT_TIMESTAMP,
    r.review_note=COALESCE(r.review_note,'Duplicate pending request superseded during migration'),
    r.updated_at=CURRENT_TIMESTAMP
WHERE r.status='pending' AND r.id<>d.keep_id;
UPDATE blue_badge_requests SET pending_key=SHA2(CONCAT(user_id,':',plan_id),256) WHERE status='pending' AND pending_key IS NULL;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_requests' AND INDEX_NAME='uq_blue_badge_requests_pending_key';
SET @gt_sql = IF(@gt_exists=0, 'CREATE UNIQUE INDEX uq_blue_badge_requests_pending_key ON blue_badge_requests(pending_key)', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
CREATE TABLE IF NOT EXISTS blue_badge_events (
 id VARCHAR(191) PRIMARY KEY, grant_id VARCHAR(191) NULL, request_id VARCHAR(191) NULL,
 user_id VARCHAR(191) NOT NULL, plan_id VARCHAR(191) NULL, actor_id VARCHAR(191) NULL,
 event_type VARCHAR(60) NOT NULL, from_status VARCHAR(30) NULL, to_status VARCHAR(30) NULL,
 note TEXT NULL, metadata_json TEXT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_grants' AND INDEX_NAME='uq_blue_badge_grants_automation_key';
SET @gt_sql = IF(@gt_exists=0, 'CREATE UNIQUE INDEX uq_blue_badge_grants_automation_key ON blue_badge_grants(automation_key)', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_events' AND INDEX_NAME='idx_blue_badge_events_grant';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_blue_badge_events_grant ON blue_badge_events(grant_id,created_at)', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_events' AND INDEX_NAME='idx_blue_badge_events_user';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_blue_badge_events_user ON blue_badge_events(user_id,created_at)', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_events' AND INDEX_NAME='idx_blue_badge_events_request';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_blue_badge_events_request ON blue_badge_events(request_id,created_at)', 'SELECT 1');
PREPARE gt_stage282_stmt FROM @gt_sql; EXECUTE gt_stage282_stmt; DEALLOCATE PREPARE gt_stage282_stmt;
