-- Add owner-configurable VIP plan pricing. Runtime startup also ensures this column.
ALTER TABLE vip_plans ADD COLUMN price_amount BIGINT NOT NULL DEFAULT 0;
