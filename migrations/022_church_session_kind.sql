CREATE TABLE IF NOT EXISTS church_session_kinds (
 session_id CHAR(36) NOT NULL PRIMARY KEY,
 kind ENUM('service','programme','meeting','other') NOT NULL DEFAULT 'other',
 CONSTRAINT fk_church_session_kind_session FOREIGN KEY(session_id) REFERENCES church_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
