CREATE TABLE IF NOT EXISTS church_finance_giving (
 reference VARCHAR(64) PRIMARY KEY,
 email VARCHAR(254) NOT NULL,
 category VARCHAR(80) NOT NULL,
 fund_id CHAR(36) NULL,
 amount_pesewas BIGINT UNSIGNED NOT NULL CHECK (amount_pesewas BETWEEN 1 AND 999999999999),
 status ENUM('pending','verified') NOT NULL DEFAULT 'pending',
 provider_id VARCHAR(100) UNIQUE,
 transaction_id CHAR(36) UNIQUE,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 verified_at DATETIME NULL,
 FOREIGN KEY (fund_id) REFERENCES church_finance_funds(id),
 FOREIGN KEY (transaction_id) REFERENCES church_finance_transactions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
