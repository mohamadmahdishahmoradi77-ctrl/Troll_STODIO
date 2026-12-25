-- Stage 287: version VIP plans and preserve the exact plan entitlement on every grant.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='vip_plans' AND COLUMN_NAME='version';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE vip_plans ADD COLUMN version INT NOT NULL DEFAULT 1', 'SELECT 1');
PREPARE gt_stage287_stmt FROM @gt_sql; EXECUTE gt_stage287_stmt; DEALLOCATE PREPARE gt_stage287_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@gt_db AND TABLE_NAME='vip_grants' AND COLUMN_NAME='plan_snapshot_json';
SET @gt_sql = IF(@gt_exists=0, 'ALTER TABLE vip_grants ADD COLUMN plan_snapshot_json LONGTEXT NULL', 'SELECT 1');
PREPARE gt_stage287_stmt FROM @gt_sql; EXECUTE gt_stage287_stmt; DEALLOCATE PREPARE gt_stage287_stmt;
UPDATE vip_grants g JOIN vip_plans p ON p.id=g.plan_id SET g.plan_snapshot_json=JSON_OBJECT('snapshot_version',1,'plan_version',COALESCE(p.version,1),'plan_id',p.id,'plan_name',p.name,'description',p.description,'default_duration_days',p.default_duration_days,'price_amount',p.price_amount,'permissions',CAST(p.permissions_json AS JSON),'captured_at',g.created_at) WHERE g.plan_snapshot_json IS NULL;
