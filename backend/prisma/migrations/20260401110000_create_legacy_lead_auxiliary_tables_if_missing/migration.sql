-- These legacy, roofing-gated models pre-date the checked-in migration chain.
-- Keep their storage available for explicitly enabled legacy tenants while
-- allowing a fresh Sales CRM database to apply all later migrations.
CREATE TABLE IF NOT EXISTS "LeadContactedDetails" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "propertyType" TEXT NOT NULL,
  "numberOfStories" TEXT NOT NULL,
  "approxRoofAge" TEXT NOT NULL,
  "currentRoofMaterial" TEXT,
  "mainIssue" TEXT[] NOT NULL,
  "urgencyLevel" TEXT NOT NULL,
  "issueStartTimeline" TEXT NOT NULL,
  "isInsuranceClaim" BOOLEAN NOT NULL,
  "insuranceCompany" TEXT,
  "claimFiled" TEXT,
  "dateOfDamage" TIMESTAMP(3),
  "claimNumber" TEXT,
  "decisionMaker" TEXT NOT NULL,
  "decisionTimeline" TEXT NOT NULL,
  "gettingOtherQuotes" BOOLEAN,
  "contactNotes" TEXT NOT NULL,
  "leadTemperature" TEXT NOT NULL,
  "estimatedDealValue" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "LeadContactedDetails_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeadContactedDetails_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LeadContactedDetails_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "LeadContactedDetails_leadId_key"
ON "LeadContactedDetails"("leadId");
CREATE INDEX IF NOT EXISTS "LeadContactedDetails_tenantId_idx"
ON "LeadContactedDetails"("tenantId");
CREATE INDEX IF NOT EXISTS "LeadContactedDetails_tenantId_leadId_idx"
ON "LeadContactedDetails"("tenantId", "leadId");

CREATE TABLE IF NOT EXISTS "LeadInspection" (
  "id" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "inspectionDate" TIMESTAMP(3),
  "inspectorName" TEXT,
  "inspectionType" TEXT,
  "weatherConditions" TEXT,
  "accessMethod" TEXT,
  "overallCondition" TEXT,
  "roofStyle" TEXT,
  "roofPitch" TEXT,
  "totalSquares" DECIMAL(10,2),
  "ridgeLength" DECIMAL(10,2),
  "valleyLength" DECIMAL(10,2),
  "eaveLength" DECIMAL(10,2),
  "rakeLength" DECIMAL(10,2),
  "numberOfLayers" INTEGER,
  "deckingType" TEXT,
  "deckingCondition" TEXT,
  "underlaymentType" TEXT,
  "ventilationType" TEXT,
  "ventilationCount" INTEGER,
  "flashingCondition" TEXT,
  "gutterCondition" TEXT,
  "skylightCount" INTEGER,
  "skylightCondition" TEXT,
  "chimneyPresent" BOOLEAN DEFAULT false,
  "chimneyCondition" TEXT,
  "soffitFasciaCondition" TEXT,
  "dripEdgePresent" BOOLEAN DEFAULT false,
  "dripEdgeCondition" TEXT,
  "iceWaterShieldPresent" BOOLEAN DEFAULT false,
  "stormDamageFound" BOOLEAN DEFAULT false,
  "windDamageDetails" TEXT,
  "hailDamageDetails" TEXT,
  "hailSizeFound" TEXT,
  "testSquareResults" TEXT,
  "interiorDamageFound" BOOLEAN DEFAULT false,
  "interiorDamageDetails" TEXT,
  "photosTakenCount" INTEGER,
  "overallDamageRating" TEXT,
  "proposedMaterial" TEXT,
  "shingleBrand" TEXT,
  "shingleLine" TEXT,
  "shingleColor" TEXT,
  "underlaymentChoice" TEXT,
  "ridgeCapType" TEXT,
  "ventilationPlan" TEXT,
  "dripEdgeColor" TEXT,
  "warrantyType" TEXT,
  "warrantyYears" INTEGER,
  "materialCost" DECIMAL(15,2),
  "laborCost" DECIMAL(15,2),
  "tearOffCost" DECIMAL(15,2),
  "permitCost" DECIMAL(15,2),
  "dumpsterCost" DECIMAL(15,2),
  "miscCost" DECIMAL(15,2),
  "subtotal" DECIMAL(15,2),
  "overheadPercent" DECIMAL(5,2),
  "profitPercent" DECIMAL(5,2),
  "totalEstimate" DECIMAL(15,2),
  "customerPrice" DECIMAL(15,2),
  "depositRequired" DECIMAL(15,2),
  "depositCollected" BOOLEAN DEFAULT false,
  "paymentMethod" TEXT,
  "estimateStatus" TEXT,
  "tentativeStartDate" TIMESTAMP(3),
  "estimatedDuration" TEXT,
  "crewSize" INTEGER,
  "crewLeadName" TEXT,
  "materialsOrdered" BOOLEAN DEFAULT false,
  "materialsDeliveryDate" TIMESTAMP(3),
  "permitPulled" BOOLEAN DEFAULT false,
  "permitNumber" TEXT,
  "dumpsterOrdered" BOOLEAN DEFAULT false,
  "dumpsterDeliveryDate" TIMESTAMP(3),
  "inspectorNotes" TEXT,
  "customerFeedback" TEXT,
  "internalNotes" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "LeadInspection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeadInspection_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LeadInspection_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "LeadInspection_leadId_idx" ON "LeadInspection"("leadId");
CREATE INDEX IF NOT EXISTS "LeadInspection_tenantId_idx" ON "LeadInspection"("tenantId");
CREATE INDEX IF NOT EXISTS "LeadInspection_inspectionDate_idx" ON "LeadInspection"("inspectionDate");
CREATE INDEX IF NOT EXISTS "LeadInspection_estimateStatus_idx" ON "LeadInspection"("estimateStatus");

CREATE TABLE IF NOT EXISTS "LeadInsuranceClaim" (
  "id" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "claimNumber" TEXT,
  "insuranceEstimateACV" DECIMAL(15,2),
  "recoverableDepreciation" DECIMAL(15,2),
  "fullRCVAmount" DECIMAL(15,2),
  "deductibleAmount" DECIMAL(15,2),
  "supplementNeeded" BOOLEAN DEFAULT false,
  "supplementAmount" DECIMAL(15,2),
  "supplementStatus" TEXT,
  "mortgageCompanyName" TEXT,
  "mortgageCompanyAddress" TEXT,
  "mortgageLoanNumber" TEXT,
  "claimStatus" TEXT,
  "claimNotes" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "LeadInsuranceClaim_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeadInsuranceClaim_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LeadInsuranceClaim_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "LeadInsuranceClaim_leadId_idx" ON "LeadInsuranceClaim"("leadId");
CREATE INDEX IF NOT EXISTS "LeadInsuranceClaim_tenantId_idx" ON "LeadInsuranceClaim"("tenantId");
CREATE INDEX IF NOT EXISTS "LeadInsuranceClaim_claimStatus_idx" ON "LeadInsuranceClaim"("claimStatus");
