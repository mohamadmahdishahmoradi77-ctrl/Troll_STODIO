-- Stage 353: owner-published Club events and user registrations.
-- Event rows are archived rather than deleted so registration history remains auditable.
CREATE TABLE IF NOT EXISTS club_events (
 id VARCHAR(191) PRIMARY KEY,
 title VARCHAR(200) NOT NULL,
 description TEXT NULL,
 image_id VARCHAR(191) NULL,
 starts_at TIMESTAMP NULL,
 ends_at TIMESTAMP NULL,
 registration_opens_at TIMESTAMP NULL,
 registration_closes_at TIMESTAMP NULL,
 participant_limit INT NULL,
 participant_count INT NOT NULL DEFAULT 0,
 status VARCHAR(20) NOT NULL DEFAULT 'draft',
 created_by VARCHAR(191) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_club_events_status_start(status,starts_at),
 INDEX idx_club_events_registration(registration_opens_at,registration_closes_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS club_event_registrations (
 id VARCHAR(191) PRIMARY KEY,
 event_id VARCHAR(191) NOT NULL,
 user_id VARCHAR(191) NOT NULL,
 status VARCHAR(20) NOT NULL DEFAULT 'registered',
 registered_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 cancelled_at TIMESTAMP NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_club_event_user(event_id,user_id),
 INDEX idx_club_event_reg_user(user_id,status,registered_at),
 INDEX idx_club_event_reg_event(event_id,status,registered_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
