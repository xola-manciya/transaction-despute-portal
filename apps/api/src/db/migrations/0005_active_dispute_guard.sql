-- M-09: Partial unique index to prevent concurrent duplicate active disputes at
-- the database level.  The application-level existence check in
-- disputes.service.ts is a TOCTOU race; two simultaneous POSTs could both pass
-- it and both INSERT.  This index is the last line of defence.
CREATE UNIQUE INDEX "disputes_active_transaction_uniq"
  ON "disputes" ("transaction_id")
  WHERE "status" IN ('PENDING', 'UNDER_REVIEW', 'MORE_INFO_REQUESTED');
