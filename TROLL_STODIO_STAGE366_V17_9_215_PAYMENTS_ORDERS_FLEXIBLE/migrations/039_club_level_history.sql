-- Stage 355: append-only history of actual Club level changes.
CREATE TABLE IF NOT EXISTS club_level_history (
 id VARCHAR(191) PRIMARY KEY,
 user_id VARCHAR(191) NOT NULL,
 previous_level INT NOT NULL,
 new_level INT NOT NULL,
 xp_balance BIGINT NOT NULL,
 source_type VARCHAR(40) NOT NULL,
 source_id VARCHAR(191) NULL,
 idempotency_key VARCHAR(255) NOT NULL,
 actor_id VARCHAR(191) NULL,
 note VARCHAR(500) NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_club_level_history_idempotency(idempotency_key),
 INDEX idx_club_level_history_user_created(user_id,created_at,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
