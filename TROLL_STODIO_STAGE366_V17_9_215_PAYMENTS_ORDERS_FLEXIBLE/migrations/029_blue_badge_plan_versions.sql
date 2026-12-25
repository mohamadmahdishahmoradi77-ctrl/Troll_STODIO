-- Stage 283: version blue-badge plan configuration and preserve request/grant snapshots.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_plans' AND COLUMN_NAME='version';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE blue_badge_plans ADD COLUMN version INT NOT NULL DEFAULT 1', 'SELECT 1');
PREPARE gt_stage283_stmt FROM @gt_sql; EXECUTE gt_stage283_stmt; DEALLOCATE PREPARE gt_stage283_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_requests' AND COLUMN_NAME='plan_snapshot_json';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE blue_badge_requests ADD COLUMN plan_snapshot_json LONGTEXT NULL', 'SELECT 1');
PREPARE gt_stage283_stmt FROM @gt_sql; EXECUTE gt_stage283_stmt; DEALLOCATE PREPARE gt_stage283_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='blue_badge_grants' AND COLUMN_NAME='plan_snapshot_json';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE blue_badge_grants ADD COLUMN plan_snapshot_json LONGTEXT NULL', 'SELECT 1');
PREPARE gt_stage283_stmt FROM @gt_sql; EXECUTE gt_stage283_stmt; DEALLOCATE PREPARE gt_stage283_stmt;
UPDATE blue_badge_requests r JOIN blue_badge_plans p ON p.id=r.plan_id SET r.plan_snapshot_json=JSON_OBJECT('snapshot_version',1,'plan_version',COALESCE(p.version,1),'name',p.name,'description',p.description,'issuance_method',p.issuance_method,'renewal_policy',p.renewal_policy,'loss_behavior',p.loss_behavior,'criteria',CAST(p.criteria_json AS JSON),'captured_at',r.created_at) WHERE r.plan_snapshot_json IS NULL;
UPDATE blue_badge_grants g JOIN blue_badge_plans p ON p.id=g.plan_id SET g.plan_snapshot_json=JSON_OBJECT('snapshot_version',1,'plan_version',COALESCE(p.version,1),'name',p.name,'description',p.description,'issuance_method',p.issuance_method,'renewal_policy',p.renewal_policy,'loss_behavior',p.loss_behavior,'criteria',CAST(p.criteria_json AS JSON),'captured_at',g.created_at) WHERE g.plan_snapshot_json IS NULL AND g.plan_id IS NOT NULL;
