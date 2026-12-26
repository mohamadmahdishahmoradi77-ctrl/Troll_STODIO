-- Stage 291: date-first indexes for owner analytics period queries.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='analytics_events' AND index_name='idx_analytics_created_at';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_analytics_created_at ON analytics_events(created_at,event_name)', 'SELECT 1');
PREPARE gt_stage291_stmt FROM @gt_sql; EXECUTE gt_stage291_stmt; DEALLOCATE PREPARE gt_stage291_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='orders' AND index_name='idx_orders_analytics_period';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_orders_analytics_period ON orders(created_at,status,item_type,gateway)', 'SELECT 1');
PREPARE gt_stage291_stmt FROM @gt_sql; EXECUTE gt_stage291_stmt; DEALLOCATE PREPARE gt_stage291_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='incentive_reward_events' AND index_name='idx_incentive_reward_events_period';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_incentive_reward_events_period ON incentive_reward_events(created_at,event_type)', 'SELECT 1');
PREPARE gt_stage291_stmt FROM @gt_sql; EXECUTE gt_stage291_stmt; DEALLOCATE PREPARE gt_stage291_stmt;
