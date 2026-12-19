-- Dedicated managed tablets. Only token digests are stored.
CREATE TABLE IF NOT EXISTS church_gate_managed_devices (
 id CHAR(36) NOT NULL PRIMARY KEY, label VARCHAR(80) NOT NULL,
 token_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 added_at DATETIME NOT NULL, expires_at DATETIME NOT NULL, revoked_at DATETIME NULL,
 KEY gate_managed_active(expires_at,revoked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- Opt-in code-free gate. The singleton permits only one explicit service window.
CREATE TABLE IF NOT EXISTS church_gate_managed_window (
 singleton TINYINT UNSIGNED NOT NULL PRIMARY KEY,
 session_id CHAR(36) NULL, window_id CHAR(36) NULL,
 ends_at DATETIME NULL,
 CONSTRAINT fk_gate_managed_window_session FOREIGN KEY(session_id) REFERENCES church_sessions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT IGNORE INTO church_gate_managed_window(singleton) VALUES (1);
CREATE TABLE IF NOT EXISTS church_gate_managed_arrivals (
 id CHAR(36) NOT NULL PRIMARY KEY,
 session_id CHAR(36) NOT NULL, window_id CHAR(36) NOT NULL, device_id CHAR(36) NOT NULL,
 request_id CHAR(36) NOT NULL, identity_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 display_name VARCHAR(160) NOT NULL, phone_last4 CHAR(4) NOT NULL,
 declared_kind VARCHAR(8) NOT NULL, headcount TINYINT UNSIGNED NOT NULL,
 arrived_at DATETIME NOT NULL,
 UNIQUE KEY gate_managed_retry(session_id,request_id),
 UNIQUE KEY gate_managed_identity(session_id,identity_digest),
 KEY gate_managed_time(session_id,arrived_at,id),
 CONSTRAINT fk_gate_managed_arrival_session FOREIGN KEY(session_id) REFERENCES church_sessions(id),
 CONSTRAINT fk_gate_managed_arrival_device FOREIGN KEY(device_id) REFERENCES church_gate_managed_devices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
