-- AI sales assistant: saved chat history.
CREATE TABLE IF NOT EXISTS "AiAgentConversation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'New conversation',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "preview" TEXT NOT NULL DEFAULT '',
    "needsApproval" BOOLEAN NOT NULL DEFAULT false,
    "messages" JSONB NOT NULL DEFAULT '[]',
    "pending" JSONB,
    "transcript" JSONB NOT NULL DEFAULT '[]',
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiAgentConversation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ai_agent_conv_owner_recent_idx" ON "AiAgentConversation"("tenantId", "employeeId", "lastMessageAt");
