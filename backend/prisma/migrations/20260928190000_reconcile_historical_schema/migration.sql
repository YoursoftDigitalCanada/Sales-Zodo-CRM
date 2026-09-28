-- Reconcile historical schema created outside tracked Prisma migrations.
-- Existing objects are preserved; incompatible existing definitions must fail
-- the post-migration schema diff gate before deployment.

-- The historical `manual` migration sorts after timestamped migrations.
-- The import preparation migration created its first three tables already;
-- this audit table must exist before the reconciliation alters its default.
CREATE TABLE IF NOT EXISTS "BookkeepingAuditLog" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "tenantId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "beforeValue" JSONB,
    "afterValue" JSONB,
    "aiResponse" JSONB,
    "userId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BookkeepingAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EstimationMethod' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "EstimationMethod" AS ENUM ('PHYSICAL_INSPECTION', 'AI_ESTIMATION', 'BOTH');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ProjectType" AS ENUM ('REPAIR', 'REPLACEMENT', 'NEW_CONSTRUCTION', 'INSPECTION', 'MAINTENANCE', 'EMERGENCY', 'INSURANCE_CLAIM', 'COMMERCIAL', 'GUTTER', 'SIDING', 'OTHER');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PropertyType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "PropertyType" AS ENUM ('RESIDENTIAL', 'COMMERCIAL', 'MULTI_FAMILY', 'HOA', 'GOVERNMENT', 'INDUSTRIAL');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectPriority' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ProjectPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT', 'EMERGENCY');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PermitStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "PermitStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED', 'EXPIRED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'TimeEntryStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "TimeEntryStatus" AS ENUM ('CLOCKED_IN', 'COMPLETED', 'APPROVED', 'REJECTED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CrewNotificationType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "CrewNotificationType" AS ENUM ('JOB_ASSIGNED', 'SCHEDULE_CHANGE', 'APPROVAL', 'ALERT', 'MESSAGE', 'WEATHER');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PhotoCategory' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "PhotoCategory" AS ENUM ('BEFORE', 'DURING', 'PROGRESS', 'DELIVERY', 'AFTER', 'COMPLETED', 'INSPECTION', 'ISSUE', 'WARRANTY', 'DAMAGE', 'SAFETY', 'MATERIAL');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectTaskType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ProjectTaskType" AS ENUM ('GENERAL', 'MATERIAL_ORDER', 'PERMIT', 'SCHEDULING', 'INSPECTION', 'DOCUMENTATION', 'COMMUNICATION', 'PAYMENT', 'WARRANTY', 'FOLLOWUP');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectMaterialCategory' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ProjectMaterialCategory" AS ENUM ('ROOFING', 'SHINGLES', 'UNDERLAYMENT', 'FLASHING', 'VENTILATION', 'GUTTERS', 'FASTENERS', 'SEALANTS', 'LUMBER', 'EQUIPMENT', 'SAFETY', 'MISC');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MaterialOrderStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "MaterialOrderStatus" AS ENUM ('NOT_ORDERED', 'PENDING', 'ORDERED', 'BACKORDERED', 'PARTIAL', 'COMPLETE', 'CANCELLED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DeliveryStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SCHEDULED', 'IN_TRANSIT', 'DELIVERED', 'PARTIAL', 'RETURNED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WorkerType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "WorkerType" AS ENUM ('EMPLOYEE', 'SUBCONTRACTOR', 'TEMP', 'OWNER');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LaborActivityType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "LaborActivityType" AS ENUM ('GENERAL', 'TEAR_OFF', 'INSTALL_DECK', 'INSTALL_UNDERLAYMENT', 'INSTALL_SHINGLES', 'INSTALL_FLASHING', 'INSTALL_VENTS', 'INSTALL_GUTTERS', 'CLEANUP', 'REPAIR', 'INSPECTION', 'TRAVEL', 'BREAK');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectExpenseCategory' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ProjectExpenseCategory" AS ENUM ('PERMIT', 'DUMP_FEE', 'EQUIPMENT_RENTAL', 'FUEL', 'SUBCONTRACTOR', 'DELIVERY_FEE', 'INSPECTION_FEE', 'INSURANCE', 'MISC_SUPPLIES', 'TRAVEL', 'MEALS', 'PARKING', 'OTHER');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectPaymentStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ProjectPaymentStatus" AS ENUM ('UNPAID', 'PENDING', 'PAID', 'REFUNDED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CrewAssignmentStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "CrewAssignmentStatus" AS ENUM ('SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'POSTPONED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectDocumentCategory' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ProjectDocumentCategory" AS ENUM ('CONTRACT', 'CHANGE_ORDER', 'PERMIT', 'INSPECTION_REPORT', 'INSURANCE_CLAIM', 'INSURANCE_APPROVAL', 'SUPPLEMENT', 'WARRANTY', 'INVOICE', 'RECEIPT', 'PROPOSAL', 'MEASUREMENT_REPORT', 'MATERIAL_LIST', 'MANUFACTURER_SPECS', 'PHOTO', 'OTHER');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectNoteType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ProjectNoteType" AS ENUM ('GENERAL', 'ISSUE', 'RESOLUTION', 'CLIENT_REQUEST', 'CHANGE_ORDER', 'IMPORTANT', 'FOLLOW_UP');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CommunicationType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "CommunicationType" AS ENUM ('PHONE_CALL', 'TEXT_MESSAGE', 'SMS', 'EMAIL', 'IN_PERSON', 'VIDEO_CALL', 'VOICEMAIL');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CommunicationDirection' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "CommunicationDirection" AS ENUM ('INBOUND', 'OUTBOUND');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CommunicationStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "CommunicationStatus" AS ENUM ('SCHEDULED', 'ATTEMPTED', 'COMPLETED', 'MISSED', 'CANCELLED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'InspectionType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "InspectionType" AS ENUM ('INITIAL', 'PRE_CONSTRUCTION', 'PROGRESS', 'FINAL', 'WARRANTY', 'INSURANCE', 'CITY_PERMIT', 'HOA');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'InspectionStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "InspectionStatus" AS ENUM ('SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'POSTPONED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'InspectionResult' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "InspectionResult" AS ENUM ('PASSED', 'PASSED_WITH_NOTES', 'FAILED', 'CONDITIONAL', 'PENDING');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ChangeOrderReason' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ChangeOrderReason" AS ENUM ('CLIENT_REQUEST', 'UNFORESEEN_DAMAGE', 'CODE_REQUIREMENT', 'MATERIAL_CHANGE', 'SCOPE_CHANGE', 'INSURANCE_SUPPLEMENT', 'ERROR_CORRECTION', 'OTHER');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ChangeOrderStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "ChangeOrderStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WeatherType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "WeatherType" AS ENUM ('RAIN', 'SNOW', 'ICE', 'HIGH_WIND', 'EXTREME_HEAT', 'EXTREME_COLD', 'STORM', 'HURRICANE', 'TORNADO', 'OTHER');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PurchaseOrderStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'PENDING', 'SENT', 'CONFIRMED', 'PARTIAL_RECEIVED', 'RECEIVED', 'CANCELLED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'IncidentType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "IncidentType" AS ENUM ('INJURY', 'NEAR_MISS', 'PROPERTY_DAMAGE', 'HAZARD');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LeaveType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "LeaveType" AS ENUM ('VACATION', 'SICK', 'PERSONAL', 'UNPAID');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DocType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "DocType" AS ENUM ('CERT', 'LICENSE', 'TRAINING', 'POLICY', 'PAYSLIP');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EquipmentStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "EquipmentStatus" AS ENUM ('AVAILABLE', 'IN_USE', 'MAINTENANCE', 'RETIRED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EstimateStatus' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "EstimateStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SENT', 'ACCEPTED', 'REJECTED', 'INVOICED');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EstimateProjectType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "EstimateProjectType" AS ENUM ('RESIDENTIAL', 'COMMERCIAL', 'ROOFING', 'RENOVATION', 'NEW_CONSTRUCTION', 'REPAIR');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MaterialUnit' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "MaterialUnit" AS ENUM ('KG', 'M', 'PCS', 'SQFT', 'BAG', 'TON', 'LF', 'ROLL', 'BOX', 'BUNDLE', 'GAL', 'SHEET');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LabourType' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "LabourType" AS ENUM ('MASON', 'ELECTRICIAN', 'CARPENTER', 'ROOFER', 'HELPER', 'PLUMBER', 'PAINTER', 'HVAC', 'GENERAL');
  END IF;
END $reconcile$;

-- CreateEnum
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EquipmentMode' AND typnamespace = current_schema()::regnamespace) THEN
    CREATE TYPE "EquipmentMode" AS ENUM ('RENTAL', 'PURCHASE');
  END IF;
END $reconcile$;

-- DropIndex
DROP INDEX IF EXISTS "Client_industry_idx";

-- DropIndex
DROP INDEX IF EXISTS "Client_noOfEmployees_idx";

-- DropIndex
DROP INDEX IF EXISTS "Client_territory_idx";

-- DropIndex
DROP INDEX IF EXISTS "Contact_assignedToId_idx";

-- DropIndex
DROP INDEX IF EXISTS "Contact_relationshipStatus_idx";

-- DropIndex
DROP INDEX IF EXISTS "Contact_roleInBuyingProcess_idx";

-- DropIndex
DROP INDEX IF EXISTS "Contact_seniorityLevel_idx";

-- DropIndex
DROP INDEX IF EXISTS "Lead_buyingIntent_idx";

-- DropIndex
DROP INDEX IF EXISTS "Lead_leadType_idx";

-- DropIndex
DROP INDEX IF EXISTS "Lead_productInterest_idx";

-- DropIndex
DROP INDEX IF EXISTS "Lead_purchaseTimeline_idx";

-- DropIndex
DROP INDEX IF EXISTS "Lead_teamRegion_idx";

-- DropIndex
DROP INDEX IF EXISTS "Project_dealOwnerId_idx";

-- DropIndex
DROP INDEX IF EXISTS "Project_dealStatus_idx";

-- DropIndex
DROP INDEX IF EXISTS "Project_expectedClosureDate_idx";

-- DropIndex
DROP INDEX IF EXISTS "Project_sourceId_idx";

-- AlterTable
ALTER TABLE "BookkeepingAuditLog" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "bestTimeToContact" TEXT,
ADD COLUMN IF NOT EXISTS "budgetRange" TEXT,
ADD COLUMN IF NOT EXISTS "currentRoofMaterial" TEXT,
ADD COLUMN IF NOT EXISTS "doNotContact" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "hoaRestrictions" TEXT,
ADD COLUMN IF NOT EXISTS "insuranceCompanyName" TEXT,
ADD COLUMN IF NOT EXISTS "isHOA" TEXT,
ADD COLUMN IF NOT EXISTS "isHomeowner" TEXT,
ADD COLUMN IF NOT EXISTS "isInsuranceClaim" TEXT,
ADD COLUMN IF NOT EXISTS "language" TEXT,
ADD COLUMN IF NOT EXISTS "nextFollowUp" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "numberOfStories" TEXT,
ADD COLUMN IF NOT EXISTS "preferredContactMethod" TEXT,
ADD COLUMN IF NOT EXISTS "propertyType" TEXT,
ADD COLUMN IF NOT EXISTS "roofAge" TEXT,
ADD COLUMN IF NOT EXISTS "roofPitch" TEXT,
ADD COLUMN IF NOT EXISTS "roofSize" TEXT,
ADD COLUMN IF NOT EXISTS "secondaryPhone" TEXT,
ADD COLUMN IF NOT EXISTS "serviceType" TEXT,
ADD COLUMN IF NOT EXISTS "spouseCoOwnerName" TEXT,
ADD COLUMN IF NOT EXISTS "urgencyLevel" TEXT,
ADD COLUMN IF NOT EXISTS "warrantyExpiration" TIMESTAMP(3);

-- AlterTable
-- Historical contact rows can predate the default. Zero means no recorded interactions.
UPDATE "Contact" SET "totalInteractions" = 0 WHERE "totalInteractions" IS NULL;
ALTER TABLE "Contact" ALTER COLUMN "totalInteractions" SET NOT NULL;

-- AlterTable
ALTER TABLE "ContactDeal" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "CustomerSubscription" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Email" ADD COLUMN IF NOT EXISTS "leadId" TEXT,
ADD COLUMN IF NOT EXISTS "projectId" TEXT,
ADD COLUMN IF NOT EXISTS "quoteId" TEXT;

-- AlterTable
ALTER TABLE "EmailTemplate" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "File" ADD COLUMN IF NOT EXISTS "isStarred" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "leadId" TEXT,
ADD COLUMN IF NOT EXISTS "quoteId" TEXT;

-- AlterTable
ALTER TABLE "Folder" ADD COLUMN IF NOT EXISTS "isStarred" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ImportSession" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "projectId" TEXT,
ADD COLUMN IF NOT EXISTS "quoteId" TEXT;

-- AlterTable
ALTER TABLE "InvoicePayment" ADD COLUMN IF NOT EXISTS "projectId" TEXT;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "adjusterAssigned" TEXT,
ADD COLUMN IF NOT EXISTS "adjusterEmail" TEXT,
ADD COLUMN IF NOT EXISTS "adjusterMeetingDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "adjusterName" TEXT,
ADD COLUMN IF NOT EXISTS "adjusterPhone" TEXT,
ADD COLUMN IF NOT EXISTS "bestTimeToContact" TEXT,
ADD COLUMN IF NOT EXISTS "browserType" TEXT,
ADD COLUMN IF NOT EXISTS "budgetRange" TEXT,
ADD COLUMN IF NOT EXISTS "city" TEXT,
ADD COLUMN IF NOT EXISTS "claimNumber" TEXT,
ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "closureReason" TEXT,
ADD COLUMN IF NOT EXISTS "confirmedAddress" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "confirmedEmail" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "confirmedName" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "confirmedPhone" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "currentRoofMaterial" TEXT,
ADD COLUMN IF NOT EXISTS "damageOccurrenceDate" TEXT,
ADD COLUMN IF NOT EXISTS "deviceType" TEXT,
ADD COLUMN IF NOT EXISTS "disqualifiedReason" TEXT,
ADD COLUMN IF NOT EXISTS "duplicateOfLeadId" TEXT,
ADD COLUMN IF NOT EXISTS "estimationMethod" "EstimationMethod",
ADD COLUMN IF NOT EXISTS "financingNeeded" TEXT,
ADD COLUMN IF NOT EXISTS "followUpDateTime" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "gettingOtherQuotes" TEXT,
ADD COLUMN IF NOT EXISTS "hasClaimBeenFiled" TEXT,
ADD COLUMN IF NOT EXISTS "hoaRestrictions" TEXT,
ADD COLUMN IF NOT EXISTS "inspectionAppointmentDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "insuranceCompanyName" TEXT,
ADD COLUMN IF NOT EXISTS "ipAddress" TEXT,
ADD COLUMN IF NOT EXISTS "isDecisionMaker" TEXT,
ADD COLUMN IF NOT EXISTS "isHOA" TEXT,
ADD COLUMN IF NOT EXISTS "isHomeowner" TEXT,
ADD COLUMN IF NOT EXISTS "isInsuranceClaim" TEXT,
ADD COLUMN IF NOT EXISTS "issueDescription" TEXT,
ADD COLUMN IF NOT EXISTS "knownDamageType" JSONB,
ADD COLUMN IF NOT EXISTS "landingPageURL" TEXT,
ADD COLUMN IF NOT EXISTS "leadCampaignUTM" TEXT,
ADD COLUMN IF NOT EXISTS "leadMediumUTM" TEXT,
ADD COLUMN IF NOT EXISTS "leadScore" INTEGER,
ADD COLUMN IF NOT EXISTS "leadSourceUTM" TEXT,
ADD COLUMN IF NOT EXISTS "nextStep" TEXT,
ADD COLUMN IF NOT EXISTS "numberOfOtherQuotes" INTEGER,
ADD COLUMN IF NOT EXISTS "numberOfStories" TEXT,
ADD COLUMN IF NOT EXISTS "ownershipType" TEXT,
ADD COLUMN IF NOT EXISTS "preferredContactMethod" TEXT,
ADD COLUMN IF NOT EXISTS "previousRoofWork" TEXT,
ADD COLUMN IF NOT EXISTS "previousRoofWorkDetails" TEXT,
ADD COLUMN IF NOT EXISTS "propertyAddress" TEXT,
ADD COLUMN IF NOT EXISTS "propertyType" TEXT,
ADD COLUMN IF NOT EXISTS "qualificationCallNotes" TEXT,
ADD COLUMN IF NOT EXISTS "reactivateAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "roofAge" TEXT,
ADD COLUMN IF NOT EXISTS "secondaryPhone" TEXT,
ADD COLUMN IF NOT EXISTS "spouseCoOwnerName" TEXT,
ADD COLUMN IF NOT EXISTS "state" TEXT,
ADD COLUMN IF NOT EXISTS "topPriority" TEXT,
ADD COLUMN IF NOT EXISTS "urgencyLevel" TEXT,
ADD COLUMN IF NOT EXISTS "zipCode" TEXT;

-- AlterTable
ALTER TABLE "PricingPlan" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "actualCost" DECIMAL(12,2),
ADD COLUMN IF NOT EXISTS "actualDuration" INTEGER,
ADD COLUMN IF NOT EXISTS "actualStartDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "adjusterEmail" TEXT,
ADD COLUMN IF NOT EXISTS "adjusterId" TEXT,
ADD COLUMN IF NOT EXISTS "adjusterName" TEXT,
ADD COLUMN IF NOT EXISTS "adjusterPhone" TEXT,
ADD COLUMN IF NOT EXISTS "claimNumber" TEXT,
ADD COLUMN IF NOT EXISTS "clientRating" INTEGER,
ADD COLUMN IF NOT EXISTS "clientReviewReceived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "clientReviewRequested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "completedById" TEXT,
ADD COLUMN IF NOT EXISTS "completionPercentage" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "createdById" TEXT,
ADD COLUMN IF NOT EXISTS "customFields" JSONB DEFAULT '{}',
ADD COLUMN IF NOT EXISTS "dateOfLoss" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "deductible" DECIMAL(10,2),
ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "estimatedCost" DECIMAL(12,2),
ADD COLUMN IF NOT EXISTS "estimatedDuration" INTEGER,
ADD COLUMN IF NOT EXISTS "estimatedStartDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "grossProfit" DECIMAL(12,2),
ADD COLUMN IF NOT EXISTS "insuranceApproved" BOOLEAN,
ADD COLUMN IF NOT EXISTS "insuranceApprovedAmount" DECIMAL(12,2),
ADD COLUMN IF NOT EXISTS "insuranceCompany" TEXT,
ADD COLUMN IF NOT EXISTS "internalNotes" TEXT,
ADD COLUMN IF NOT EXISTS "isCompleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "isInsuranceJob" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "jobSiteAddress" TEXT,
ADD COLUMN IF NOT EXISTS "jobSiteAddress2" TEXT,
ADD COLUMN IF NOT EXISTS "jobSiteCity" TEXT,
ADD COLUMN IF NOT EXISTS "jobSiteCountry" TEXT DEFAULT 'US',
ADD COLUMN IF NOT EXISTS "jobSiteState" TEXT,
ADD COLUMN IF NOT EXISTS "jobSiteZip" TEXT,
ADD COLUMN IF NOT EXISTS "latitude" DECIMAL(10,8),
ADD COLUMN IF NOT EXISTS "longitude" DECIMAL(11,8),
ADD COLUMN IF NOT EXISTS "permitApprovedDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "permitCost" DECIMAL(10,2),
ADD COLUMN IF NOT EXISTS "permitNumber" TEXT,
ADD COLUMN IF NOT EXISTS "permitPulledDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "permitRequired" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "permitStatus" "PermitStatus",
ADD COLUMN IF NOT EXISTS "policyNumber" TEXT,
ADD COLUMN IF NOT EXISTS "priority" "ProjectPriority" NOT NULL DEFAULT 'NORMAL',
ADD COLUMN IF NOT EXISTS "profitMargin" DECIMAL(5,2),
ADD COLUMN IF NOT EXISTS "projectManagerId" TEXT,
ADD COLUMN IF NOT EXISTS "projectNumber" TEXT,
ADD COLUMN IF NOT EXISTS "projectType" "ProjectType" NOT NULL DEFAULT 'REPLACEMENT',
ADD COLUMN IF NOT EXISTS "propertyType" "PropertyType" NOT NULL DEFAULT 'RESIDENTIAL',
ADD COLUMN IF NOT EXISTS "qualityScore" INTEGER,
ADD COLUMN IF NOT EXISTS "quoteId" TEXT,
ADD COLUMN IF NOT EXISTS "roofLayers" INTEGER DEFAULT 1,
ADD COLUMN IF NOT EXISTS "roofPitch" TEXT,
ADD COLUMN IF NOT EXISTS "roofSquares" DECIMAL(10,2),
ADD COLUMN IF NOT EXISTS "roofType" TEXT,
ADD COLUMN IF NOT EXISTS "salesRepId" TEXT,
ADD COLUMN IF NOT EXISTS "shingleColor" TEXT,
ADD COLUMN IF NOT EXISTS "shingleManufacturer" TEXT,
ADD COLUMN IF NOT EXISTS "shingleProduct" TEXT,
ADD COLUMN IF NOT EXISTS "stageId" TEXT,
ADD COLUMN IF NOT EXISTS "stories" INTEGER DEFAULT 1,
ADD COLUMN IF NOT EXISTS "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN IF NOT EXISTS "warrantyNumber" TEXT,
ADD COLUMN IF NOT EXISTS "warrantyRegistered" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "warrantyRegisteredDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "warrantyType" TEXT,
ADD COLUMN IF NOT EXISTS "warrantyYears" INTEGER;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "paymentScheduleType" TEXT,
ADD COLUMN IF NOT EXISTS "publicToken" TEXT,
ADD COLUMN IF NOT EXISTS "roofEstimateId" TEXT,
ADD COLUMN IF NOT EXISTS "validDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN IF NOT EXISTS "warrantySelected" TEXT;

-- AlterTable
ALTER TABLE "RawTransaction" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "RoofEstimate" ADD COLUMN IF NOT EXISTS "attomPropertyId" TEXT,
ADD COLUMN IF NOT EXISTS "confidenceScore" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "correctionFactor" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "damageReport" JSONB,
ADD COLUMN IF NOT EXISTS "detectedLines" JSONB,
ADD COLUMN IF NOT EXISTS "eaveLengthFt" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "flaggedForReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "hipLengthFt" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "layers" INTEGER DEFAULT 1,
ADD COLUMN IF NOT EXISTS "leadId" TEXT,
ADD COLUMN IF NOT EXISTS "locationType" TEXT,
ADD COLUMN IF NOT EXISTS "measurementSource" TEXT,
ADD COLUMN IF NOT EXISTS "parcelPolygon" JSONB,
ADD COLUMN IF NOT EXISTS "photoUrls" JSONB,
ADD COLUMN IF NOT EXISTS "pitch" TEXT,
ADD COLUMN IF NOT EXISTS "pitchDegrees" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "placeId" TEXT,
ADD COLUMN IF NOT EXISTS "publicToken" TEXT,
ADD COLUMN IF NOT EXISTS "rakeLengthFt" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "ridgeLengthFt" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "roofPlanes" JSONB,
ADD COLUMN IF NOT EXISTS "roofPolygon" JSONB,
ADD COLUMN IF NOT EXISTS "roofType" TEXT,
ADD COLUMN IF NOT EXISTS "solarValidated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "stories" INTEGER DEFAULT 1,
ADD COLUMN IF NOT EXISTS "tearOffRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "trueSurfaceAreaSqft" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "valleyLengthFt" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "SalesCall" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "SalesSequence" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "SalesSequenceEnrollment" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "UploadedFile" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "UserAccess" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "clientId" TEXT,
    "projectId" TEXT,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectStage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#6B7280',
    "icon" TEXT,
    "order" INTEGER NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isCompleted" BOOLEAN NOT NULL DEFAULT false,
    "isCancelled" BOOLEAN NOT NULL DEFAULT false,
    "autoNotifyClient" BOOLEAN NOT NULL DEFAULT false,
    "clientNotificationTemplate" TEXT,
    "autoNotifyTeam" BOOLEAN NOT NULL DEFAULT false,
    "teamNotificationTemplate" TEXT,
    "autoCreateTask" BOOLEAN NOT NULL DEFAULT false,
    "taskTemplate" TEXT,
    "projectCount" INTEGER NOT NULL DEFAULT 0,
    "totalValue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectStageHistory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "enteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "exitedAt" TIMESTAMP(3),
    "durationMinutes" INTEGER,
    "changedById" TEXT,
    "notes" TEXT,
    CONSTRAINT "ProjectStageHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectTask" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "taskType" "ProjectTaskType" NOT NULL DEFAULT 'GENERAL',
    "priority" "TaskPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "TaskStatus" NOT NULL DEFAULT 'PENDING',
    "assignedToId" TEXT,
    "dueDate" TIMESTAMP(3),
    "startDate" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "estimatedMinutes" INTEGER,
    "actualMinutes" INTEGER,
    "isChecklist" BOOLEAN NOT NULL DEFAULT false,
    "checklistItems" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "parentTaskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    CONSTRAINT "ProjectTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectMaterial" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" "ProjectMaterialCategory" NOT NULL DEFAULT 'ROOFING',
    "sku" TEXT,
    "quantityNeeded" DECIMAL(10,2) NOT NULL,
    "quantityOrdered" DECIMAL(10,2),
    "quantityReceived" DECIMAL(10,2),
    "quantityUsed" DECIMAL(10,2),
    "quantityReturned" DECIMAL(10,2),
    "unit" TEXT NOT NULL DEFAULT 'each',
    "unitCost" DECIMAL(10,2) NOT NULL,
    "totalCost" DECIMAL(12,2) NOT NULL,
    "markup" DECIMAL(5,2),
    "sellPrice" DECIMAL(10,2),
    "supplierId" TEXT,
    "supplierName" TEXT,
    "purchaseOrderId" TEXT,
    "orderStatus" "MaterialOrderStatus" NOT NULL DEFAULT 'NOT_ORDERED',
    "orderedAt" TIMESTAMP(3),
    "orderedById" TEXT,
    "expectedDeliveryDate" TIMESTAMP(3),
    "actualDeliveryDate" TIMESTAMP(3),
    "deliveryStatus" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "deliveryNotes" TEXT,
    "deductFromInventory" BOOLEAN NOT NULL DEFAULT false,
    "inventoryItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectCrewAssignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "crewId" TEXT NOT NULL,
    "crewLeadId" TEXT,
    "scheduledStartDate" TIMESTAMP(3) NOT NULL,
    "scheduledEndDate" TIMESTAMP(3) NOT NULL,
    "actualStartDate" TIMESTAMP(3),
    "actualEndDate" TIMESTAMP(3),
    "status" "CrewAssignmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "workerCount" INTEGER NOT NULL DEFAULT 0,
    "assignedWorkers" JSONB,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectCrewAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectLabor" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT,
    "workerName" TEXT NOT NULL,
    "workerType" "WorkerType" NOT NULL DEFAULT 'EMPLOYEE',
    "crewAssignmentId" TEXT,
    "date" DATE NOT NULL,
    "startTime" TIMESTAMP(3),
    "endTime" TIMESTAMP(3),
    "hoursWorked" DECIMAL(5,2) NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "overtimeHours" DECIMAL(5,2),
    "taskId" TEXT,
    "activityType" "LaborActivityType" NOT NULL DEFAULT 'GENERAL',
    "description" TEXT,
    "hourlyRate" DECIMAL(10,2) NOT NULL,
    "overtimeRate" DECIMAL(10,2),
    "totalCost" DECIMAL(12,2) NOT NULL,
    "isBillable" BOOLEAN NOT NULL DEFAULT true,
    "billedToClient" BOOLEAN NOT NULL DEFAULT false,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "checkInLatitude" DECIMAL(10,8),
    "checkInLongitude" DECIMAL(11,8),
    "checkOutLatitude" DECIMAL(10,8),
    "checkOutLongitude" DECIMAL(11,8),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    CONSTRAINT "ProjectLabor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectExpense" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "category" "ProjectExpenseCategory" NOT NULL DEFAULT 'OTHER',
    "description" TEXT NOT NULL,
    "vendor" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "taxAmount" DECIMAL(10,2),
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "paymentMethod" "PaymentMethod",
    "paymentStatus" "ProjectPaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "paidAt" TIMESTAMP(3),
    "referenceNumber" TEXT,
    "receiptDocumentId" TEXT,
    "isReimbursable" BOOLEAN NOT NULL DEFAULT false,
    "reimbursedToId" TEXT,
    "reimbursedAt" TIMESTAMP(3),
    "billableToClient" BOOLEAN NOT NULL DEFAULT false,
    "billedToClient" BOOLEAN NOT NULL DEFAULT false,
    "expenseDate" DATE NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    CONSTRAINT "ProjectExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectDocument" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "category" "ProjectDocumentCategory" NOT NULL DEFAULT 'OTHER',
    "description" TEXT,
    "visibleToClient" BOOLEAN NOT NULL DEFAULT false,
    "requiresSignature" BOOLEAN NOT NULL DEFAULT false,
    "signedAt" TIMESTAMP(3),
    "signedById" TEXT,
    "signatureDocumentId" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "addedById" TEXT,
    CONSTRAINT "ProjectDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectPhoto" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "thumbnailUrl" TEXT,
    "filename" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "mimeType" TEXT NOT NULL,
    "category" "PhotoCategory" NOT NULL DEFAULT 'PROGRESS',
    "description" TEXT,
    "latitude" DECIMAL(10,8),
    "longitude" DECIMAL(11,8),
    "takenAt" TIMESTAMP(3),
    "takenById" TEXT,
    "taskId" TEXT,
    "visibleToClient" BOOLEAN NOT NULL DEFAULT false,
    "visibleToInsurance" BOOLEAN NOT NULL DEFAULT false,
    "aiAnalyzed" BOOLEAN NOT NULL DEFAULT false,
    "aiAnalysis" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploadedById" TEXT,
    CONSTRAINT "ProjectPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "noteType" "ProjectNoteType" NOT NULL DEFAULT 'GENERAL',
    "mentionedUserIds" TEXT[],
    "isInternal" BOOLEAN NOT NULL DEFAULT true,
    "visibleToClient" BOOLEAN NOT NULL DEFAULT false,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    CONSTRAINT "ProjectNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectCommunication" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" "CommunicationType" NOT NULL,
    "direction" "CommunicationDirection" NOT NULL,
    "subject" TEXT,
    "content" TEXT NOT NULL,
    "fromUserId" TEXT,
    "fromName" TEXT,
    "fromEmail" TEXT,
    "fromPhone" TEXT,
    "toClientId" TEXT,
    "toName" TEXT,
    "toEmail" TEXT,
    "toPhone" TEXT,
    "status" "CommunicationStatus" NOT NULL DEFAULT 'COMPLETED',
    "callDuration" INTEGER,
    "callRecordingUrl" TEXT,
    "emailMessageId" TEXT,
    "emailThreadId" TEXT,
    "attachmentIds" TEXT[],
    "communicatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    CONSTRAINT "ProjectCommunication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectInspection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" "InspectionType" NOT NULL,
    "scheduledDate" TIMESTAMP(3),
    "scheduledTime" TEXT,
    "actualDate" TIMESTAMP(3),
    "inspectorName" TEXT,
    "inspectorPhone" TEXT,
    "inspectorEmail" TEXT,
    "inspectionCompany" TEXT,
    "status" "InspectionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "result" "InspectionResult",
    "notes" TEXT,
    "failureReasons" TEXT[],
    "requiredFixes" TEXT,
    "reinspectionRequired" BOOLEAN NOT NULL DEFAULT false,
    "reinspectionDate" TIMESTAMP(3),
    "reportDocumentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    CONSTRAINT "ProjectInspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ChangeOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "changeOrderNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "reason" "ChangeOrderReason" NOT NULL,
    "previousContractValue" DECIMAL(12,2) NOT NULL,
    "changeAmount" DECIMAL(12,2) NOT NULL,
    "newContractValue" DECIMAL(12,2) NOT NULL,
    "status" "ChangeOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "clientApproved" BOOLEAN,
    "clientApprovedAt" TIMESTAMP(3),
    "clientSignatureId" TEXT,
    "isInsuranceSupplement" BOOLEAN NOT NULL DEFAULT false,
    "supplementNumber" TEXT,
    "insuranceApproved" BOOLEAN,
    "insuranceApprovedAmount" DECIMAL(12,2),
    "additionalDays" INTEGER,
    "documentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    CONSTRAINT "ChangeOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WeatherDelay" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "weatherType" "WeatherType" NOT NULL,
    "description" TEXT,
    "workdayLost" BOOLEAN NOT NULL DEFAULT true,
    "hoursLost" DECIMAL(5,2),
    "photoIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    CONSTRAINT "WeatherDelay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Crew" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "crewLeadId" TEXT,
    "memberIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "maxMembers" INTEGER NOT NULL DEFAULT 6,
    "defaultHourlyRate" DECIMAL(10,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "completedProjects" INTEGER NOT NULL DEFAULT 0,
    "averageRating" DECIMAL(3,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Crew_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Supplier" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "zip" TEXT,
    "accountNumber" TEXT,
    "paymentTerms" TEXT,
    "isPreferred" BOOLEAN NOT NULL DEFAULT false,
    "categories" "ProjectMaterialCategory"[],
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "poNumber" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "projectId" TEXT,
    "orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedDeliveryDate" TIMESTAMP(3),
    "actualDeliveryDate" TIMESTAMP(3),
    "subtotal" DECIMAL(12,2) NOT NULL,
    "taxAmount" DECIMAL(10,2),
    "shippingAmount" DECIMAL(10,2),
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "deliveryAddress" TEXT,
    "deliveryCity" TEXT,
    "deliveryState" TEXT,
    "deliveryZip" TEXT,
    "deliveryNotes" TEXT,
    "internalNotes" TEXT,
    "supplierNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "TimeEntry" (
    "id" TEXT NOT NULL,
    "description" TEXT,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3),
    "duration" INTEGER,
    "billable" BOOLEAN NOT NULL DEFAULT true,
    "hourlyRate" DECIMAL(10,2),
    "phase" TEXT,
    "notes" TEXT,
    "clockInLat" DOUBLE PRECISION,
    "clockInLng" DOUBLE PRECISION,
    "clockOutLat" DOUBLE PRECISION,
    "clockOutLng" DOUBLE PRECISION,
    "status" "TimeEntryStatus" NOT NULL DEFAULT 'CLOCKED_IN',
    "taskId" TEXT,
    "projectId" TEXT,
    "employeeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TimeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "JobNote" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "noteType" TEXT NOT NULL DEFAULT 'GENERAL',
    "photos" JSONB NOT NULL DEFAULT '[]',
    "visibility" TEXT NOT NULL DEFAULT 'INTERNAL',
    "projectId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "JobNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CrewNotification" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "type" "CrewNotificationType" NOT NULL DEFAULT 'ALERT',
    "read" BOOLEAN NOT NULL DEFAULT false,
    "employeeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CrewNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ChecklistTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChecklistTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ChecklistItem" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "inputType" TEXT NOT NULL DEFAULT 'YES_NO',
    "required" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "templateId" TEXT NOT NULL,
    CONSTRAINT "ChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ChecklistSubmission" (
    "id" TEXT NOT NULL,
    "responses" JSONB NOT NULL DEFAULT '{}',
    "photos" JSONB NOT NULL DEFAULT '[]',
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "templateId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    CONSTRAINT "ChecklistSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LocationPing" (
    "id" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION DEFAULT 0,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timeEntryId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    CONSTRAINT "LocationPing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "JobPhoto" (
    "id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "thumbnail" TEXT,
    "caption" TEXT,
    "category" "PhotoCategory" NOT NULL DEFAULT 'DURING',
    "phase" TEXT,
    "gpsLat" DOUBLE PRECISION,
    "gpsLng" DOUBLE PRECISION,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "projectId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    CONSTRAINT "JobPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "JobMessage" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "messageType" TEXT NOT NULL DEFAULT 'TEXT',
    "readBy" JSONB NOT NULL DEFAULT '[]',
    "projectId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Equipment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "serialNumber" TEXT,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "status" "EquipmentStatus" NOT NULL DEFAULT 'AVAILABLE',
    "notes" TEXT,
    "assignedToId" TEXT,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MaterialRequest" (
    "id" TEXT NOT NULL,
    "items" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "urgency" TEXT NOT NULL DEFAULT 'MEDIUM',
    "notes" TEXT,
    "projectId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MaterialRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "IncidentReport" (
    "id" TEXT NOT NULL,
    "type" "IncidentType" NOT NULL DEFAULT 'HAZARD',
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "description" TEXT NOT NULL,
    "photos" JSONB NOT NULL DEFAULT '[]',
    "witnesses" JSONB NOT NULL DEFAULT '[]',
    "actionTaken" TEXT,
    "location" TEXT,
    "gpsLat" DOUBLE PRECISION,
    "gpsLng" DOUBLE PRECISION,
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "projectId" TEXT NOT NULL,
    "reportedById" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    CONSTRAINT "IncidentReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LeaveRequest" (
    "id" TEXT NOT NULL,
    "type" "LeaveType" NOT NULL DEFAULT 'PERSONAL',
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "employeeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Availability" (
    "id" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL DEFAULT '08:00',
    "endTime" TEXT NOT NULL DEFAULT '17:00',
    "available" BOOLEAN NOT NULL DEFAULT true,
    "employeeId" TEXT NOT NULL,
    CONSTRAINT "Availability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EmployeeDocument" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "DocType" NOT NULL DEFAULT 'CERT',
    "fileUrl" TEXT NOT NULL,
    "expiryDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'VALID',
    "employeeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EmployeeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "JobCompletion" (
    "id" TEXT NOT NULL,
    "completionPhotos" JSONB NOT NULL DEFAULT '[]',
    "clientSignature" TEXT,
    "clientRating" INTEGER,
    "clientFeedback" TEXT,
    "completionNotes" TEXT,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "projectId" TEXT NOT NULL,
    "completedById" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    CONSTRAINT "JobCompletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CommunicationLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "leadId" TEXT,
    "type" "CommunicationType" NOT NULL,
    "direction" "CommunicationDirection" NOT NULL,
    "subject" TEXT,
    "content" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CommunicationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RoofMaterial" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "coveragePerUnit" DOUBLE PRECISION NOT NULL,
    "defaultPrice" DOUBLE PRECISION NOT NULL,
    "supplier" TEXT,
    "sku" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RoofMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RoofTakeoff" (
    "id" TEXT NOT NULL,
    "estimateId" TEXT NOT NULL,
    "scenarioName" TEXT NOT NULL DEFAULT 'default',
    "materialType" TEXT NOT NULL,
    "wasteFactor" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "adjustedAreaSqft" DOUBLE PRECISION,
    "laborRatePerSqft" DOUBLE PRECISION,
    "laborHours" DOUBLE PRECISION,
    "laborCost" DOUBLE PRECISION DEFAULT 0,
    "materialCost" DOUBLE PRECISION DEFAULT 0,
    "accessoryCost" DOUBLE PRECISION DEFAULT 0,
    "tearOffCost" DOUBLE PRECISION DEFAULT 0,
    "subtotal" DOUBLE PRECISION DEFAULT 0,
    "markupPercent" DOUBLE PRECISION DEFAULT 20,
    "profit" DOUBLE PRECISION DEFAULT 0,
    "totalPrice" DOUBLE PRECISION DEFAULT 0,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RoofTakeoff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RoofTakeoffItem" (
    "id" TEXT NOT NULL,
    "takeoffId" TEXT NOT NULL,
    "materialId" TEXT,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "wasteFactor" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "wasteQuantity" DOUBLE PRECISION NOT NULL,
    "totalQuantity" DOUBLE PRECISION NOT NULL,
    "totalPrice" DOUBLE PRECISION NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "RoofTakeoffItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RoofLaborRate" (
    "id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "rateType" TEXT NOT NULL,
    "rate" DOUBLE PRECISION NOT NULL,
    "condition" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RoofLaborRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Wallet" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "balance" DOUBLE PRECISION NOT NULL DEFAULT 500,
    "currency" TEXT NOT NULL DEFAULT 'CAD',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WalletTransaction" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "description" TEXT NOT NULL,
    "balanceAfter" DOUBLE PRECISION NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WalletTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RoofData" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'nearmap',
    "address" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "buildingOutline" JSONB,
    "roofOutline" JSONB,
    "propertyInsights" JSONB,
    "areaSqFt" DOUBLE PRECISION,
    "rawApiResponse" JSONB,
    "clientId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RoofData_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SolarRoofData" (
    "id" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "address" TEXT,
    "roofAreaSqft" DOUBLE PRECISION,
    "roofAreaMeters2" DOUBLE PRECISION,
    "roofSegments" JSONB,
    "pitchDegrees" DOUBLE PRECISION,
    "azimuthDegrees" DOUBLE PRECISION,
    "maxSunshineHours" DOUBLE PRECISION,
    "carbonOffset" DOUBLE PRECISION,
    "panelCapacity" INTEGER,
    "rawResponse" JSONB,
    "estimateId" TEXT,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SolarRoofData_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SuperAdmin" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'SUPER_ADMIN',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
    "twoFactorSecret" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "lastLoginIp" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SuperAdmin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Subscription" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planType" TEXT NOT NULL DEFAULT 'TRIAL',
    "billingCycle" TEXT NOT NULL DEFAULT 'MONTHLY',
    "status" TEXT NOT NULL DEFAULT 'TRIAL',
    "startDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextBillingDate" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "monthlyRate" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "totalPaid" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "failedPayments" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ConstructionEstimate" (
    "id" TEXT NOT NULL,
    "projectName" TEXT NOT NULL,
    "projectType" "EstimateProjectType" NOT NULL DEFAULT 'RESIDENTIAL',
    "status" "EstimateStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" "Currency" NOT NULL DEFAULT 'CAD',
    "paymentTerms" TEXT,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "address" TEXT NOT NULL,
    "formattedAddress" TEXT,
    "placeId" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "city" TEXT,
    "postalCode" TEXT,
    "country" TEXT DEFAULT 'CA',
    "satelliteImageUrl" TEXT,
    "totalMaterialCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalLabourCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalEquipmentCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalTransportCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxPercent" DOUBLE PRECISION NOT NULL DEFAULT 13,
    "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overheadPercent" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "overheadCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "profitPercent" DOUBLE PRECISION NOT NULL DEFAULT 15,
    "profitMargin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "miscellaneousCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "safetyEquipmentCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "wastagePercent" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "contingencyBudget" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grandTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "clientNotes" TEXT,
    "internalNotes" TEXT,
    "termsAndConditions" TEXT,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT,
    "leadId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConstructionEstimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EstimateMeasurement" (
    "id" TEXT NOT NULL,
    "roofArea" DOUBLE PRECISION,
    "ridgeLength" DOUBLE PRECISION,
    "valleyLength" DOUBLE PRECISION,
    "hipLength" DOUBLE PRECISION,
    "eaveLength" DOUBLE PRECISION,
    "rakeLength" DOUBLE PRECISION,
    "pitch" TEXT,
    "facets" INTEGER,
    "roofPlanes" INTEGER,
    "totalPerimeter" DOUBLE PRECISION,
    "slopeChange" DOUBLE PRECISION,
    "stepFlashing" DOUBLE PRECISION,
    "headwallFlashing" DOUBLE PRECISION,
    "source" TEXT DEFAULT 'manual',
    "eagleViewOrderId" TEXT,
    "eagleViewReportId" TEXT,
    "estimateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EstimateMeasurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EstimateMaterial" (
    "id" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "materialName" TEXT NOT NULL,
    "materialCategory" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unit" "MaterialUnit" NOT NULL DEFAULT 'PCS',
    "ratePerUnit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "supplierName" TEXT,
    "notes" TEXT,
    "estimateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EstimateMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EstimateLabour" (
    "id" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "labourType" "LabourType" NOT NULL DEFAULT 'GENERAL',
    "description" TEXT,
    "numberOfWorkers" INTEGER NOT NULL DEFAULT 1,
    "workingDays" INTEGER NOT NULL DEFAULT 1,
    "hoursPerDay" DOUBLE PRECISION NOT NULL DEFAULT 8,
    "ratePerDay" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overtimeHours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overtimeRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "baseCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overtimeCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estimateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EstimateLabour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EstimateEquipment" (
    "id" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "equipmentName" TEXT NOT NULL,
    "mode" "EquipmentMode" NOT NULL DEFAULT 'RENTAL',
    "numberOfUnits" INTEGER NOT NULL DEFAULT 1,
    "durationDays" INTEGER NOT NULL DEFAULT 1,
    "costPerDay" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estimateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EstimateEquipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EstimateTransport" (
    "id" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "transportType" TEXT NOT NULL,
    "distance" DOUBLE PRECISION,
    "numberOfTrips" INTEGER NOT NULL DEFAULT 1,
    "costPerTrip" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estimateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EstimateTransport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserAccess_employeeId_idx" ON "UserAccess"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserAccess_tenantId_idx" ON "UserAccess"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserAccess_clientId_idx" ON "UserAccess"("clientId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserAccess_projectId_idx" ON "UserAccess"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "UserAccess_employeeId_clientId_projectId_key" ON "UserAccess"("employeeId", "clientId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectStage_tenantId_order_idx" ON "ProjectStage"("tenantId", "order");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectStage_tenantId_slug_key" ON "ProjectStage"("tenantId", "slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectStageHistory_tenantId_projectId_idx" ON "ProjectStageHistory"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectStageHistory_projectId_enteredAt_idx" ON "ProjectStageHistory"("projectId", "enteredAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectTask_tenantId_projectId_idx" ON "ProjectTask"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectTask_projectId_status_idx" ON "ProjectTask"("projectId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectTask_assignedToId_status_idx" ON "ProjectTask"("assignedToId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectMaterial_tenantId_projectId_idx" ON "ProjectMaterial"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectMaterial_projectId_category_idx" ON "ProjectMaterial"("projectId", "category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectCrewAssignment_tenantId_projectId_idx" ON "ProjectCrewAssignment"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectCrewAssignment_crewId_scheduledStartDate_idx" ON "ProjectCrewAssignment"("crewId", "scheduledStartDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectLabor_tenantId_projectId_idx" ON "ProjectLabor"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectLabor_projectId_date_idx" ON "ProjectLabor"("projectId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectLabor_userId_date_idx" ON "ProjectLabor"("userId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectExpense_tenantId_projectId_idx" ON "ProjectExpense"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectExpense_projectId_category_idx" ON "ProjectExpense"("projectId", "category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectDocument_tenantId_projectId_idx" ON "ProjectDocument"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectDocument_projectId_category_idx" ON "ProjectDocument"("projectId", "category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectPhoto_tenantId_projectId_idx" ON "ProjectPhoto"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectPhoto_projectId_category_idx" ON "ProjectPhoto"("projectId", "category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectNote_tenantId_projectId_idx" ON "ProjectNote"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectNote_projectId_createdAt_idx" ON "ProjectNote"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectCommunication_tenantId_projectId_idx" ON "ProjectCommunication"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectCommunication_projectId_communicatedAt_idx" ON "ProjectCommunication"("projectId", "communicatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectInspection_tenantId_projectId_idx" ON "ProjectInspection"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectInspection_projectId_type_idx" ON "ProjectInspection"("projectId", "type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChangeOrder_tenantId_projectId_idx" ON "ChangeOrder"("tenantId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ChangeOrder_tenantId_projectId_changeOrderNumber_key" ON "ChangeOrder"("tenantId", "projectId", "changeOrderNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WeatherDelay_tenantId_projectId_idx" ON "WeatherDelay"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WeatherDelay_projectId_date_idx" ON "WeatherDelay"("projectId", "date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Crew_tenantId_isActive_idx" ON "Crew"("tenantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Crew_tenantId_name_key" ON "Crew"("tenantId", "name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Supplier_tenantId_isActive_idx" ON "Supplier"("tenantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Supplier_tenantId_name_key" ON "Supplier"("tenantId", "name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PurchaseOrder_tenantId_status_idx" ON "PurchaseOrder"("tenantId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PurchaseOrder_tenantId_supplierId_idx" ON "PurchaseOrder"("tenantId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PurchaseOrder_tenantId_poNumber_key" ON "PurchaseOrder"("tenantId", "poNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TimeEntry_tenantId_idx" ON "TimeEntry"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TimeEntry_employeeId_idx" ON "TimeEntry"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TimeEntry_projectId_idx" ON "TimeEntry"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TimeEntry_status_idx" ON "TimeEntry"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TimeEntry_startTime_idx" ON "TimeEntry"("startTime");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobNote_tenantId_idx" ON "JobNote"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobNote_projectId_idx" ON "JobNote"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobNote_employeeId_idx" ON "JobNote"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CrewNotification_employeeId_idx" ON "CrewNotification"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CrewNotification_tenantId_idx" ON "CrewNotification"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CrewNotification_read_idx" ON "CrewNotification"("read");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChecklistTemplate_tenantId_idx" ON "ChecklistTemplate"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChecklistItem_templateId_idx" ON "ChecklistItem"("templateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChecklistSubmission_tenantId_idx" ON "ChecklistSubmission"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChecklistSubmission_projectId_idx" ON "ChecklistSubmission"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChecklistSubmission_employeeId_idx" ON "ChecklistSubmission"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LocationPing_timeEntryId_idx" ON "LocationPing"("timeEntryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LocationPing_employeeId_idx" ON "LocationPing"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LocationPing_timestamp_idx" ON "LocationPing"("timestamp");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobPhoto_projectId_idx" ON "JobPhoto"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobPhoto_employeeId_idx" ON "JobPhoto"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobPhoto_tenantId_idx" ON "JobPhoto"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobPhoto_category_idx" ON "JobPhoto"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobMessage_projectId_idx" ON "JobMessage"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobMessage_senderId_idx" ON "JobMessage"("senderId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobMessage_tenantId_idx" ON "JobMessage"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Equipment_tenantId_idx" ON "Equipment"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Equipment_assignedToId_idx" ON "Equipment"("assignedToId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Equipment_status_idx" ON "Equipment"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MaterialRequest_tenantId_idx" ON "MaterialRequest"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MaterialRequest_projectId_idx" ON "MaterialRequest"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MaterialRequest_requestedById_idx" ON "MaterialRequest"("requestedById");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IncidentReport_tenantId_idx" ON "IncidentReport"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IncidentReport_projectId_idx" ON "IncidentReport"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IncidentReport_reportedById_idx" ON "IncidentReport"("reportedById");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IncidentReport_severity_idx" ON "IncidentReport"("severity");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeaveRequest_employeeId_idx" ON "LeaveRequest"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeaveRequest_tenantId_idx" ON "LeaveRequest"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LeaveRequest_status_idx" ON "LeaveRequest"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Availability_employeeId_idx" ON "Availability"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Availability_employeeId_dayOfWeek_key" ON "Availability"("employeeId", "dayOfWeek");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmployeeDocument_employeeId_idx" ON "EmployeeDocument"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmployeeDocument_tenantId_idx" ON "EmployeeDocument"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmployeeDocument_type_idx" ON "EmployeeDocument"("type");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "JobCompletion_projectId_key" ON "JobCompletion"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobCompletion_tenantId_idx" ON "JobCompletion"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobCompletion_completedById_idx" ON "JobCompletion"("completedById");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CommunicationLog_tenantId_createdAt_idx" ON "CommunicationLog"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CommunicationLog_tenantId_leadId_idx" ON "CommunicationLog"("tenantId", "leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CommunicationLog_tenantId_type_idx" ON "CommunicationLog"("tenantId", "type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofMaterial_tenantId_idx" ON "RoofMaterial"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofMaterial_category_idx" ON "RoofMaterial"("category");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RoofMaterial_tenantId_name_category_key" ON "RoofMaterial"("tenantId", "name", "category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofTakeoff_estimateId_idx" ON "RoofTakeoff"("estimateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofTakeoff_tenantId_idx" ON "RoofTakeoff"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofTakeoffItem_takeoffId_idx" ON "RoofTakeoffItem"("takeoffId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofTakeoffItem_materialId_idx" ON "RoofTakeoffItem"("materialId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofLaborRate_tenantId_idx" ON "RoofLaborRate"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Wallet_tenantId_key" ON "Wallet"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Wallet_tenantId_idx" ON "Wallet"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WalletTransaction_walletId_idx" ON "WalletTransaction"("walletId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WalletTransaction_createdAt_idx" ON "WalletTransaction"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofData_clientId_idx" ON "RoofData"("clientId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofData_tenantId_idx" ON "RoofData"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SolarRoofData_estimateId_idx" ON "SolarRoofData"("estimateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SolarRoofData_tenantId_idx" ON "SolarRoofData"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SolarRoofData_latitude_longitude_idx" ON "SolarRoofData"("latitude", "longitude");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SuperAdmin_email_key" ON "SuperAdmin"("email");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SuperAdmin_email_idx" ON "SuperAdmin"("email");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Subscription_tenantId_key" ON "Subscription"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Subscription_tenantId_idx" ON "Subscription"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Subscription_status_idx" ON "Subscription"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Subscription_planType_idx" ON "Subscription"("planType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_adminId_idx" ON "AdminAuditLog"("adminId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_action_idx" ON "AdminAuditLog"("action");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConstructionEstimate_tenantId_idx" ON "ConstructionEstimate"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConstructionEstimate_status_idx" ON "ConstructionEstimate"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConstructionEstimate_createdBy_idx" ON "ConstructionEstimate"("createdBy");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ConstructionEstimate_createdAt_idx" ON "ConstructionEstimate"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "EstimateMeasurement_estimateId_key" ON "EstimateMeasurement"("estimateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EstimateMeasurement_estimateId_idx" ON "EstimateMeasurement"("estimateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EstimateMaterial_estimateId_idx" ON "EstimateMaterial"("estimateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EstimateLabour_estimateId_idx" ON "EstimateLabour"("estimateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EstimateEquipment_estimateId_idx" ON "EstimateEquipment"("estimateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EstimateTransport_estimateId_idx" ON "EstimateTransport"("estimateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Email_leadId_idx" ON "Email"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Email_quoteId_idx" ON "Email"("quoteId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Email_projectId_idx" ON "Email"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "File_leadId_idx" ON "File"("leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "File_quoteId_idx" ON "File"("quoteId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Invoice_quoteId_idx" ON "Invoice"("quoteId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Invoice_projectId_idx" ON "Invoice"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "InvoicePayment_projectId_idx" ON "InvoicePayment"("projectId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_serviceType_idx" ON "Lead"("serviceType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_isInsuranceClaim_idx" ON "Lead"("isInsuranceClaim");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_zipCode_idx" ON "Lead"("zipCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Project_priority_idx" ON "Project"("priority");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Project_quoteId_idx" ON "Project"("quoteId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Project_stageId_idx" ON "Project"("stageId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Project_projectManagerId_idx" ON "Project"("projectManagerId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Project_createdAt_idx" ON "Project"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Project_deletedAt_idx" ON "Project"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Project_tenantId_projectNumber_key" ON "Project"("tenantId", "projectNumber");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Quote_publicToken_key" ON "Quote"("publicToken");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Quote_roofEstimateId_idx" ON "Quote"("roofEstimateId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RoofEstimate_publicToken_key" ON "RoofEstimate"("publicToken");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoofEstimate_leadId_idx" ON "RoofEstimate"("leadId");

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"UserAccess"'::regclass AND conname = 'UserAccess_employeeId_fkey') THEN
    ALTER TABLE "UserAccess" ADD CONSTRAINT "UserAccess_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"UserAccess"'::regclass AND conname = 'UserAccess_clientId_fkey') THEN
    ALTER TABLE "UserAccess" ADD CONSTRAINT "UserAccess_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"UserAccess"'::regclass AND conname = 'UserAccess_projectId_fkey') THEN
    ALTER TABLE "UserAccess" ADD CONSTRAINT "UserAccess_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"UserAccess"'::regclass AND conname = 'UserAccess_tenantId_fkey') THEN
    ALTER TABLE "UserAccess" ADD CONSTRAINT "UserAccess_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Project"'::regclass AND conname = 'Project_stageId_fkey') THEN
    ALTER TABLE "Project" ADD CONSTRAINT "Project_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Project"'::regclass AND conname = 'Project_quoteId_fkey') THEN
    ALTER TABLE "Project" ADD CONSTRAINT "Project_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectStageHistory"'::regclass AND conname = 'ProjectStageHistory_projectId_fkey') THEN
    ALTER TABLE "ProjectStageHistory" ADD CONSTRAINT "ProjectStageHistory_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectStageHistory"'::regclass AND conname = 'ProjectStageHistory_stageId_fkey') THEN
    ALTER TABLE "ProjectStageHistory" ADD CONSTRAINT "ProjectStageHistory_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectStage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectTask"'::regclass AND conname = 'ProjectTask_projectId_fkey') THEN
    ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectTask"'::regclass AND conname = 'ProjectTask_parentTaskId_fkey') THEN
    ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_parentTaskId_fkey" FOREIGN KEY ("parentTaskId") REFERENCES "ProjectTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectMaterial"'::regclass AND conname = 'ProjectMaterial_projectId_fkey') THEN
    ALTER TABLE "ProjectMaterial" ADD CONSTRAINT "ProjectMaterial_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectMaterial"'::regclass AND conname = 'ProjectMaterial_supplierId_fkey') THEN
    ALTER TABLE "ProjectMaterial" ADD CONSTRAINT "ProjectMaterial_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectMaterial"'::regclass AND conname = 'ProjectMaterial_purchaseOrderId_fkey') THEN
    ALTER TABLE "ProjectMaterial" ADD CONSTRAINT "ProjectMaterial_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectCrewAssignment"'::regclass AND conname = 'ProjectCrewAssignment_projectId_fkey') THEN
    ALTER TABLE "ProjectCrewAssignment" ADD CONSTRAINT "ProjectCrewAssignment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectCrewAssignment"'::regclass AND conname = 'ProjectCrewAssignment_crewId_fkey') THEN
    ALTER TABLE "ProjectCrewAssignment" ADD CONSTRAINT "ProjectCrewAssignment_crewId_fkey" FOREIGN KEY ("crewId") REFERENCES "Crew"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectLabor"'::regclass AND conname = 'ProjectLabor_projectId_fkey') THEN
    ALTER TABLE "ProjectLabor" ADD CONSTRAINT "ProjectLabor_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectLabor"'::regclass AND conname = 'ProjectLabor_crewAssignmentId_fkey') THEN
    ALTER TABLE "ProjectLabor" ADD CONSTRAINT "ProjectLabor_crewAssignmentId_fkey" FOREIGN KEY ("crewAssignmentId") REFERENCES "ProjectCrewAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectLabor"'::regclass AND conname = 'ProjectLabor_taskId_fkey') THEN
    ALTER TABLE "ProjectLabor" ADD CONSTRAINT "ProjectLabor_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ProjectTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectExpense"'::regclass AND conname = 'ProjectExpense_projectId_fkey') THEN
    ALTER TABLE "ProjectExpense" ADD CONSTRAINT "ProjectExpense_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectDocument"'::regclass AND conname = 'ProjectDocument_projectId_fkey') THEN
    ALTER TABLE "ProjectDocument" ADD CONSTRAINT "ProjectDocument_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectPhoto"'::regclass AND conname = 'ProjectPhoto_projectId_fkey') THEN
    ALTER TABLE "ProjectPhoto" ADD CONSTRAINT "ProjectPhoto_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectPhoto"'::regclass AND conname = 'ProjectPhoto_taskId_fkey') THEN
    ALTER TABLE "ProjectPhoto" ADD CONSTRAINT "ProjectPhoto_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ProjectTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectNote"'::regclass AND conname = 'ProjectNote_projectId_fkey') THEN
    ALTER TABLE "ProjectNote" ADD CONSTRAINT "ProjectNote_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectCommunication"'::regclass AND conname = 'ProjectCommunication_projectId_fkey') THEN
    ALTER TABLE "ProjectCommunication" ADD CONSTRAINT "ProjectCommunication_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ProjectInspection"'::regclass AND conname = 'ProjectInspection_projectId_fkey') THEN
    ALTER TABLE "ProjectInspection" ADD CONSTRAINT "ProjectInspection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ChangeOrder"'::regclass AND conname = 'ChangeOrder_projectId_fkey') THEN
    ALTER TABLE "ChangeOrder" ADD CONSTRAINT "ChangeOrder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"WeatherDelay"'::regclass AND conname = 'WeatherDelay_projectId_fkey') THEN
    ALTER TABLE "WeatherDelay" ADD CONSTRAINT "WeatherDelay_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"PurchaseOrder"'::regclass AND conname = 'PurchaseOrder_supplierId_fkey') THEN
    ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"PurchaseOrder"'::regclass AND conname = 'PurchaseOrder_projectId_fkey') THEN
    ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"TimeEntry"'::regclass AND conname = 'TimeEntry_taskId_fkey') THEN
    ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"TimeEntry"'::regclass AND conname = 'TimeEntry_projectId_fkey') THEN
    ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"TimeEntry"'::regclass AND conname = 'TimeEntry_employeeId_fkey') THEN
    ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"TimeEntry"'::regclass AND conname = 'TimeEntry_tenantId_fkey') THEN
    ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobNote"'::regclass AND conname = 'JobNote_projectId_fkey') THEN
    ALTER TABLE "JobNote" ADD CONSTRAINT "JobNote_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobNote"'::regclass AND conname = 'JobNote_employeeId_fkey') THEN
    ALTER TABLE "JobNote" ADD CONSTRAINT "JobNote_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobNote"'::regclass AND conname = 'JobNote_tenantId_fkey') THEN
    ALTER TABLE "JobNote" ADD CONSTRAINT "JobNote_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CrewNotification"'::regclass AND conname = 'CrewNotification_employeeId_fkey') THEN
    ALTER TABLE "CrewNotification" ADD CONSTRAINT "CrewNotification_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CrewNotification"'::regclass AND conname = 'CrewNotification_tenantId_fkey') THEN
    ALTER TABLE "CrewNotification" ADD CONSTRAINT "CrewNotification_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ChecklistTemplate"'::regclass AND conname = 'ChecklistTemplate_tenantId_fkey') THEN
    ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ChecklistItem"'::regclass AND conname = 'ChecklistItem_templateId_fkey') THEN
    ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ChecklistSubmission"'::regclass AND conname = 'ChecklistSubmission_templateId_fkey') THEN
    ALTER TABLE "ChecklistSubmission" ADD CONSTRAINT "ChecklistSubmission_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ChecklistTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ChecklistSubmission"'::regclass AND conname = 'ChecklistSubmission_employeeId_fkey') THEN
    ALTER TABLE "ChecklistSubmission" ADD CONSTRAINT "ChecklistSubmission_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ChecklistSubmission"'::regclass AND conname = 'ChecklistSubmission_projectId_fkey') THEN
    ALTER TABLE "ChecklistSubmission" ADD CONSTRAINT "ChecklistSubmission_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ChecklistSubmission"'::regclass AND conname = 'ChecklistSubmission_tenantId_fkey') THEN
    ALTER TABLE "ChecklistSubmission" ADD CONSTRAINT "ChecklistSubmission_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"LocationPing"'::regclass AND conname = 'LocationPing_timeEntryId_fkey') THEN
    ALTER TABLE "LocationPing" ADD CONSTRAINT "LocationPing_timeEntryId_fkey" FOREIGN KEY ("timeEntryId") REFERENCES "TimeEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"LocationPing"'::regclass AND conname = 'LocationPing_employeeId_fkey') THEN
    ALTER TABLE "LocationPing" ADD CONSTRAINT "LocationPing_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobPhoto"'::regclass AND conname = 'JobPhoto_projectId_fkey') THEN
    ALTER TABLE "JobPhoto" ADD CONSTRAINT "JobPhoto_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobPhoto"'::regclass AND conname = 'JobPhoto_employeeId_fkey') THEN
    ALTER TABLE "JobPhoto" ADD CONSTRAINT "JobPhoto_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobPhoto"'::regclass AND conname = 'JobPhoto_tenantId_fkey') THEN
    ALTER TABLE "JobPhoto" ADD CONSTRAINT "JobPhoto_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobMessage"'::regclass AND conname = 'JobMessage_projectId_fkey') THEN
    ALTER TABLE "JobMessage" ADD CONSTRAINT "JobMessage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobMessage"'::regclass AND conname = 'JobMessage_senderId_fkey') THEN
    ALTER TABLE "JobMessage" ADD CONSTRAINT "JobMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobMessage"'::regclass AND conname = 'JobMessage_tenantId_fkey') THEN
    ALTER TABLE "JobMessage" ADD CONSTRAINT "JobMessage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Equipment"'::regclass AND conname = 'Equipment_assignedToId_fkey') THEN
    ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Equipment"'::regclass AND conname = 'Equipment_tenantId_fkey') THEN
    ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"MaterialRequest"'::regclass AND conname = 'MaterialRequest_projectId_fkey') THEN
    ALTER TABLE "MaterialRequest" ADD CONSTRAINT "MaterialRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"MaterialRequest"'::regclass AND conname = 'MaterialRequest_requestedById_fkey') THEN
    ALTER TABLE "MaterialRequest" ADD CONSTRAINT "MaterialRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"MaterialRequest"'::regclass AND conname = 'MaterialRequest_tenantId_fkey') THEN
    ALTER TABLE "MaterialRequest" ADD CONSTRAINT "MaterialRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"IncidentReport"'::regclass AND conname = 'IncidentReport_projectId_fkey') THEN
    ALTER TABLE "IncidentReport" ADD CONSTRAINT "IncidentReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"IncidentReport"'::regclass AND conname = 'IncidentReport_reportedById_fkey') THEN
    ALTER TABLE "IncidentReport" ADD CONSTRAINT "IncidentReport_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"IncidentReport"'::regclass AND conname = 'IncidentReport_tenantId_fkey') THEN
    ALTER TABLE "IncidentReport" ADD CONSTRAINT "IncidentReport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"LeaveRequest"'::regclass AND conname = 'LeaveRequest_reviewedById_fkey') THEN
    ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"LeaveRequest"'::regclass AND conname = 'LeaveRequest_employeeId_fkey') THEN
    ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"LeaveRequest"'::regclass AND conname = 'LeaveRequest_tenantId_fkey') THEN
    ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Availability"'::regclass AND conname = 'Availability_employeeId_fkey') THEN
    ALTER TABLE "Availability" ADD CONSTRAINT "Availability_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"EmployeeDocument"'::regclass AND conname = 'EmployeeDocument_employeeId_fkey') THEN
    ALTER TABLE "EmployeeDocument" ADD CONSTRAINT "EmployeeDocument_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"EmployeeDocument"'::regclass AND conname = 'EmployeeDocument_tenantId_fkey') THEN
    ALTER TABLE "EmployeeDocument" ADD CONSTRAINT "EmployeeDocument_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobCompletion"'::regclass AND conname = 'JobCompletion_projectId_fkey') THEN
    ALTER TABLE "JobCompletion" ADD CONSTRAINT "JobCompletion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobCompletion"'::regclass AND conname = 'JobCompletion_completedById_fkey') THEN
    ALTER TABLE "JobCompletion" ADD CONSTRAINT "JobCompletion_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"JobCompletion"'::regclass AND conname = 'JobCompletion_tenantId_fkey') THEN
    ALTER TABLE "JobCompletion" ADD CONSTRAINT "JobCompletion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"File"'::regclass AND conname = 'File_leadId_fkey') THEN
    ALTER TABLE "File" ADD CONSTRAINT "File_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"File"'::regclass AND conname = 'File_quoteId_fkey') THEN
    ALTER TABLE "File" ADD CONSTRAINT "File_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Invoice"'::regclass AND conname = 'Invoice_quoteId_fkey') THEN
    ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Invoice"'::regclass AND conname = 'Invoice_projectId_fkey') THEN
    ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"InvoicePayment"'::regclass AND conname = 'InvoicePayment_projectId_fkey') THEN
    ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CommunicationLog"'::regclass AND conname = 'CommunicationLog_tenantId_fkey') THEN
    ALTER TABLE "CommunicationLog" ADD CONSTRAINT "CommunicationLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"CommunicationLog"'::regclass AND conname = 'CommunicationLog_leadId_fkey') THEN
    ALTER TABLE "CommunicationLog" ADD CONSTRAINT "CommunicationLog_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Email"'::regclass AND conname = 'Email_leadId_fkey') THEN
    ALTER TABLE "Email" ADD CONSTRAINT "Email_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Email"'::regclass AND conname = 'Email_quoteId_fkey') THEN
    ALTER TABLE "Email" ADD CONSTRAINT "Email_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Email"'::regclass AND conname = 'Email_projectId_fkey') THEN
    ALTER TABLE "Email" ADD CONSTRAINT "Email_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofEstimate"'::regclass AND conname = 'RoofEstimate_leadId_fkey') THEN
    ALTER TABLE "RoofEstimate" ADD CONSTRAINT "RoofEstimate_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofMaterial"'::regclass AND conname = 'RoofMaterial_tenantId_fkey') THEN
    ALTER TABLE "RoofMaterial" ADD CONSTRAINT "RoofMaterial_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofTakeoff"'::regclass AND conname = 'RoofTakeoff_estimateId_fkey') THEN
    ALTER TABLE "RoofTakeoff" ADD CONSTRAINT "RoofTakeoff_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "RoofEstimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofTakeoff"'::regclass AND conname = 'RoofTakeoff_tenantId_fkey') THEN
    ALTER TABLE "RoofTakeoff" ADD CONSTRAINT "RoofTakeoff_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofTakeoffItem"'::regclass AND conname = 'RoofTakeoffItem_takeoffId_fkey') THEN
    ALTER TABLE "RoofTakeoffItem" ADD CONSTRAINT "RoofTakeoffItem_takeoffId_fkey" FOREIGN KEY ("takeoffId") REFERENCES "RoofTakeoff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofTakeoffItem"'::regclass AND conname = 'RoofTakeoffItem_materialId_fkey') THEN
    ALTER TABLE "RoofTakeoffItem" ADD CONSTRAINT "RoofTakeoffItem_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "RoofMaterial"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofLaborRate"'::regclass AND conname = 'RoofLaborRate_tenantId_fkey') THEN
    ALTER TABLE "RoofLaborRate" ADD CONSTRAINT "RoofLaborRate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Wallet"'::regclass AND conname = 'Wallet_tenantId_fkey') THEN
    ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"WalletTransaction"'::regclass AND conname = 'WalletTransaction_walletId_fkey') THEN
    ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Quote"'::regclass AND conname = 'Quote_leadId_fkey') THEN
    ALTER TABLE "Quote" ADD CONSTRAINT "Quote_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Quote"'::regclass AND conname = 'Quote_roofEstimateId_fkey') THEN
    ALTER TABLE "Quote" ADD CONSTRAINT "Quote_roofEstimateId_fkey" FOREIGN KEY ("roofEstimateId") REFERENCES "RoofEstimate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofData"'::regclass AND conname = 'RoofData_clientId_fkey') THEN
    ALTER TABLE "RoofData" ADD CONSTRAINT "RoofData_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"RoofData"'::regclass AND conname = 'RoofData_tenantId_fkey') THEN
    ALTER TABLE "RoofData" ADD CONSTRAINT "RoofData_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"SolarRoofData"'::regclass AND conname = 'SolarRoofData_estimateId_fkey') THEN
    ALTER TABLE "SolarRoofData" ADD CONSTRAINT "SolarRoofData_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "RoofEstimate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"SolarRoofData"'::regclass AND conname = 'SolarRoofData_tenantId_fkey') THEN
    ALTER TABLE "SolarRoofData" ADD CONSTRAINT "SolarRoofData_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"Subscription"'::regclass AND conname = 'Subscription_tenantId_fkey') THEN
    ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"ConstructionEstimate"'::regclass AND conname = 'ConstructionEstimate_tenantId_fkey') THEN
    ALTER TABLE "ConstructionEstimate" ADD CONSTRAINT "ConstructionEstimate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"EstimateMeasurement"'::regclass AND conname = 'EstimateMeasurement_estimateId_fkey') THEN
    ALTER TABLE "EstimateMeasurement" ADD CONSTRAINT "EstimateMeasurement_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "ConstructionEstimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"EstimateMaterial"'::regclass AND conname = 'EstimateMaterial_estimateId_fkey') THEN
    ALTER TABLE "EstimateMaterial" ADD CONSTRAINT "EstimateMaterial_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "ConstructionEstimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"EstimateLabour"'::regclass AND conname = 'EstimateLabour_estimateId_fkey') THEN
    ALTER TABLE "EstimateLabour" ADD CONSTRAINT "EstimateLabour_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "ConstructionEstimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"EstimateEquipment"'::regclass AND conname = 'EstimateEquipment_estimateId_fkey') THEN
    ALTER TABLE "EstimateEquipment" ADD CONSTRAINT "EstimateEquipment_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "ConstructionEstimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- AddForeignKey
DO $reconcile$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = '"EstimateTransport"'::regclass AND conname = 'EstimateTransport_estimateId_fkey') THEN
    ALTER TABLE "EstimateTransport" ADD CONSTRAINT "EstimateTransport_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "ConstructionEstimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $reconcile$;

-- RenameIndex
DO $reconcile$ BEGIN
  IF to_regclass('"SalesReminderSchedule_tenantId_entityType_entityId_reminderType"') IS NOT NULL
     AND to_regclass('"SalesReminderSchedule_tenantId_entityType_entityId_reminder_key"') IS NULL THEN
    ALTER INDEX "SalesReminderSchedule_tenantId_entityType_entityId_reminderType" RENAME TO "SalesReminderSchedule_tenantId_entityType_entityId_reminder_key";
  END IF;
END $reconcile$;

-- RenameIndex
DO $reconcile$ BEGIN
  IF to_regclass('"SalesSequenceEnrollment_tenantId_sequenceId_targetType_targetId"') IS NOT NULL
     AND to_regclass('"SalesSequenceEnrollment_tenantId_sequenceId_targetType_targ_key"') IS NULL THEN
    ALTER INDEX "SalesSequenceEnrollment_tenantId_sequenceId_targetType_targetId" RENAME TO "SalesSequenceEnrollment_tenantId_sequenceId_targetType_targ_key";
  END IF;
END $reconcile$;
