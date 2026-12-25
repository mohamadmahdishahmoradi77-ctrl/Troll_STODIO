-- Stage 271: configurable incentive request, review and reward-claim workflow.
-- MySQL/MariaDB. Safe to apply after 022 and safe if runtime compatibility
-- initialization has already created one or more of these columns.
-- Take a verified database backup before applying to an existing database.
SET @gt_db = DATABASE();

-- incentive_plans.request_mode
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_plans' AND COLUMN_NAME='request_mode';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_plans ADD COLUMN request_mode VARCHAR(20) NOT NULL DEFAULT ''automatic''', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

-- incentive_plans.issuance_mode
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_plans' AND COLUMN_NAME='issuance_mode';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_plans ADD COLUMN issuance_mode VARCHAR(20) NOT NULL DEFAULT ''automatic''', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

-- Participation review and claim history columns.
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_participations' AND COLUMN_NAME='request_note';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_participations ADD COLUMN request_note TEXT NULL', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_participations' AND COLUMN_NAME='review_note';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_participations ADD COLUMN review_note TEXT NULL', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_participations' AND COLUMN_NAME='reviewed_by';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_participations ADD COLUMN reviewed_by VARCHAR(191) NULL', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_participations' AND COLUMN_NAME='reviewed_at';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_participations ADD COLUMN reviewed_at TIMESTAMP NULL', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_participations' AND COLUMN_NAME='claimed_at';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE incentive_participations ADD COLUMN claimed_at TIMESTAMP NULL', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

-- VIP plan defaults inherited by incentive plans when a VIP reward is selected.
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='vip_plans' AND COLUMN_NAME='reward_request_mode';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE vip_plans ADD COLUMN reward_request_mode VARCHAR(20) NOT NULL DEFAULT ''automatic''', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='vip_plans' AND COLUMN_NAME='reward_issuance_mode';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE vip_plans ADD COLUMN reward_issuance_mode VARCHAR(20) NOT NULL DEFAULT ''automatic''', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;

-- Queue index for pending and recently updated review requests.
SELECT COUNT(*) INTO @gt_exists FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='incentive_participations' AND INDEX_NAME='idx_incentive_participations_review';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_incentive_participations_review ON incentive_participations(status,updated_at)', 'SELECT 1');
PREPARE gt_stage271_stmt FROM @gt_sql; EXECUTE gt_stage271_stmt; DEALLOCATE PREPARE gt_stage271_stmt;
