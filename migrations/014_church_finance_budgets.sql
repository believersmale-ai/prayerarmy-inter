-- Budget plans are independent of approved transaction history.
CREATE TABLE IF NOT EXISTS church_finance_budgets (
 id CHAR(36) PRIMARY KEY,
 budget_year SMALLINT UNSIGNED NOT NULL,
 budget_month TINYINT UNSIGNED NOT NULL DEFAULT 0,
 category VARCHAR(80) NOT NULL,
 amount_pesewas BIGINT UNSIGNED NOT NULL,
 created_by VARCHAR(64) NOT NULL,
 reviewed_by VARCHAR(64) NULL,
 status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 reviewed_at DATETIME NULL,
 CONSTRAINT finance_budget_year CHECK (budget_year BETWEEN 1900 AND 9999),
 CONSTRAINT finance_budget_month CHECK (budget_month BETWEEN 0 AND 12),
 CONSTRAINT finance_budget_amount CHECK (amount_pesewas BETWEEN 1 AND 999999999999),
 CONSTRAINT finance_budget_independent CHECK (reviewed_by IS NULL OR reviewed_by <> created_by),
 UNIQUE KEY finance_budget_period_category (budget_year,budget_month,category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
