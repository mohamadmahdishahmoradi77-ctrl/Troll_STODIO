CREATE TABLE IF NOT EXISTS analytics_events (id VARCHAR(191) PRIMARY KEY,user_id VARCHAR(191) NULL,event_name VARCHAR(100) NOT NULL,page VARCHAR(500),meta TEXT,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
SET @gt_analytics_idx := (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='analytics_events' AND index_name='idx_analytics_event_date');
SET @gt_analytics_sql := IF(@gt_analytics_idx=0, 'CREATE INDEX idx_analytics_event_date ON analytics_events(event_name,created_at)', 'SELECT 1');
PREPARE gt_analytics_stmt FROM @gt_analytics_sql; EXECUTE gt_analytics_stmt; DEALLOCATE PREPARE gt_analytics_stmt;
CREATE TABLE IF NOT EXISTS push_subscriptions (id VARCHAR(191) PRIMARY KEY,user_id VARCHAR(191) NOT NULL,endpoint VARCHAR(2000) NOT NULL,endpoint_hash CHAR(64) NULL UNIQUE,p256dh VARCHAR(500) NOT NULL,auth VARCHAR(500) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
SET @gt_webp_col := (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='images' AND column_name='optimized_webp');
SET @gt_webp_sql := IF(@gt_webp_col=0, 'ALTER TABLE images ADD COLUMN optimized_webp VARCHAR(2000) NULL', 'SELECT 1');
PREPARE gt_webp_stmt FROM @gt_webp_sql; EXECUTE gt_webp_stmt; DEALLOCATE PREPARE gt_webp_stmt;
SET @gt_avif_col := (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='images' AND column_name='optimized_avif');
SET @gt_avif_sql := IF(@gt_avif_col=0, 'ALTER TABLE images ADD COLUMN optimized_avif VARCHAR(2000) NULL', 'SELECT 1');
PREPARE gt_avif_stmt FROM @gt_avif_sql; EXECUTE gt_avif_stmt; DEALLOCATE PREPARE gt_avif_stmt;

SET @gt_hash_col := (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='push_subscriptions' AND column_name='endpoint_hash');
SET @gt_hash_col_sql := IF(@gt_hash_col=0, 'ALTER TABLE push_subscriptions ADD COLUMN endpoint_hash CHAR(64) NULL', 'SELECT 1');
PREPARE gt_hash_col_stmt FROM @gt_hash_col_sql; EXECUTE gt_hash_col_stmt; DEALLOCATE PREPARE gt_hash_col_stmt;
UPDATE push_subscriptions SET endpoint_hash=SHA2(endpoint,256) WHERE endpoint_hash IS NULL;
SET @gt_hash_idx := (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='push_subscriptions' AND column_name='endpoint_hash' AND non_unique=0);
SET @gt_hash_sql := IF(@gt_hash_idx=0, 'CREATE UNIQUE INDEX uq_push_endpoint_hash ON push_subscriptions(endpoint_hash)', 'SELECT 1');
PREPARE gt_hash_stmt FROM @gt_hash_sql; EXECUTE gt_hash_stmt; DEALLOCATE PREPARE gt_hash_stmt;
