-- Optional privately held self-reported details; never a member record.
CREATE TABLE IF NOT EXISTS church_gate_visitor_profiles (
  arrival_id CHAR(36) NOT NULL PRIMARY KEY,
  locality VARCHAR(80) NULL,
  occupation VARCHAR(80) NULL,
  CONSTRAINT fk_gate_visitor_profile_arrival FOREIGN KEY(arrival_id)
    REFERENCES church_gate_managed_arrivals(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
