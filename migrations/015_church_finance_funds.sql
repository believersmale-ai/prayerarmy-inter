CREATE TABLE IF NOT EXISTS church_finance_funds (
 id CHAR(36) PRIMARY KEY,
 name VARCHAR(120) NOT NULL UNIQUE,
 purpose VARCHAR(500) NOT NULL,
 restricted TINYINT(1) NOT NULL DEFAULT 1,
 created_by VARCHAR(64) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS church_finance_fund_transactions (
 transaction_id CHAR(36) PRIMARY KEY,
 fund_id CHAR(36) NOT NULL,
 FOREIGN KEY (transaction_id) REFERENCES church_finance_transactions(id),
 FOREIGN KEY (fund_id) REFERENCES church_finance_funds(id),
 KEY finance_fund_lookup (fund_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
