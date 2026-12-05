-- Composite indexes for the queries every page runs (menu counts, lists sorted by date).

CREATE INDEX IF NOT EXISTS "Notification_tenantId_userId_isRead_perf_idx" ON "Notification"("tenantId", "userId", "isRead");
CREATE INDEX IF NOT EXISTS "Notification_tenantId_userId_created_perf_idx" ON "Notification"("tenantId", "userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Lead_tenantId_created_perf_idx" ON "Lead"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "ChatParticipant_employeeId_leftAt_archived_perf_idx" ON "ChatParticipant"("employeeId", "leftAt", "isArchived");
CREATE INDEX IF NOT EXISTS "ChatRoom_tenantId_lastMsg_perf_idx" ON "ChatRoom"("tenantId", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "ChatMessage_roomId_created_perf_idx" ON "ChatMessage"("roomId", "createdAt");
CREATE INDEX IF NOT EXISTS "SupportTicket_tenantId_status_perf_idx" ON "SupportTicket"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "LeaveRequest_tenantId_created_perf_idx" ON "LeaveRequest"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "LeaveRequest_tenantId_status_perf_idx" ON "LeaveRequest"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "Task_tenantId_status_perf_idx" ON "Task"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "Task_tenantId_created_perf_idx" ON "Task"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "Project_tenantId_status_perf_idx" ON "Project"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "Email_account_folder_deleted_received_perf_idx" ON "Email"("mailAccountId", "folder", "deletedAt", "receivedAt");
CREATE INDEX IF NOT EXISTS "Email_tenantId_owner_account_folder_isRead_perf_idx" ON "Email"("tenantId", "mailboxOwnerUserId", "mailAccountId", "folder", "isRead");
