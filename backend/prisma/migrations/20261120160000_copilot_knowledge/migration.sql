CREATE TABLE "CopilotKnowledgeSource" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "audienceAll" BOOLEAN NOT NULL DEFAULT false,
  "allowedEmployeeIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "approvedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "createdById" TEXT NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CopilotKnowledgeSource_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CopilotKnowledgeSource_tenantId_approvedAt_revokedAt_idx" ON "CopilotKnowledgeSource"("tenantId", "approvedAt", "revokedAt");
CREATE INDEX "CopilotKnowledgeSource_tenantId_createdAt_idx" ON "CopilotKnowledgeSource"("tenantId", "createdAt");
CREATE INDEX "CopilotKnowledgeSource_search_idx" ON "CopilotKnowledgeSource" USING GIN (to_tsvector('english', "title" || ' ' || "content"));
ALTER TABLE "CopilotKnowledgeSource" ADD CONSTRAINT "CopilotKnowledgeSource_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
