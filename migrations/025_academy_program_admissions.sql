-- Apply after migrations 010 and 011, first against a staging database.
ALTER TABLE academy_applications
 MODIFY course_id BIGINT UNSIGNED NULL,
 ADD COLUMN program_id BIGINT UNSIGNED NULL AFTER course_id,
 ADD UNIQUE KEY uq_academy_application_program_email (program_id,email),
 ADD CONSTRAINT fk_academy_application_program FOREIGN KEY (program_id) REFERENCES academy_programs(id) ON DELETE RESTRICT,
 ADD CONSTRAINT ck_academy_application_target CHECK ((course_id IS NULL) <> (program_id IS NULL));

CREATE TABLE academy_application_courses (
 application_id BIGINT UNSIGNED NOT NULL,
 course_id BIGINT UNSIGNED NOT NULL,
 position INT UNSIGNED NOT NULL,
 PRIMARY KEY (application_id,course_id),
 CONSTRAINT fk_academy_application_snapshot FOREIGN KEY (application_id) REFERENCES academy_applications(id) ON DELETE CASCADE,
 CONSTRAINT fk_academy_application_snapshot_course FOREIGN KEY (course_id) REFERENCES academy_courses(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
