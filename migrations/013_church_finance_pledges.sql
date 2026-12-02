-- Commitments are not cash receipts. Apply after 012_church_finance.sql.
CREATE TABLE IF NOT EXISTS church_finance_pledges (
 id CHAR(36) PRIMARY KEY,
 member_id CHAR(36) NOT NULL,
 purpose VARCHAR(150) NOT NULL,
 amount_pesewas BIGINT UNSIGNED NOT NULL,
 pledged_date DATE NOT NULL,
 due_date DATE NULL,
 cancelled_at DATETIME NULL,
 created_by VARCHAR(64) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY pledge_member(member_id,pledged_date),
 CONSTRAINT fk_pledge_member FOREIGN KEY(member_id) REFERENCES church_members(id),
 CONSTRAINT pledge_positive CHECK(amount_pesewas BETWEEN 1 AND 999999999999),
 CONSTRAINT pledge_dates CHECK(due_date IS NULL OR due_date>=pledged_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS church_finance_pledge_allocations (
 pledge_id CHAR(36) NOT NULL,
 transaction_id CHAR(36) NOT NULL,
 amount_pesewas BIGINT UNSIGNED NOT NULL,
 created_by VARCHAR(64) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(pledge_id,transaction_id),
 KEY allocation_transaction(transaction_id),
 CONSTRAINT fk_allocation_pledge FOREIGN KEY(pledge_id) REFERENCES church_finance_pledges(id),
 CONSTRAINT fk_allocation_transaction FOREIGN KEY(transaction_id) REFERENCES church_finance_transactions(id),
 CONSTRAINT allocation_positive CHECK(amount_pesewas BETWEEN 1 AND 999999999999)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
