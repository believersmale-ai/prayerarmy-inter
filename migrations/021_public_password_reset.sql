-- Optional public-account recovery. No token plaintext or copied email addresses.
CREATE TABLE IF NOT EXISTS public_password_reset_outbox (
 request_id CHAR(36) NOT NULL PRIMARY KEY,
 token_id BIGINT UNSIGNED NOT NULL UNIQUE,
 recipient_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 status VARCHAR(12) NOT NULL DEFAULT 'pending',
 attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 next_attempt_at DATETIME NOT NULL, claim_id CHAR(36) NULL, claimed_at DATETIME NULL,
 outcome VARCHAR(40) NULL, created_at DATETIME NOT NULL,
 KEY reset_mail_due(status,next_attempt_at),
 CONSTRAINT fk_reset_mail_token FOREIGN KEY(token_id) REFERENCES public_auth_tokens(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS public_password_reset_limits (
 email_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
 next_allowed DATETIME NOT NULL,
 KEY reset_limits_expiry(next_allowed)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
