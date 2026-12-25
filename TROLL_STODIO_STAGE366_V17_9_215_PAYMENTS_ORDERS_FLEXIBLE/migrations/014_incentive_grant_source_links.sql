-- Stage142: durable one-to-one source link for incentive-issued VIP/badge grants.
-- Apply once to an existing database after taking a backup.
ALTER TABLE vip_grants ADD COLUMN incentive_participation_id VARCHAR(191) NULL;
ALTER TABLE blue_badge_grants ADD COLUMN incentive_participation_id VARCHAR(191) NULL;
CREATE UNIQUE INDEX uq_vip_incentive_participation ON vip_grants(incentive_participation_id);
CREATE UNIQUE INDEX uq_badge_incentive_participation ON blue_badge_grants(incentive_participation_id);
