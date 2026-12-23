-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "vehicleInfo" TEXT,
    "platformRole" TEXT NOT NULL DEFAULT 'USER',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "inviteCode" TEXT NOT NULL,
    "taxIdLast4" TEXT,
    "defaultCurrency" TEXT NOT NULL DEFAULT 'USD',
    "defaultPlatformFeeBps" INTEGER NOT NULL DEFAULT 0,
    "externalCustomerRef" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "OrganizationMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'ADMIN',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrganizationMember_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OrganizationMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VendorContractorConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "vendorOrgId" TEXT NOT NULL,
    "contractorUserId" TEXT,
    "invitedByUserId" TEXT NOT NULL,
    "inviteEmail" TEXT NOT NULL,
    "inviteTokenHash" TEXT NOT NULL,
    "inviteExpiresAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "payoutOnboardingStatus" TEXT NOT NULL DEFAULT 'VERIFIED',
    "externalPayoutAccountRef" TEXT,
    "acceptedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VendorContractorConnection_vendorOrgId_fkey" FOREIGN KEY ("vendorOrgId") REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VendorContractorConnection_contractorUserId_fkey" FOREIGN KEY ("contractorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "VendorContractorConnection_invitedByUserId_fkey" FOREIGN KEY ("invitedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContractTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'DRIVER_TRAVEL',
    "description" TEXT,
    "activeVersionId" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContractTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ContractTemplate_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ContractTemplate_activeVersionId_fkey" FOREIGN KEY ("activeVersionId") REFERENCES "ContractTemplateVersion" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContractTemplateVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "templateId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "bodyMarkdown" TEXT NOT NULL,
    "placeholderSchemaJson" TEXT NOT NULL DEFAULT '[]',
    "defaultReviewWindowHours" INTEGER NOT NULL DEFAULT 48,
    "defaultMaxRevisions" INTEGER NOT NULL DEFAULT 2,
    "defaultAutoRelease" BOOLEAN NOT NULL DEFAULT true,
    "contentHash" TEXT NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContractTemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ContractTemplate" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ContractTemplateVersion_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EvidentiaryRequirementDef" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL,
    "templateVersionId" TEXT,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'DROPOFF',
    "requirementType" TEXT NOT NULL,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "configJson" TEXT NOT NULL DEFAULT '{}',
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EvidentiaryRequirementDef_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EvidentiaryRequirementDef_templateVersionId_fkey" FOREIGN KEY ("templateVersionId") REFERENCES "ContractTemplateVersion" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Contract" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractNumber" TEXT NOT NULL,
    "vendorOrgId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "contractorUserId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "templateVersionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "escrowStatus" TEXT NOT NULL DEFAULT 'UNFUNDED',
    "releaseReason" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "amountCents" INTEGER NOT NULL,
    "platformFeeBps" INTEGER NOT NULL DEFAULT 0,
    "placeholderValuesJson" TEXT NOT NULL DEFAULT '{}',
    "jobMetadataJson" TEXT NOT NULL DEFAULT '{}',
    "boardingPinHash" TEXT,
    "boardingPinSalt" TEXT,
    "boardingPinAttempts" INTEGER NOT NULL DEFAULT 0,
    "workDueAt" DATETIME,
    "reviewWindowHours" INTEGER NOT NULL DEFAULT 48,
    "reviewDeadlineAt" DATETIME,
    "autoReleaseEnabled" BOOLEAN NOT NULL DEFAULT true,
    "currentSubmissionRound" INTEGER NOT NULL DEFAULT 1,
    "maxRevisionRounds" INTEGER NOT NULL DEFAULT 2,
    "sentForSignatureAt" DATETIME,
    "contractorSignedAt" DATETIME,
    "contractorSignatureHash" TEXT,
    "fundedAt" DATETIME,
    "completedAt" DATETIME,
    "cancelledAt" DATETIME,
    "cancellationReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Contract_vendorOrgId_fkey" FOREIGN KEY ("vendorOrgId") REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Contract_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "VendorContractorConnection" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Contract_contractorUserId_fkey" FOREIGN KEY ("contractorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Contract_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Contract_templateVersionId_fkey" FOREIGN KEY ("templateVersionId") REFERENCES "ContractTemplateVersion" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContractSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "templateVersionId" TEXT NOT NULL,
    "templateVersionNumber" INTEGER NOT NULL,
    "renderedBodyMarkdown" TEXT NOT NULL,
    "placeholderValuesJson" TEXT NOT NULL,
    "evidentiaryChecklistJson" TEXT NOT NULL,
    "financialTermsJson" TEXT NOT NULL,
    "sha256Hash" TEXT NOT NULL,
    "frozenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContractSnapshot_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContractEvidentiaryItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "sourceRequirementDefId" TEXT,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'DROPOFF',
    "requirementType" TEXT NOT NULL,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "configJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContractEvidentiaryItem_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ContractEvidentiaryItem_sourceRequirementDefId_fkey" FOREIGN KEY ("sourceRequirementDefId") REFERENCES "EvidentiaryRequirementDef" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EvidenceSubmission" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "evidentiaryItemId" TEXT NOT NULL,
    "submittedByUserId" TEXT NOT NULL,
    "submissionRound" INTEGER NOT NULL DEFAULT 1,
    "fileStorageKey" TEXT,
    "fileOriginalName" TEXT,
    "fileMimeType" TEXT,
    "fileSizeBytes" INTEGER,
    "fileSha256" TEXT,
    "capturedAt" DATETIME,
    "latitude" REAL,
    "longitude" REAL,
    "gpsAccuracyMeters" REAL,
    "pinVerified" BOOLEAN,
    "signatureDataHash" TEXT,
    "attestationText" TEXT,
    "attestationAccepted" BOOLEAN,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "integrityFlagsJson" TEXT NOT NULL DEFAULT '[]',
    "reviewStatus" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "reviewedByUserId" TEXT,
    "reviewedAt" DATETIME,
    "reviewReasonCode" TEXT,
    "reviewNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EvidenceSubmission_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EvidenceSubmission_evidentiaryItemId_fkey" FOREIGN KEY ("evidentiaryItemId") REFERENCES "ContractEvidentiaryItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EvidenceSubmission_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "EvidenceSubmission_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RevisionRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "submissionRound" INTEGER NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "reasonSummary" TEXT NOT NULL,
    "rejectedItemIdsJson" TEXT NOT NULL,
    "resubmitDueAt" DATETIME,
    "resolvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RevisionRequest_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RevisionRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DualPartyAcceptance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "submissionRound" INTEGER NOT NULL,
    "partyRole" TEXT NOT NULL,
    "acceptedByUserId" TEXT,
    "isAutoRelease" BOOLEAN NOT NULL DEFAULT false,
    "snapshotHash" TEXT NOT NULL,
    "evidenceBundleHash" TEXT NOT NULL,
    "attestationStatement" TEXT NOT NULL,
    "ipAddressHash" TEXT,
    "userAgent" TEXT,
    "acceptedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DualPartyAcceptance_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DualPartyAcceptance_acceptedByUserId_fkey" FOREIGN KEY ("acceptedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Dispute" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "openedByUserId" TEXT NOT NULL,
    "openedByRole" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "vendorStatement" TEXT,
    "contractorStatement" TEXT,
    "attachmentsJson" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedArbiterId" TEXT,
    "resolutionType" TEXT,
    "contractorAwardGrossCents" INTEGER,
    "vendorRefundCents" INTEGER,
    "platformFeeCents" INTEGER,
    "resolutionSummary" TEXT,
    "resolvedAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Dispute_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Dispute_openedByUserId_fkey" FOREIGN KEY ("openedByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Dispute_assignedArbiterId_fkey" FOREIGN KEY ("assignedArbiterId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "accountType" TEXT NOT NULL,
    "normalBalance" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "organizationId" TEXT,
    "ownerUserId" TEXT,
    "contractId" TEXT,
    "balanceCents" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LedgerAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LedgerAccount_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LedgerAccount_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LedgerTransaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "idempotencyKey" TEXT NOT NULL,
    "transactionType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "contractId" TEXT,
    "description" TEXT NOT NULL,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "reversesTransactionId" TEXT,
    "postedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LedgerTransaction_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LedgerTransaction_reversesTransactionId_fkey" FOREIGN KEY ("reversesTransactionId") REFERENCES "LedgerTransaction" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "transactionId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LedgerEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "LedgerTransaction" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LedgerEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PaymentIntentRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "contractId" TEXT NOT NULL,
    "ledgerTransactionId" TEXT,
    "provider" TEXT NOT NULL,
    "operationType" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "externalRefId" TEXT,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "status" TEXT NOT NULL DEFAULT 'INITIATED',
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "settledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PaymentIntentRecord_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PaymentIntentRecord_ledgerTransactionId_fkey" FOREIGN KEY ("ledgerTransactionId") REFERENCES "LedgerTransaction" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PaymentWebhookEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "providerEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "paymentIntentRecordId" TEXT,
    "payloadJson" TEXT NOT NULL,
    "processingStatus" TEXT NOT NULL DEFAULT 'RECEIVED',
    "errorMessage" TEXT,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" DATETIME,
    CONSTRAINT "PaymentWebhookEvent_paymentIntentRecordId_fkey" FOREIGN KEY ("paymentIntentRecordId") REFERENCES "PaymentIntentRecord" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scopeKey" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestPayloadHash" TEXT NOT NULL,
    "responseStatus" INTEGER NOT NULL,
    "responseBodyJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT,
    "contractId" TEXT,
    "seq" INTEGER,
    "actorUserId" TEXT,
    "actorType" TEXT NOT NULL DEFAULT 'USER',
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "fromState" TEXT,
    "toState" TEXT,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "payloadHash" TEXT NOT NULL,
    "prevHash" TEXT NOT NULL,
    "eventHash" TEXT NOT NULL,
    "ipAddressHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AuditEvent_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AuditEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_platformRole_idx" ON "User"("platformRole");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_inviteCode_key" ON "Organization"("inviteCode");

-- CreateIndex
CREATE INDEX "OrganizationMember_userId_idx" ON "OrganizationMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationMember_organizationId_userId_key" ON "OrganizationMember"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorContractorConnection_inviteTokenHash_key" ON "VendorContractorConnection"("inviteTokenHash");

-- CreateIndex
CREATE INDEX "VendorContractorConnection_vendorOrgId_status_idx" ON "VendorContractorConnection"("vendorOrgId", "status");

-- CreateIndex
CREATE INDEX "VendorContractorConnection_contractorUserId_status_idx" ON "VendorContractorConnection"("contractorUserId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "VendorContractorConnection_vendorOrgId_inviteEmail_key" ON "VendorContractorConnection"("vendorOrgId", "inviteEmail");

-- CreateIndex
CREATE UNIQUE INDEX "ContractTemplate_activeVersionId_key" ON "ContractTemplate"("activeVersionId");

-- CreateIndex
CREATE INDEX "ContractTemplate_organizationId_isArchived_idx" ON "ContractTemplate"("organizationId", "isArchived");

-- CreateIndex
CREATE UNIQUE INDEX "ContractTemplate_organizationId_slug_key" ON "ContractTemplate"("organizationId", "slug");

-- CreateIndex
CREATE INDEX "ContractTemplateVersion_templateId_isPublished_idx" ON "ContractTemplateVersion"("templateId", "isPublished");

-- CreateIndex
CREATE UNIQUE INDEX "ContractTemplateVersion_templateId_versionNumber_key" ON "ContractTemplateVersion"("templateId", "versionNumber");

-- CreateIndex
CREATE INDEX "EvidentiaryRequirementDef_organizationId_templateVersionId_idx" ON "EvidentiaryRequirementDef"("organizationId", "templateVersionId");

-- CreateIndex
CREATE INDEX "EvidentiaryRequirementDef_templateVersionId_sortOrder_idx" ON "EvidentiaryRequirementDef"("templateVersionId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_contractNumber_key" ON "Contract"("contractNumber");

-- CreateIndex
CREATE INDEX "Contract_vendorOrgId_status_idx" ON "Contract"("vendorOrgId", "status");

-- CreateIndex
CREATE INDEX "Contract_contractorUserId_status_idx" ON "Contract"("contractorUserId", "status");

-- CreateIndex
CREATE INDEX "Contract_status_reviewDeadlineAt_idx" ON "Contract"("status", "reviewDeadlineAt");

-- CreateIndex
CREATE INDEX "Contract_escrowStatus_idx" ON "Contract"("escrowStatus");

-- CreateIndex
CREATE UNIQUE INDEX "ContractSnapshot_contractId_key" ON "ContractSnapshot"("contractId");

-- CreateIndex
CREATE INDEX "ContractSnapshot_sha256Hash_idx" ON "ContractSnapshot"("sha256Hash");

-- CreateIndex
CREATE INDEX "ContractEvidentiaryItem_contractId_sortOrder_idx" ON "ContractEvidentiaryItem"("contractId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ContractEvidentiaryItem_contractId_code_key" ON "ContractEvidentiaryItem"("contractId", "code");

-- CreateIndex
CREATE INDEX "EvidenceSubmission_contractId_submissionRound_idx" ON "EvidenceSubmission"("contractId", "submissionRound");

-- CreateIndex
CREATE INDEX "EvidenceSubmission_contractId_reviewStatus_idx" ON "EvidenceSubmission"("contractId", "reviewStatus");

-- CreateIndex
CREATE INDEX "EvidenceSubmission_fileSha256_idx" ON "EvidenceSubmission"("fileSha256");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceSubmission_evidentiaryItemId_submissionRound_key" ON "EvidenceSubmission"("evidentiaryItemId", "submissionRound");

-- CreateIndex
CREATE INDEX "RevisionRequest_contractId_idx" ON "RevisionRequest"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "RevisionRequest_contractId_submissionRound_key" ON "RevisionRequest"("contractId", "submissionRound");

-- CreateIndex
CREATE INDEX "DualPartyAcceptance_contractId_partyRole_idx" ON "DualPartyAcceptance"("contractId", "partyRole");

-- CreateIndex
CREATE UNIQUE INDEX "DualPartyAcceptance_contractId_submissionRound_partyRole_key" ON "DualPartyAcceptance"("contractId", "submissionRound", "partyRole");

-- CreateIndex
CREATE INDEX "Dispute_contractId_status_idx" ON "Dispute"("contractId", "status");

-- CreateIndex
CREATE INDEX "Dispute_status_assignedArbiterId_idx" ON "Dispute"("status", "assignedArbiterId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_code_key" ON "LedgerAccount"("code");

-- CreateIndex
CREATE INDEX "LedgerAccount_accountType_contractId_idx" ON "LedgerAccount"("accountType", "contractId");

-- CreateIndex
CREATE INDEX "LedgerAccount_accountType_ownerUserId_idx" ON "LedgerAccount"("accountType", "ownerUserId");

-- CreateIndex
CREATE INDEX "LedgerAccount_accountType_organizationId_idx" ON "LedgerAccount"("accountType", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTransaction_idempotencyKey_key" ON "LedgerTransaction"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTransaction_reversesTransactionId_key" ON "LedgerTransaction"("reversesTransactionId");

-- CreateIndex
CREATE INDEX "LedgerTransaction_contractId_transactionType_idx" ON "LedgerTransaction"("contractId", "transactionType");

-- CreateIndex
CREATE INDEX "LedgerTransaction_postedAt_idx" ON "LedgerTransaction"("postedAt");

-- CreateIndex
CREATE INDEX "LedgerEntry_transactionId_idx" ON "LedgerEntry"("transactionId");

-- CreateIndex
CREATE INDEX "LedgerEntry_accountId_createdAt_idx" ON "LedgerEntry"("accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntentRecord_ledgerTransactionId_key" ON "PaymentIntentRecord"("ledgerTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntentRecord_idempotencyKey_key" ON "PaymentIntentRecord"("idempotencyKey");

-- CreateIndex
CREATE INDEX "PaymentIntentRecord_contractId_operationType_idx" ON "PaymentIntentRecord"("contractId", "operationType");

-- CreateIndex
CREATE INDEX "PaymentIntentRecord_status_idx" ON "PaymentIntentRecord"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntentRecord_provider_externalRefId_key" ON "PaymentIntentRecord"("provider", "externalRefId");

-- CreateIndex
CREATE INDEX "PaymentWebhookEvent_processingStatus_receivedAt_idx" ON "PaymentWebhookEvent"("processingStatus", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentWebhookEvent_provider_providerEventId_key" ON "PaymentWebhookEvent"("provider", "providerEventId");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_scopeKey_idempotencyKey_key" ON "IdempotencyRecord"("scopeKey", "idempotencyKey");

-- CreateIndex
CREATE INDEX "AuditEvent_contractId_createdAt_idx" ON "AuditEvent"("contractId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_entityType_entityId_idx" ON "AuditEvent"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_createdAt_idx" ON "AuditEvent"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_contractId_seq_key" ON "AuditEvent"("contractId", "seq");
