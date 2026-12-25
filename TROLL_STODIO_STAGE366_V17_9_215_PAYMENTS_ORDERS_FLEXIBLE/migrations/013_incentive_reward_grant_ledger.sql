-- Idempotency ledger foundation for incentive rewards.
-- This migration does NOT issue VIP or blue-badge grants by itself.
CREATE TABLE IF NOT EXISTS incentive_reward_grants (id VARCHAR(191) PRIMARY KEY, participation_id VARCHAR(191) NOT NULL, reward_kind VARCHAR(40) NOT NULL, grant_id VARCHAR(191) NULL, status VARCHAR(30) NOT NULL DEFAULT 'pending', detail_json TEXT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(participation_id,reward_kind));
