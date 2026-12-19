-- Optional aggregate headcount, never an individual demographic or child record.
CREATE TABLE IF NOT EXISTS church_gate_arrival_breakdown (
 arrival_id CHAR(36) NOT NULL PRIMARY KEY,
 adult_men TINYINT UNSIGNED NOT NULL, adult_women TINYINT UNSIGNED NOT NULL,
 children TINYINT UNSIGNED NOT NULL, unspecified TINYINT UNSIGNED NOT NULL,
 CONSTRAINT fk_gate_breakdown_arrival FOREIGN KEY(arrival_id) REFERENCES church_gate_managed_arrivals(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
