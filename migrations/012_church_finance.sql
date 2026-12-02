-- Additive finance schema; no changes to existing church records.
CREATE TABLE IF NOT EXISTS church_finance_transactions (
 id CHAR(36) PRIMARY KEY,
 receipt_reference VARCHAR(64) NOT NULL,
 idempotency_key VARCHAR(100) NOT NULL,
 direction ENUM('income','expense') NOT NULL,
 category VARCHAR(80) NOT NULL,
 amount_pesewas BIGINT UNSIGNED NOT NULL,
 currency CHAR(3) NOT NULL DEFAULT 'GHS',
 payment_method ENUM('cash','bank_transfer','mobile_money','other') NOT NULL,
 external_reference VARCHAR(190) NULL,
 member_id CHAR(36) NULL,
 description VARCHAR(500) NULL,
 transaction_date DATE NOT NULL,
 status ENUM('pending','approved','rejected','voided') NOT NULL DEFAULT 'pending',
 created_by VARCHAR(64) NOT NULL,
 reviewed_by VARCHAR(64) NULL,
 reviewed_at DATETIME NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY finance_receipt(receipt_reference),
 UNIQUE KEY finance_idempotency(idempotency_key),
 KEY finance_reporting(transaction_date,status,direction),
 KEY finance_member(member_id,transaction_date),
 CONSTRAINT fk_finance_member FOREIGN KEY(member_id) REFERENCES church_members(id),
 CONSTRAINT finance_positive CHECK(amount_pesewas BETWEEN 1 AND 999999999999),
 CONSTRAINT finance_currency CHECK(currency='GHS'),
 CONSTRAINT finance_separation CHECK(reviewed_by IS NULL OR reviewed_by <> created_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS church_finance_activity (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 transaction_id CHAR(36) NOT NULL,
 actor_id VARCHAR(64) NOT NULL,
 action ENUM('created','approved','rejected','voided') NOT NULL,
 reason VARCHAR(500) NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY finance_activity_transaction(transaction_id,id),
 CONSTRAINT fk_finance_activity_transaction FOREIGN KEY(transaction_id) REFERENCES church_finance_transactions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
