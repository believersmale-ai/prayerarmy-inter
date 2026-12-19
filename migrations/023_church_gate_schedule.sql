CREATE TABLE IF NOT EXISTS church_gate_schedules (
 session_id CHAR(36) NOT NULL PRIMARY KEY,
 CONSTRAINT fk_church_gate_schedule_session FOREIGN KEY(session_id) REFERENCES church_sessions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
