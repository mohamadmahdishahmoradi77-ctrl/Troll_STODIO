-- Stage 297: Club XP, GT Coins, levels, store and auditable order foundation.
-- XP thresholds intentionally remain configurable; the proposed 50-level curve is not final.
CREATE TABLE IF NOT EXISTS club_profiles (
 user_id VARCHAR(191) PRIMARY KEY,
 xp_balance BIGINT NOT NULL DEFAULT 0,
 current_level INT NOT NULL DEFAULT 1,
 blue_badge_awarded_at TIMESTAMP NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_xp_ledger (
 id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, amount BIGINT NOT NULL,
 source_type VARCHAR(40) NOT NULL, source_id VARCHAR(191) NOT NULL, idempotency_key VARCHAR(191) NOT NULL UNIQUE,
 note VARCHAR(500) NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_club_xp_user_created(user_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_coin_wallets (
 user_id VARCHAR(191) PRIMARY KEY, balance BIGINT NOT NULL DEFAULT 0,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_coin_ledger (
 id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, amount BIGINT NOT NULL, balance_after BIGINT NOT NULL,
 transaction_type VARCHAR(40) NOT NULL, source_type VARCHAR(40) NOT NULL, source_id VARCHAR(191) NOT NULL,
 idempotency_key VARCHAR(191) NOT NULL UNIQUE, note VARCHAR(500) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_club_coin_user_created(user_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_level_rules (
 level INT PRIMARY KEY, xp_required BIGINT NOT NULL, title VARCHAR(120) NULL, is_active TINYINT NOT NULL DEFAULT 0,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_badge_families (
 family_key VARCHAR(40) PRIMARY KEY, display_name VARCHAR(120) NOT NULL, start_level INT NOT NULL, end_level INT NOT NULL,
 reference_image_url VARCHAR(2000) NULL, is_active TINYINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_store_items (
 id VARCHAR(191) PRIMARY KEY, item_type VARCHAR(40) NOT NULL, catalog_id VARCHAR(191) NOT NULL,
 coin_price BIGINT NOT NULL, inventory INT NULL, purchase_limit INT NULL, delivery_mode VARCHAR(20) NOT NULL DEFAULT 'manual',
 status VARCHAR(20) NOT NULL DEFAULT 'draft', created_by VARCHAR(191) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(item_type,catalog_id), INDEX idx_club_store_status(status,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_store_orders (
 id VARCHAR(191) PRIMARY KEY, user_id VARCHAR(191) NOT NULL, item_id VARCHAR(191) NOT NULL,
 item_type VARCHAR(40) NOT NULL, catalog_id VARCHAR(191) NOT NULL, item_name_snapshot VARCHAR(500) NOT NULL,
 coin_price BIGINT NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'pending', delivery_mode VARCHAR(20) NOT NULL,
 idempotency_key VARCHAR(191) NOT NULL UNIQUE, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_club_orders_user(user_id,created_at),
 INDEX idx_club_orders_status(status,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_store_order_events (
 id VARCHAR(191) PRIMARY KEY, order_id VARCHAR(191) NOT NULL, actor_user_id VARCHAR(191) NULL,
 from_status VARCHAR(30) NULL, to_status VARCHAR(30) NOT NULL, reason TEXT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_club_order_events(order_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The four user-selected family reference URLs are retained exactly; they are references, not approved level-10 artwork.
INSERT IGNORE INTO club_badge_families (family_key,display_name,start_level,end_level,reference_image_url,is_active) VALUES
('newcomer','تازه‌وارد',0,0,NULL,0),
('active','فعال',0,0,'https://images.openai.com/static-rsc-4/Kz2On0iO8sUgkuiIy2V6M6VVNfN_tG5FYefzUNO2BvQcKDC3LUR8By55HPCvO1CT_tXnLmC4A9pi7Iju7QPp69ixF_2V_pChCB8oFhhAdubpFE1Tc2yYnlinyYB36vbiCCbRo7eA5M-ujQ3ylLNcOikuzsZbp0y7zfVCjsQOttqCqCFTnzpOaJ4gEbdtV8xP?purpose=fullsize',0),
('elite','نخبگان',0,0,'https://images.openai.com/static-rsc-4/EhJeWcHwqpoQ6LriW26nnp5xcPpA6hA5EGBN1-5WxjOmtGwSBcTTw9UB1d6qTe7kGDW6OuBqGavhK8Bqlgyswix-7rVC5ypyHQ97fPl2EagKzbET31foVfMFr6Pni6KNaSWE_TBwYHDAYmOUQxqh7oQQxQL_UeptYEdRzI-Wf1C0mPbZU3wSO9o1kgkw1O7c?purpose=fullsize',0),
('professional','حرفه‌ای',0,0,'https://images.openai.com/static-rsc-4/Bn8QgVaCLivCydrpiX10lwMV_Fo4I2ecQg51wlMWrYjkVMoisot94VAYZzbWwr6f-MYaZvJijrX0jFdX5uohIp6F2CG1UNGbOwiZLQRRPOEje2QtVuhQv8UJSm0vkwKWgcynxyxIxquqSPSEkLRYp1uVbdDgkJaOlTrS6WN8Q0IZLJOiHkN2e3IbAFqQb653?purpose=fullsize',0),
('legendary','افسانه‌ای',0,0,'https://images.openai.com/static-rsc-4/HoUzAQnDd7toGtCvnZMvS116WK8HOBnXWpRMK8Q0jBSCDm4QsfSnj5tKcrZ0-sJIjmrszzqBys6WeW7fs6kdY6uEidd33q1NWvnBHBGpLWLVj2cp2Wcvr3DOO9MwYfPYoXfFdFhUHtWwn6k0Z8Sm6yo_LFW28KDOKkUzA8tFviorif7FqAk4ilrvo8dOM1pt?purpose=fullsize',0);
-- Idempotent index creation for MySQL/MariaDB upgrades.
SET @gt_db = DATABASE();
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='club_xp_ledger' AND index_name='idx_club_xp_user_created';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_club_xp_user_created ON club_xp_ledger(user_id,created_at)', 'SELECT 1');
PREPARE gt_stage032_stmt FROM @gt_sql; EXECUTE gt_stage032_stmt; DEALLOCATE PREPARE gt_stage032_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='club_coin_ledger' AND index_name='idx_club_coin_user_created';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_club_coin_user_created ON club_coin_ledger(user_id,created_at)', 'SELECT 1');
PREPARE gt_stage032_stmt FROM @gt_sql; EXECUTE gt_stage032_stmt; DEALLOCATE PREPARE gt_stage032_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='club_store_items' AND index_name='idx_club_store_status';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_club_store_status ON club_store_items(status,created_at)', 'SELECT 1');
PREPARE gt_stage032_stmt FROM @gt_sql; EXECUTE gt_stage032_stmt; DEALLOCATE PREPARE gt_stage032_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='club_store_orders' AND index_name='idx_club_orders_user';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_club_orders_user ON club_store_orders(user_id,created_at)', 'SELECT 1');
PREPARE gt_stage032_stmt FROM @gt_sql; EXECUTE gt_stage032_stmt; DEALLOCATE PREPARE gt_stage032_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='club_store_orders' AND index_name='idx_club_orders_status';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_club_orders_status ON club_store_orders(status,created_at)', 'SELECT 1');
PREPARE gt_stage032_stmt FROM @gt_sql; EXECUTE gt_stage032_stmt; DEALLOCATE PREPARE gt_stage032_stmt;
SELECT COUNT(*) INTO @gt_exists FROM information_schema.statistics WHERE table_schema=@gt_db AND table_name='club_store_order_events' AND index_name='idx_club_order_events_order';
SET @gt_sql = IF(@gt_exists=0, 'CREATE INDEX idx_club_order_events_order ON club_store_order_events(order_id,created_at)', 'SELECT 1');
PREPARE gt_stage032_stmt FROM @gt_sql; EXECUTE gt_stage032_stmt; DEALLOCATE PREPARE gt_stage032_stmt;
