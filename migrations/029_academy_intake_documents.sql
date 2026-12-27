-- DRAFT ONLY: apply in disposable review DB, do not enable or use for real applicant data.
CREATE TABLE IF NOT EXISTS academy_application_intake (
 application_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 requirements_version INT UNSIGNED NULL,
 education_level ENUM('none','basic','secondary','tertiary','other','prefer_not') NULL,
 relevant_training VARCHAR(300) NULL,
 verified_at DATETIME NULL,
 ready_at DATETIME NULL,
 CONSTRAINT fk_academy_intake_application FOREIGN KEY(application_id) REFERENCES academy_applications(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS academy_application_documents (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 application_id BIGINT UNSIGNED NOT NULL,
 document_kind ENUM('education_evidence','training_evidence','other_requested') NOT NULL,
 validated_mime ENUM('application/pdf','image/jpeg','image/png') NOT NULL,
 byte_size INT UNSIGNED NOT NULL,
 sha256 BINARY(32) NOT NULL,
 content MEDIUMBLOB NOT NULL,
 scanner_version VARCHAR(80) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at DATETIME NOT NULL,
 UNIQUE KEY uq_intake_document(application_id,sha256),
 INDEX idx_intake_document_expiry(expires_at),
 CONSTRAINT fk_academy_document_application FOREIGN KEY(application_id) REFERENCES academy_applications(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS academy_application_document_audit (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 application_id BIGINT UNSIGNED NOT NULL,
 document_id BIGINT UNSIGNED NOT NULL,
 actor_staff_id VARCHAR(191) NOT NULL,
 action ENUM('download') NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_document_audit_application(application_id,created_at)
) ENGINE=InnoDB;
