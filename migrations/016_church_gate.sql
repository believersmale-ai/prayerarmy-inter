-- Optional gate kiosk. Separate arrivals do not change existing roster marks.
CREATE TABLE IF NOT EXISTS church_gate_devices (
 id CHAR(36) PRIMARY KEY, session_id CHAR(36) NOT NULL,
 setup_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
 token_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
 setup_expires_at DATETIME NOT NULL, expires_at DATETIME NOT NULL,
 paired_at DATETIME NULL, revoked_at DATETIME NULL,
 created_at DATETIME NOT NULL, KEY gate_device_session(session_id),
 CONSTRAINT fk_gate_device_session FOREIGN KEY(session_id) REFERENCES church_sessions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS church_gate_arrivals (
 id CHAR(36) PRIMARY KEY, session_id CHAR(36) NOT NULL, device_id CHAR(36) NOT NULL,
 request_id CHAR(36) NOT NULL, identity_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 name VARCHAR(160) NOT NULL, phone VARCHAR(15) NOT NULL, declared_kind VARCHAR(8) NOT NULL,
 group_size TINYINT UNSIGNED NOT NULL, match_status VARCHAR(14) NOT NULL,
 matched_member_id CHAR(36) NULL, arrived_at DATETIME NOT NULL,
 UNIQUE KEY gate_arrival_retry(device_id,request_id),
 UNIQUE KEY gate_arrival_identity(session_id,identity_digest),
 KEY gate_arrival_time(session_id,arrived_at,id),
 CONSTRAINT fk_gate_arrival_session FOREIGN KEY(session_id) REFERENCES church_sessions(id),
 CONSTRAINT fk_gate_arrival_device FOREIGN KEY(device_id) REFERENCES church_gate_devices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
