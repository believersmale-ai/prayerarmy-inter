-- Optional Academy PDFs; apply in staging after 006 Academy foundation.
-- Existing study texts, reference URLs and PDF lesson imports are unchanged.
CREATE TABLE IF NOT EXISTS academy_private_materials (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 course_id BIGINT UNSIGNED NOT NULL,
 title VARCHAR(200) NOT NULL,
 description VARCHAR(500) NULL,
 byte_size INT UNSIGNED NOT NULL,
 pdf MEDIUMBLOB NOT NULL,
 published TINYINT(1) NOT NULL DEFAULT 0,
 uploaded_by VARCHAR(191) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_private_materials_course(course_id,published,id),
 CONSTRAINT fk_private_materials_course FOREIGN KEY(course_id) REFERENCES academy_courses(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
