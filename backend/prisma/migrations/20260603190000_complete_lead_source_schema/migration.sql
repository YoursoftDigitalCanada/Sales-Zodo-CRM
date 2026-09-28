-- Lead-source integrations were historically introduced with schema syncs.
-- Materialize that schema before the Form Builder migration extends its type.
DO $$
BEGIN
  CREATE TYPE "LeadSourceType" AS ENUM (
    'COLD_CALL', 'EMAIL_CAMPAIGN', 'GOOGLE_ADS', 'REFERRAL',
    'SOCIAL_MEDIA', 'TRADE_SHOW', 'WALK_IN', 'WEBSITE'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "LeadSourceCategory" AS ENUM ('DIGITAL', 'MANUAL');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "IntegrationStatus" AS ENUM ('DISCONNECTED', 'CONNECTING', 'CONNECTED', 'ERROR', 'EXPIRED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "AssignmentMethod" AS ENUM ('MANUAL_ASSIGN', 'ROUND_ROBIN', 'TERRITORY', 'LOAD_BALANCE', 'FIRST_AVAILABLE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "LeadSourceStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'PAUSED', 'ARCHIVED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "LeadSource"
  ADD COLUMN IF NOT EXISTS "slug" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceType" "LeadSourceType" NOT NULL DEFAULT 'WEBSITE',
  ADD COLUMN IF NOT EXISTS "category" "LeadSourceCategory" NOT NULL DEFAULT 'DIGITAL',
  ADD COLUMN IF NOT EXISTS "icon" TEXT,
  ADD COLUMN IF NOT EXISTS "color" TEXT,
  ADD COLUMN IF NOT EXISTS "integrationStatus" "IntegrationStatus" NOT NULL DEFAULT 'DISCONNECTED',
  ADD COLUMN IF NOT EXISTS "integrationConfig" JSONB,
  ADD COLUMN IF NOT EXISTS "webhookUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "webhookSecret" TEXT,
  ADD COLUMN IF NOT EXISTS "apiEndpoint" TEXT,
  ADD COLUMN IF NOT EXISTS "accessToken" TEXT,
  ADD COLUMN IF NOT EXISTS "refreshToken" TEXT,
  ADD COLUMN IF NOT EXISTS "tokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "tokenScopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "externalAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "externalAccountName" TEXT,
  ADD COLUMN IF NOT EXISTS "costPerLead" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "monthlyBudget" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "autoSyncCost" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "autoAssign" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "assignmentMethod" "AssignmentMethod" NOT NULL DEFAULT 'MANUAL_ASSIGN',
  ADD COLUMN IF NOT EXISTS "assignedUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "assignedTeamId" TEXT,
  ADD COLUMN IF NOT EXISTS "territoryRules" JSONB,
  ADD COLUMN IF NOT EXISTS "sendWelcomeEmail" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "welcomeEmailTemplateId" TEXT,
  ADD COLUMN IF NOT EXISTS "sendWelcomeSms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "welcomeSmsTemplateId" TEXT,
  ADD COLUMN IF NOT EXISTS "createFollowupTask" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "followupDelayMinutes" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS "notifyAssignee" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "notificationChannels" TEXT[] NOT NULL DEFAULT ARRAY['email', 'in_app']::TEXT[],
  ADD COLUMN IF NOT EXISTS "fieldMapping" JSONB,
  ADD COLUMN IF NOT EXISTS "defaultValues" JSONB,
  ADD COLUMN IF NOT EXISTS "totalLeads" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "convertedLeads" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "totalRevenue" DECIMAL(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastLeadAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "statsUpdatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "status" "LeadSourceStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "lastSyncAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastError" TEXT,
  ADD COLUMN IF NOT EXISTS "lastErrorAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "errorCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "createdById" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "LeadSource_tenantId_name_key"
ON "LeadSource"("tenantId", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "LeadSource_tenantId_slug_key"
ON "LeadSource"("tenantId", "slug");
CREATE INDEX IF NOT EXISTS "LeadSource_isActive_idx" ON "LeadSource"("isActive");
CREATE INDEX IF NOT EXISTS "LeadSource_sourceType_idx" ON "LeadSource"("sourceType");
CREATE INDEX IF NOT EXISTS "LeadSource_status_idx" ON "LeadSource"("status");
CREATE INDEX IF NOT EXISTS "LeadSource_integrationStatus_idx" ON "LeadSource"("integrationStatus");

CREATE TABLE IF NOT EXISTS "LeadSourceCredential" (
  "id" TEXT NOT NULL,
  "leadSourceId" TEXT NOT NULL,
  "credentialKey" TEXT NOT NULL,
  "credentialValue" TEXT NOT NULL,
  "credentialType" TEXT NOT NULL DEFAULT 'api_key',
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LeadSourceCredential_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeadSourceCredential_leadSourceId_fkey"
    FOREIGN KEY ("leadSourceId") REFERENCES "LeadSource"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LeadSourceCredential_leadSourceId_credentialKey_key"
ON "LeadSourceCredential"("leadSourceId", "credentialKey");
CREATE INDEX IF NOT EXISTS "LeadSourceCredential_leadSourceId_idx"
ON "LeadSourceCredential"("leadSourceId");

CREATE TABLE IF NOT EXISTS "LeadSourceWebhook" (
  "id" TEXT NOT NULL,
  "leadSourceId" TEXT NOT NULL,
  "externalWebhookId" TEXT,
  "webhookUrl" TEXT NOT NULL,
  "webhookSecret" TEXT NOT NULL,
  "verifyToken" TEXT,
  "subscribedEvents" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "status" TEXT NOT NULL DEFAULT 'pending',
  "failureCount" INTEGER NOT NULL DEFAULT 0,
  "lastTriggeredAt" TIMESTAMP(3),
  "lastSuccessAt" TIMESTAMP(3),
  "lastFailureAt" TIMESTAMP(3),
  "lastFailureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadSourceWebhook_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeadSourceWebhook_leadSourceId_fkey"
    FOREIGN KEY ("leadSourceId") REFERENCES "LeadSource"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LeadSourceWebhook_leadSourceId_idx" ON "LeadSourceWebhook"("leadSourceId");
CREATE INDEX IF NOT EXISTS "LeadSourceWebhook_status_idx" ON "LeadSourceWebhook"("status");

CREATE TABLE IF NOT EXISTS "LeadSourceLog" (
  "id" TEXT NOT NULL,
  "leadSourceId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "direction" TEXT NOT NULL DEFAULT 'inbound',
  "requestPayload" JSONB,
  "responsePayload" JSONB,
  "errorMessage" TEXT,
  "processingTimeMs" INTEGER,
  "leadId" TEXT,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadSourceLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeadSourceLog_leadSourceId_fkey"
    FOREIGN KEY ("leadSourceId") REFERENCES "LeadSource"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LeadSourceLog_leadSourceId_createdAt_idx"
ON "LeadSourceLog"("leadSourceId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "LeadSourceLog_eventType_idx" ON "LeadSourceLog"("eventType");
CREATE INDEX IF NOT EXISTS "LeadSourceLog_status_idx" ON "LeadSourceLog"("status");
