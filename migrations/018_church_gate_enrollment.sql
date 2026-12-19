-- First-open requests do not grant access until a named Owner approves them.
CREATE TABLE IF NOT EXISTS church_gate_enrollment (
 id CHAR(36) NOT NULL PRIMARY KEY,
 proof_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 reference CHAR(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 status VARCHAR(8) NOT NULL,
 requested_at DATETIME NOT NULL, expires_at DATETIME NOT NULL,
 decided_at DATETIME NULL, device_id CHAR(36) NULL UNIQUE,
 KEY gate_enrollment_status(status,expires_at),
 KEY gate_enrollment_retention(requested_at),
 CONSTRAINT fk_gate_enrollment_device FOREIGN KEY(device_id) REFERENCES church_gate_managed_devices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
