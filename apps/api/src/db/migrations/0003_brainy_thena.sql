CREATE INDEX "dispute_docs_dispute_id_idx" ON "dispute_documents" USING btree ("dispute_id");--> statement-breakpoint
CREATE INDEX "disputes_user_created_idx" ON "disputes" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "disputes_transaction_id_idx" ON "disputes" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "disputes_status_created_idx" ON "disputes" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "disputes_assigned_to_idx" ON "disputes" USING btree ("assigned_to");