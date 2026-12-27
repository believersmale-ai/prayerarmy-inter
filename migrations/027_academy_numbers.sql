-- Additive, staging first. Apply after Academy admissions and public identity migrations.
-- No backfill or production activation. Keep PAI_ACADEMY_NUMBERS_ENABLED off until verified.
CREATE TABLE IF NOT EXISTS academy_number_counters (
 kind ENUM('APP','STU') NOT NULL,
 issue_year SMALLINT UNSIGNED NOT NULL,
 next_number BIGINT UNSIGNED NOT NULL DEFAULT 1,
 PRIMARY KEY(kind,issue_year)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS academy_application_references (
 application_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 reference VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 issued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_academy_reference_application FOREIGN KEY(application_id) REFERENCES academy_applications(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS academy_student_numbers (
 account_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 student_number VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 issued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_academy_number_account FOREIGN KEY(account_id) REFERENCES public_accounts(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
