-- M-09/V-042: Partial unique index to prevent concurrent duplicate active disputes.
-- CONCURRENTLY avoids a full table lock so the migration does not block live traffic.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "disputes_active_transaction_uniq"
  ON "disputes" ("transaction_id")
  WHERE "status" IN ('PENDING', 'UNDER_REVIEW', 'MORE_INFO_REQUESTED');
