-- Additive audit record; stage before enabling PAI_ACADEMY_RESULT_RELEASE_ENABLED.
CREATE TABLE IF NOT EXISTS academy_result_releases (
 assessment_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 released_by VARCHAR(191) NOT NULL,
 released_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT fk_academy_result_release_assessment FOREIGN KEY (assessment_id) REFERENCES academy_assessments(id) ON DELETE RESTRICT
) ENGINE=InnoDB;
