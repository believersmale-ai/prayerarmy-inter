-- Durable counts-only mail queue. One automatic report per service, even if reclosed.
CREATE TABLE IF NOT EXISTS church_attendance_summary_outbox (
 session_id CHAR(36) NOT NULL PRIMARY KEY,
 snapshot LONGTEXT NOT NULL,
 status VARCHAR(12) NOT NULL DEFAULT 'pending',
 attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 next_attempt_at DATETIME NOT NULL, created_at DATETIME NOT NULL,
 claim_id CHAR(36) NULL, claimed_at DATETIME NULL, sent_at DATETIME NULL,
 outcome VARCHAR(40) NULL,
 KEY attendance_summary_due(status,next_attempt_at),
 CONSTRAINT fk_attendance_summary_session FOREIGN KEY(session_id) REFERENCES church_sessions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
