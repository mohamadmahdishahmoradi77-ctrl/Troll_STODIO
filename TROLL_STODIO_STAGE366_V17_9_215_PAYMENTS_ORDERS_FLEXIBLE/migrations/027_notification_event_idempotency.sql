-- Stage 280: allow durable, idempotent in-app notifications tied to committed events.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='notifications' AND COLUMN_NAME='event_key';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE notifications ADD COLUMN event_key VARCHAR(191) NULL', 'SELECT 1');
PREPARE gt_stage280_stmt FROM @gt_sql; EXECUTE gt_stage280_stmt; DEALLOCATE PREPARE gt_stage280_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='notifications' AND INDEX_NAME='uq_notifications_event_key';
SET @gt_sql = IF(@gt_exists=0, 'CREATE UNIQUE INDEX uq_notifications_event_key ON notifications(event_key)', 'SELECT 1');
PREPARE gt_stage280_stmt FROM @gt_sql; EXECUTE gt_stage280_stmt; DEALLOCATE PREPARE gt_stage280_stmt;
