-- Stage143: explicit, validated configuration for incentive VIP / blue-badge rewards.
-- Apply once to an existing database after taking a backup.
ALTER TABLE incentive_plans ADD COLUMN reward_config_json TEXT NULL;
