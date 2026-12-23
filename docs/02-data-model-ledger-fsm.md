# TrustEscrow — Data Model, Double-Entry Escrow Ledger & FSM Specification

> **Stack:** Next.js (TypeScript) · Tailwind CSS · Prisma ORM · SQLite (MVP) → PostgreSQL (Production)  
> **Architecture Principles:** Immutable contract snapshots · Append-only GAAP double-entry ledger · Integer minor-unit currency (`amountCents`) · Deterministic idempotency · Optimistic concurrency control · Hash-chained audit log · Pluggable payment rail

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    USER ||--o{ ORGANIZATION_MEMBER : "belongs to"
    ORGANIZATION ||--o{ ORGANIZATION_MEMBER : "has members"
    ORGANIZATION ||--o{ VENDOR_CONTRACTOR_CONNECTION : "invites"
    USER ||--o{ VENDOR_CONTRACTOR_CONNECTION : "connects as contractor"

    ORGANIZATION ||--o{ CONTRACT_TEMPLATE : "owns"
    CONTRACT_TEMPLATE ||--o{ CONTRACT_TEMPLATE_VERSION : "versions"
    ORGANIZATION ||--o{ EVIDENTIARY_REQUIREMENT_DEF : "defines reusable library"
    CONTRACT_TEMPLATE_VERSION ||--o{ EVIDENTIARY_REQUIREMENT_DEF : "attaches defaults"

    ORGANIZATION ||--o{ CONTRACT : "sponsors as vendor"
    VENDOR_CONTRACTOR_CONNECTION ||--o{ CONTRACT : "governs relationship"
    CONTRACT_TEMPLATE_VERSION ||--o{ CONTRACT : "instantiates"
    USER ||--o{ CONTRACT : "executes as contractor"

    CONTRACT ||--|| CONTRACT_SNAPSHOT : "freezes immutable terms"
    CONTRACT ||--o{ CONTRACT_EVIDENTIARY_ITEM : "requires checklist"
    EVIDENTIARY_REQUIREMENT_DEF ||--o{ CONTRACT_EVIDENTIARY_ITEM : "cloned into"

    CONTRACT_EVIDENTIARY_ITEM ||--o{ EVIDENCE_SUBMISSION : "fulfilled 1:1 per round"
    CONTRACT ||--o{ EVIDENCE_SUBMISSION : "collects"
    CONTRACT ||--o{ REVISION_REQUEST : "tracks revision cycles"
    CONTRACT ||--o{ DUAL_PARTY_ACCEPTANCE : "records release sign-offs"
    CONTRACT ||--o{ DISPUTE : "escalates"

    CONTRACT ||--o{ LEDGER_ACCOUNT : "scopes escrow account"
    ORGANIZATION ||--o{ LEDGER_ACCOUNT : "owns vendor rail account"
    USER ||--o{ LEDGER_ACCOUNT : "owns contractor accounts"
    CONTRACT ||--o{ LEDGER_TRANSACTION : "posts financial events"
    LEDGER_TRANSACTION ||--o{ LEDGER_ENTRY : "balances debits & credits"
    LEDGER_ACCOUNT ||--o{ LEDGER_ENTRY : "records movements"

    CONTRACT ||--o{ PAYMENT_INTENT_RECORD : "tracks rail operations"
    LEDGER_TRANSACTION ||--o| PAYMENT_INTENT_RECORD : "links rail settlement"
    PAYMENT_WEBHOOK_EVENT ||--o| PAYMENT_INTENT_RECORD : "reconciles async state"

    CONTRACT ||--o{ AUDIT_EVENT : "logs hash-chained trail"
    USER ||--o{ AUDIT_EVENT : "acts in"
```

### Entity Descriptions

| Domain | Entity | Purpose & Key Invariants |
| :--- | :--- | :--- |
| **Identity & Access** | `User`, `Organization`, `OrganizationMember` | Authenticated actors (Vendor operators, Contractors/Drivers, Platform Arbiters) and tenant organization memberships. |
| | `VendorContractorConnection` | Invite/onboarding link between Vendor `Organization` and Contractor `User` (stores SHA-256 hashed invite token/code, `INVITED`/`ACTIVE`/`SUSPENDED`/`REVOKED`, and rail payout readiness). |
| **Templates & Checklist** | `ContractTemplate`, `ContractTemplateVersion` | Immutable versioned boilerplate Markdown with `{{placeholder}}` schema and `contentHash`. Edits always create `versionNumber + 1`. |
| | `EvidentiaryRequirementDef` | Typed checklist requirement (`PHOTO`, `GPS_TIMESTAMP`, `SIGNATURE_PIN`, `RECEIPT_DOCUMENT`, `ATTESTATION`) in org library or attached to a template version. |
| **Contracts & Snapshots** | `Contract` | Concrete job & escrow agreement holding canonical FSM `status`, `escrowStatus`, `releaseReason`, integer `amountCents`, `platformFeeBps`, SLA deadlines, `boardingPinHash`/`boardingPinSalt`, and optimistic lock `version`. |
| | `ContractSnapshot` | 1:1 frozen record created on `SEND_FOR_SIGNATURE` storing exact rendered Markdown, resolved variables, evidentiary checklist JSON, financial terms, and `sha256Hash` bound to all signatures. |
| | `ContractEvidentiaryItem` | Concrete checklist items cloned onto a `Contract` (frozen when leaving `DRAFT`). |
| **Execution & Governance** | `EvidenceSubmission` | Contractor proof mapped **1:1** to a `ContractEvidentiaryItem` per `submissionRound`. Holds file storage key, `fileSha256`, GPS telemetry, PIN/signature verification, `integrityFlagsJson` (e.g., cross-contract reuse), and Vendor item-level review state. |
| | `RevisionRequest` | Structured Vendor feedback referencing rejected item IDs per round. |
| | `DualPartyAcceptance` | Explicit cryptographic sign-offs (`CONTRACTOR` completion attestation and `VENDOR` acceptance or `isAutoRelease: true` timeout) bound to `snapshotHash` + `evidenceBundleHash`. |
| | `Dispute` | Formal escalation freezing `reviewDeadlineAt` and escrow funds until an Arbiter issues `FULL_RELEASE`, `FULL_REFUND`, or `SPLIT`. |
| **Double-Entry Ledger** | `LedgerAccount`, `LedgerTransaction`, `LedgerEntry` | Append-only double-entry ledger with deterministic account codes, mandatory `idempotencyKey`, positive integer `amountCents`, GAAP `normalBalance`, and strict `SUM(DEBIT) === SUM(CREDIT)` invariant. |
| **Rails, Idempotency & Audit** | `PaymentIntentRecord`, `PaymentWebhookEvent` | External rail tracking and exactly-once webhook deduplication inbox. |
| | `IdempotencyRecord` | HTTP API `Idempotency-Key` request/response replay store (`@@unique([scopeKey, idempotencyKey])`). |
| | `AuditEvent` | Per-contract append-only SHA-256 hash-chained forensic trail (`seq`, `payloadHash`, `prevHash`, `eventHash`). |

---

## 2. Complete Prisma Schema (SQLite-Valid, PostgreSQL-Ready)

> **SQLite Compatibility Notes:**
> - SQLite lacks native Prisma `enum`, `Json`, scalar array, and `@db.*` types. Enum columns use `String` (enforced by Zod/TypeScript `as const` unions), JSON columns use `String` (`*Json`), and Postgres upgrade targets are annotated with `// PG_MIGRATION: ...`.
> - All monetary amounts use integer minor units (`Int` = cents).
> - Financial & audit relations use `onDelete: Restrict` so accounting and forensic history cannot be cascade-deleted.

```prisma
// prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "sqlite" // PG_MIGRATION: "postgresql"
  url      = env("DATABASE_URL")
}

// ============================================================================
// 1. IDENTITY, ORGANIZATIONS & VENDOR-CONTRACTOR CONNECTIONS
// ============================================================================

model User {
  id           String   @id @default(cuid())
  email        String   @unique
  passwordHash String?
  fullName     String
  phone        String?
  vehicleInfo  String?  // Optional contractor profile metadata (e.g., "2025 Mercedes-Benz S580")
  // Allowed: "USER" | "ARBITER" | "PLATFORM_ADMIN"
  // PG_MIGRATION: enum PlatformRole
  platformRole String   @default("USER")
  status       String   @default("ACTIVE") // "ACTIVE" | "SUSPENDED"
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  memberships             OrganizationMember[]
  contractorConnections   VendorContractorConnection[] @relation("ContractorUserConnections")
  invitedConnections      VendorContractorConnection[] @relation("InvitedByUserConnections")
  createdTemplates        ContractTemplate[]           @relation("TemplateCreatedBy")
  createdTemplateVersions ContractTemplateVersion[]    @relation("TemplateVersionCreatedBy")
  createdContracts        Contract[]                   @relation("ContractCreatedBy")
  contractorContracts     Contract[]                   @relation("ContractContractor")
  submittedEvidence       EvidenceSubmission[]         @relation("EvidenceSubmittedBy")
  reviewedEvidence        EvidenceSubmission[]         @relation("EvidenceReviewedBy")
  revisionRequests        RevisionRequest[]            @relation("RevisionRequestedBy")
  acceptances             DualPartyAcceptance[]        @relation("AcceptanceUser")
  disputesOpened          Dispute[]                    @relation("DisputeOpenedBy")
  disputesArbitrated      Dispute[]                    @relation("DisputeArbiter")
  ledgerAccounts          LedgerAccount[]              @relation("LedgerAccountOwnerUser")
  auditEvents             AuditEvent[]                 @relation("AuditActor")

  @@index([platformRole])
}

model Organization {
  id                    String   @id @default(cuid())
  name                  String
  slug                  String   @unique
  inviteCode            String   @unique // Shareable vendor roster code e.g. "METRO-VIP-2026"
  taxIdLast4            String?
  defaultCurrency       String   @default("USD")
  defaultPlatformFeeBps Int      @default(0) // Configurable bps (e.g., 0 or 500 = 5.00%)
  externalCustomerRef   String?  // e.g., Stripe Customer ID "cus_..."
  status                String   @default("ACTIVE") // "ACTIVE" | "SUSPENDED"
  createdAt             DateTime @default(now())
  updatedAt             DateTime @updatedAt

  members                    OrganizationMember[]
  connections                VendorContractorConnection[]
  contractTemplates          ContractTemplate[]
  evidentiaryRequirementDefs EvidentiaryRequirementDef[]
  contracts                  Contract[]
  ledgerAccounts             LedgerAccount[]
  auditEvents                AuditEvent[]
}

model OrganizationMember {
  id             String   @id @default(cuid())
  organizationId String
  userId         String
  // Allowed: "OWNER" | "ADMIN" | "REVIEWER" | "FINANCE"
  // PG_MIGRATION: enum OrgMemberRole
  role           String   @default("ADMIN")
  createdAt      DateTime @default(now())

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  user         User         @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([organizationId, userId])
  @@index([userId])
}

model VendorContractorConnection {
  id                       String    @id @default(cuid())
  vendorOrgId              String
  contractorUserId         String?
  invitedByUserId          String
  inviteEmail              String
  // SHA-256 hash of single-use cryptographic invite token
  inviteTokenHash          String    @unique
  inviteExpiresAt          DateTime?
  // Allowed: "INVITED" | "ACTIVE" | "SUSPENDED" | "REVOKED"
  // PG_MIGRATION: enum ConnectionStatus
  status                   String    @default("INVITED")
  // Allowed: "NOT_STARTED" | "PENDING_KYC" | "VERIFIED" | "RESTRICTED"
  payoutOnboardingStatus   String    @default("VERIFIED")
  externalPayoutAccountRef String?   // e.g., Stripe Connect Account ID "acct_..."
  acceptedAt               DateTime?
  createdAt                DateTime  @default(now())
  updatedAt                DateTime  @updatedAt

  vendorOrg      Organization @relation(fields: [vendorOrgId], references: [id], onDelete: Restrict)
  contractorUser User?        @relation("ContractorUserConnections", fields: [contractorUserId], references: [id], onDelete: Restrict)
  invitedByUser  User         @relation("InvitedByUserConnections", fields: [invitedByUserId], references: [id], onDelete: Restrict)
  contracts      Contract[]

  @@unique([vendorOrgId, inviteEmail])
  @@index([vendorOrgId, status])
  @@index([contractorUserId, status])
}

// ============================================================================
// 2. VERSIONED CONTRACT TEMPLATES & EVIDENTIARY REQUIREMENT DEFINITIONS
// ============================================================================

model ContractTemplate {
  id              String   @id @default(cuid())
  organizationId  String
  createdByUserId String
  name            String
  slug            String
  category        String   @default("DRIVER_TRAVEL") // "DRIVER_TRAVEL" | "DELIVERY" | "FIELD_SERVICE" | "CUSTOM"
  description     String?  // PG_MIGRATION: @db.Text
  activeVersionId String?  @unique
  isArchived      Boolean  @default(false)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  organization  Organization              @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  createdByUser User                      @relation("TemplateCreatedBy", fields: [createdByUserId], references: [id], onDelete: Restrict)
  activeVersion ContractTemplateVersion?  @relation("ActiveTemplateVersion", fields: [activeVersionId], references: [id], onDelete: SetNull)
  versions      ContractTemplateVersion[] @relation("TemplateVersions")

  @@unique([organizationId, slug])
  @@index([organizationId, isArchived])
}

model ContractTemplateVersion {
  id                       String    @id @default(cuid())
  templateId               String
  versionNumber            Int
  createdByUserId          String
  title                    String
  bodyMarkdown             String    // PG_MIGRATION: @db.Text
  placeholderSchemaJson    String    @default("[]") // PG_MIGRATION: Json
  defaultReviewWindowHours Int       @default(48)
  defaultMaxRevisions      Int       @default(2)
  defaultAutoRelease       Boolean   @default(true)
  contentHash              String    // SHA-256 of canonical(title + bodyMarkdown + placeholderSchemaJson)
  isPublished              Boolean   @default(false)
  publishedAt              DateTime?
  createdAt                DateTime  @default(now())

  template          ContractTemplate            @relation("TemplateVersions", fields: [templateId], references: [id], onDelete: Restrict)
  activeForTemplate ContractTemplate?           @relation("ActiveTemplateVersion")
  createdByUser     User                        @relation("TemplateVersionCreatedBy", fields: [createdByUserId], references: [id], onDelete: Restrict)
  requirementDefs   EvidentiaryRequirementDef[]
  contracts         Contract[]

  @@unique([templateId, versionNumber])
  @@index([templateId, isPublished])
}

model EvidentiaryRequirementDef {
  id                String   @id @default(cuid())
  organizationId    String
  templateVersionId String?  // Null = org-wide reusable library item
  code              String   // e.g., "PICKUP_GPS_CHECKIN"
  label             String
  instructions      String   // PG_MIGRATION: @db.Text
  // Allowed: "PICKUP" | "IN_TRANSIT" | "DROPOFF" | "POST_TRIP"
  stage             String   @default("DROPOFF")
  // Allowed: "PHOTO" | "GPS_TIMESTAMP" | "SIGNATURE_PIN" | "RECEIPT_DOCUMENT" | "ATTESTATION"
  // PG_MIGRATION: enum EvidentiaryType
  requirementType   String
  isRequired        Boolean  @default(true)
  sortOrder         Int      @default(0)
  configJson        String   @default("{}") // PG_MIGRATION: Json (geofence radiusMeters, acceptedMimeTypes, etc.)
  isArchived        Boolean  @default(false)
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt

  organization    Organization              @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  templateVersion ContractTemplateVersion?  @relation(fields: [templateVersionId], references: [id], onDelete: Cascade)
  contractItems   ContractEvidentiaryItem[]

  @@index([organizationId, templateVersionId])
  @@index([templateVersionId, sortOrder])
}

// ============================================================================
// 3. CONCRETE CONTRACTS, IMMUTABLE SNAPSHOTS & CHECKLIST ITEMS
// ============================================================================

model Contract {
  id                String    @id @default(cuid())
  contractNumber    String    @unique // e.g., "MX-1001"
  vendorOrgId       String
  connectionId      String
  contractorUserId  String
  createdByUserId   String
  templateVersionId String
  title             String

  // Canonical FSM state:
  // "DRAFT" | "PENDING_CONTRACTOR_SIGNATURE" | "AWAITING_FUNDING" | "FUNDING_IN_PROGRESS" |
  // "ACTIVE_FUNDED" | "EVIDENCE_SUBMITTED" | "REVISION_REQUESTED" | "DISPUTED" |
  // "COMPLETED_RELEASED" | "RESOLVED_SPLIT" | "REFUNDED_TO_VENDOR" | "CANCELLED_BEFORE_FUNDING"
  // PG_MIGRATION: enum ContractStatus
  status            String    @default("DRAFT")

  // Synchronized Escrow financial state:
  // "UNFUNDED" | "FUNDING_PENDING" | "FUNDED" | "RELEASED" | "SPLIT_SETTLED" | "REFUNDED"
  // PG_MIGRATION: enum EscrowStatus
  escrowStatus      String    @default("UNFUNDED")

  // Populated on terminal settlement:
  // "DUAL_PARTY_ACCEPTANCE" | "AUTO_RELEASE_TIMEOUT" | "ARBITER_FULL_RELEASE" |
  // "ARBITER_SPLIT" | "LATE_CANCEL_SPLIT" | "ARBITER_FULL_REFUND" | "MUTUAL_CANCEL" | "DRIVER_NO_SHOW"
  releaseReason     String?

  // Monetary terms in integer minor units (cents)
  currency          String    @default("USD")
  amountCents       Int       // PG_MIGRATION: BigInt
  platformFeeBps    Int       @default(0) // Locked at contract creation

  // Job & placeholder metadata (pickup/dropoff coords, scheduled times, passenger name)
  placeholderValuesJson String @default("{}") // PG_MIGRATION: Json
  jobMetadataJson       String @default("{}") // PG_MIGRATION: Json

  // Salted scrypt hash of 6-digit passenger boarding PIN (generated at escrow funding)
  boardingPinHash     String?
  boardingPinSalt     String?
  boardingPinAttempts Int      @default(0)

  // Workflow deadlines & revision controls
  workDueAt              DateTime?
  reviewWindowHours      Int       @default(48)
  reviewDeadlineAt       DateTime? // Active on EVIDENCE_SUBMITTED; null when paused/frozen/terminal
  autoReleaseEnabled     Boolean   @default(true)
  currentSubmissionRound Int       @default(1)
  maxRevisionRounds      Int       @default(2)

  // Lifecycle timestamps & signature hashes
  sentForSignatureAt      DateTime?
  contractorSignedAt      DateTime?
  contractorSignatureHash String?
  fundedAt                DateTime?
  completedAt             DateTime?
  cancelledAt             DateTime?
  cancellationReason      String?

  // Optimistic concurrency lock — incremented on EVERY state mutation
  version   Int      @default(1)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  vendorOrg           Organization               @relation(fields: [vendorOrgId], references: [id], onDelete: Restrict)
  connection          VendorContractorConnection @relation(fields: [connectionId], references: [id], onDelete: Restrict)
  contractorUser      User                       @relation("ContractContractor", fields: [contractorUserId], references: [id], onDelete: Restrict)
  createdByUser       User                       @relation("ContractCreatedBy", fields: [createdByUserId], references: [id], onDelete: Restrict)
  templateVersion     ContractTemplateVersion    @relation(fields: [templateVersionId], references: [id], onDelete: Restrict)
  snapshot            ContractSnapshot?
  evidentiaryItems    ContractEvidentiaryItem[]
  evidenceSubmissions EvidenceSubmission[]
  revisionRequests    RevisionRequest[]
  acceptances         DualPartyAcceptance[]
  disputes            Dispute[]
  ledgerAccounts      LedgerAccount[]
  ledgerTransactions  LedgerTransaction[]
  paymentIntents      PaymentIntentRecord[]
  auditEvents         AuditEvent[]

  @@index([vendorOrgId, status])
  @@index([contractorUserId, status])
  @@index([status, reviewDeadlineAt])
  @@index([escrowStatus])
}

model ContractSnapshot {
  id                       String   @id @default(cuid())
  contractId               String   @unique
  templateId               String
  templateVersionId        String
  templateVersionNumber    Int
  renderedBodyMarkdown     String   // PG_MIGRATION: @db.Text
  placeholderValuesJson    String   // PG_MIGRATION: Json
  evidentiaryChecklistJson String   // PG_MIGRATION: Json
  financialTermsJson       String   // PG_MIGRATION: Json
  sha256Hash               String   // Canonical SHA-256 digest bound to signatures
  frozenAt                 DateTime @default(now())

  contract Contract @relation(fields: [contractId], references: [id], onDelete: Restrict)

  @@index([sha256Hash])
}

model ContractEvidentiaryItem {
  id                     String   @id @default(cuid())
  contractId             String
  sourceRequirementDefId String?
  code                   String
  label                  String
  instructions           String   // PG_MIGRATION: @db.Text
  stage                  String   @default("DROPOFF")
  requirementType        String   // "PHOTO" | "GPS_TIMESTAMP" | "SIGNATURE_PIN" | "RECEIPT_DOCUMENT" | "ATTESTATION"
  isRequired             Boolean  @default(true)
  sortOrder              Int      @default(0)
  configJson             String   @default("{}") // PG_MIGRATION: Json
  createdAt              DateTime @default(now())

  contract            Contract                   @relation(fields: [contractId], references: [id], onDelete: Restrict)
  sourceRequirement   EvidentiaryRequirementDef? @relation(fields: [sourceRequirementDefId], references: [id], onDelete: SetNull)
  evidenceSubmissions EvidenceSubmission[]

  @@unique([contractId, code])
  @@index([contractId, sortOrder])
}

// ============================================================================
// 4. EVIDENCE SUBMISSIONS, REVISIONS, DUAL-PARTY ACCEPTANCE & DISPUTES
// ============================================================================

model EvidenceSubmission {
  id                  String    @id @default(cuid())
  contractId          String
  evidentiaryItemId   String
  submittedByUserId   String
  submissionRound     Int       @default(1)

  // File / Photo / Receipt payload
  fileStorageKey      String?
  fileOriginalName    String?
  fileMimeType        String?
  fileSizeBytes       Int?
  fileSha256          String?

  // GPS & Capture telemetry
  capturedAt          DateTime?
  latitude            Float?
  longitude           Float?
  gpsAccuracyMeters   Float?

  // Signature / PIN verification payload
  pinVerified         Boolean?
  signatureDataHash   String?

  // Attestation payload
  attestationText     String?   // PG_MIGRATION: @db.Text
  attestationAccepted Boolean?

  // Extracted metadata (EXIF, proximity delta) & integrity alerts (e.g., ["DUPLICATE_ARTIFACT_CROSS_CONTRACT"])
  metadataJson        String    @default("{}") // PG_MIGRATION: Json
  integrityFlagsJson  String    @default("[]") // PG_MIGRATION: Json

  // Item-level Vendor review state:
  // "SUBMITTED" | "APPROVED" | "REVISION_REQUESTED" | "REJECTED"
  reviewStatus        String    @default("SUBMITTED")
  reviewedByUserId    String?
  reviewedAt          DateTime?
  reviewReasonCode    String?
  reviewNote          String?   // PG_MIGRATION: @db.Text

  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt

  contract        Contract                @relation(fields: [contractId], references: [id], onDelete: Restrict)
  evidentiaryItem ContractEvidentiaryItem @relation(fields: [evidentiaryItemId], references: [id], onDelete: Restrict)
  submittedByUser User                    @relation("EvidenceSubmittedBy", fields: [submittedByUserId], references: [id], onDelete: Restrict)
  reviewedByUser  User?                   @relation("EvidenceReviewedBy", fields: [reviewedByUserId], references: [id], onDelete: Restrict)

  @@unique([evidentiaryItemId, submissionRound])
  @@index([contractId, submissionRound])
  @@index([contractId, reviewStatus])
  @@index([fileSha256]) // Fast cross-contract duplicate evidence detection
}

model RevisionRequest {
  id                  String    @id @default(cuid())
  contractId          String
  submissionRound     Int
  requestedByUserId   String
  reasonSummary       String    // PG_MIGRATION: @db.Text
  rejectedItemIdsJson String    // PG_MIGRATION: Json
  resubmitDueAt       DateTime?
  resolvedAt          DateTime?
  createdAt           DateTime  @default(now())

  contract        Contract @relation(fields: [contractId], references: [id], onDelete: Restrict)
  requestedByUser User     @relation("RevisionRequestedBy", fields: [requestedByUserId], references: [id], onDelete: Restrict)

  @@unique([contractId, submissionRound])
  @@index([contractId])
}

model DualPartyAcceptance {
  id                   String   @id @default(cuid())
  contractId           String
  submissionRound      Int
  // Allowed: "CONTRACTOR" | "VENDOR"
  partyRole            String
  acceptedByUserId     String?  // Null ONLY when isAutoRelease == true
  isAutoRelease        Boolean  @default(false)
  snapshotHash         String
  evidenceBundleHash   String   // SHA-256 of sorted active EvidenceSubmission IDs + fileSha256s
  attestationStatement String   // PG_MIGRATION: @db.Text
  ipAddressHash        String?
  userAgent            String?
  acceptedAt           DateTime @default(now())

  contract       Contract @relation(fields: [contractId], references: [id], onDelete: Restrict)
  acceptedByUser User?    @relation("AcceptanceUser", fields: [acceptedByUserId], references: [id], onDelete: Restrict)

  @@unique([contractId, submissionRound, partyRole])
  @@index([contractId, partyRole])
}

model Dispute {
  id                        String    @id @default(cuid())
  contractId                String
  openedByUserId            String
  openedByRole              String    // "VENDOR" | "CONTRACTOR"
  reasonCode                String    // "EVIDENCE_INCOMPLETE" | "WRONG_LOCATION_OR_TIME" | "UNFAIR_REJECTION" | "NO_SHOW" | "SUSPECTED_FRAUD" | "OTHER"
  description               String    // PG_MIGRATION: @db.Text
  vendorStatement           String?   // PG_MIGRATION: @db.Text
  contractorStatement       String?   // PG_MIGRATION: @db.Text
  attachmentsJson           String    @default("[]") // PG_MIGRATION: Json
  status                    String    @default("OPEN") // "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "WITHDRAWN"
  assignedArbiterId         String?
  resolutionType            String?   // "FULL_RELEASE" | "FULL_REFUND" | "SPLIT"
  contractorAwardGrossCents Int?
  vendorRefundCents         Int?
  platformFeeCents          Int?
  resolutionSummary         String?   // PG_MIGRATION: @db.Text
  resolvedAt                DateTime?
  version                   Int       @default(1)
  createdAt                 DateTime  @default(now())
  updatedAt                 DateTime  @updatedAt

  contract        Contract @relation(fields: [contractId], references: [id], onDelete: Restrict)
  openedByUser    User     @relation("DisputeOpenedBy", fields: [openedByUserId], references: [id], onDelete: Restrict)
  assignedArbiter User?    @relation("DisputeArbiter", fields: [assignedArbiterId], references: [id], onDelete: Restrict)

  // PG_MIGRATION: CREATE UNIQUE INDEX idx_one_active_dispute_per_contract ON "Dispute"("contractId") WHERE "status" IN ('OPEN', 'UNDER_REVIEW');
  @@index([contractId, status])
  @@index([status, assignedArbiterId])
}

// ============================================================================
// 5. DOUBLE-ENTRY ESCROW LEDGER
// ============================================================================

model LedgerAccount {
  id             String   @id @default(cuid())
  // Deterministic unique key:
  // "VENDOR_EXTERNAL:<vendorOrgId>:<currency>"
  // "ESCROW_HOLDING:<contractId>:<currency>"
  // "CONTRACTOR_PAYABLE:<contractorUserId>:<currency>"
  // "PLATFORM_FEE:SYSTEM:<currency>"
  // "CONTRACTOR_EXTERNAL:<contractorUserId>:<currency>"
  code           String   @unique
  accountType    String   // "VENDOR_EXTERNAL" | "ESCROW_HOLDING" | "CONTRACTOR_PAYABLE" | "PLATFORM_FEE" | "CONTRACTOR_EXTERNAL"
  normalBalance  String   // "DEBIT" | "CREDIT"
  currency       String   @default("USD")
  organizationId String?
  ownerUserId    String?
  contractId     String?
  balanceCents   Int      @default(0) // PG_MIGRATION: BigInt
  version        Int      @default(1) // Optimistic concurrency lock
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  organization Organization? @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  ownerUser    User?         @relation("LedgerAccountOwnerUser", fields: [ownerUserId], references: [id], onDelete: Restrict)
  contract     Contract?     @relation(fields: [contractId], references: [id], onDelete: Restrict)
  entries      LedgerEntry[]

  @@index([accountType, contractId])
  @@index([accountType, ownerUserId])
  @@index([accountType, organizationId])
}

model LedgerTransaction {
  id                    String   @id @default(cuid())
  idempotencyKey        String   @unique // e.g., "FUND:<contractId>", "RELEASE:<contractId>"
  transactionType       String   // "ESCROW_FUND" | "ESCROW_RELEASE" | "ESCROW_REFUND" | "DISPUTE_SPLIT" | "CONTRACTOR_PAYOUT" | "PAYOUT_REVERSAL"
  status                String   @default("POSTED")
  currency              String   @default("USD")
  contractId            String?
  description           String
  metadataJson          String   @default("{}") // PG_MIGRATION: Json
  reversesTransactionId String?  @unique
  postedAt              DateTime @default(now())

  contract              Contract?            @relation(fields: [contractId], references: [id], onDelete: Restrict)
  reversesTransaction   LedgerTransaction?   @relation("TransactionReversal", fields: [reversesTransactionId], references: [id], onDelete: Restrict)
  reversedByTransaction LedgerTransaction?   @relation("TransactionReversal")
  entries               LedgerEntry[]
  paymentIntent         PaymentIntentRecord?

  @@index([contractId, transactionType])
  @@index([postedAt])
}

model LedgerEntry {
  id            String   @id @default(cuid())
  transactionId String
  accountId     String
  direction     String   // "DEBIT" | "CREDIT"
  amountCents   Int      // Strictly positive (> 0); PG_MIGRATION: BigInt + CHECK ("amountCents" > 0)
  createdAt     DateTime @default(now())

  transaction LedgerTransaction @relation(fields: [transactionId], references: [id], onDelete: Restrict)
  account     LedgerAccount     @relation(fields: [accountId], references: [id], onDelete: Restrict)

  @@index([transactionId])
  @@index([accountId, createdAt])
}

// ============================================================================
// 6. PAYMENT RAILS, API IDEMPOTENCY & HASH-CHAINED AUDIT TRAIL
// ============================================================================

model PaymentIntentRecord {
  id                  String    @id @default(cuid())
  contractId          String
  ledgerTransactionId String?   @unique
  provider            String    // "SIMULATED" | "STRIPE_CONNECT" | "ACH_FBO"
  operationType       String    // "FUNDING" | "PAYOUT" | "REFUND"
  idempotencyKey      String    @unique
  externalRefId       String?
  amountCents         Int       // PG_MIGRATION: BigInt
  currency            String    @default("USD")
  status              String    @default("INITIATED") // "INITIATED" | "PROCESSING" | "SETTLED" | "FAILED" | "REVERSED"
  failureCode         String?
  failureMessage      String?
  metadataJson        String    @default("{}") // PG_MIGRATION: Json
  settledAt           DateTime?
  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt

  contract          Contract              @relation(fields: [contractId], references: [id], onDelete: Restrict)
  ledgerTransaction LedgerTransaction?    @relation(fields: [ledgerTransactionId], references: [id], onDelete: Restrict)
  webhookEvents     PaymentWebhookEvent[]

  @@unique([provider, externalRefId])
  @@index([contractId, operationType])
  @@index([status])
}

model PaymentWebhookEvent {
  id                    String    @id @default(cuid())
  provider              String
  providerEventId       String
  eventType             String
  paymentIntentRecordId String?
  payloadJson           String    // PG_MIGRATION: Json
  processingStatus      String    @default("RECEIVED") // "RECEIVED" | "PROCESSING" | "PROCESSED" | "IGNORED" | "FAILED"
  errorMessage          String?
  receivedAt            DateTime  @default(now())
  processedAt           DateTime?

  paymentIntentRecord PaymentIntentRecord? @relation(fields: [paymentIntentRecordId], references: [id], onDelete: SetNull)

  @@unique([provider, providerEventId])
  @@index([processingStatus, receivedAt])
}

model IdempotencyRecord {
  id                 String   @id @default(cuid())
  scopeKey           String   // e.g., "POST:/api/v1/contracts/<id>/fund:<userId>"
  idempotencyKey     String
  requestPayloadHash String   // SHA-256 of canonical request body (detects key reuse with different payload)
  responseStatus     Int
  responseBodyJson   String   // PG_MIGRATION: Json
  createdAt          DateTime @default(now())
  expiresAt          DateTime

  @@unique([scopeKey, idempotencyKey])
  @@index([expiresAt])
}

model AuditEvent {
  id             String   @id @default(cuid())
  organizationId String?
  contractId     String?
  // Monotonic per-contract sequence number (1, 2, 3...) powering hash chain
  seq            Int?
  actorUserId    String?  // Null for SYSTEM_CRON / PAYMENT_WEBHOOK
  actorType      String   @default("USER") // "USER" | "SYSTEM_CRON" | "PAYMENT_WEBHOOK" | "ARBITER"
  action         String   // e.g., "CONTRACT_CREATED", "ESCROW_FUNDED", "DUAL_PARTY_ACCEPTED"
  entityType     String
  entityId       String
  fromState      String?
  toState        String?
  metadataJson   String   @default("{}") // PG_MIGRATION: Json
  payloadHash    String   // SHA-256 of RFC 8785 canonical metadataJson
  prevHash       String   // "0000...0000" (64 zeros) for seq=1, else previous eventHash
  eventHash      String   // SHA-256(contractId|seq|action|actor|createdAt|payloadHash|prevHash)
  ipAddressHash  String?
  createdAt      DateTime @default(now())

  organization Organization? @relation(fields: [organizationId], references: [id], onDelete: Restrict)
  contract     Contract?     @relation(fields: [contractId], references: [id], onDelete: Restrict)
  actorUser    User?         @relation("AuditActor", fields: [actorUserId], references: [id], onDelete: Restrict)

  @@unique([contractId, seq])
  @@index([contractId, createdAt])
  @@index([entityType, entityId])
  @@index([organizationId, createdAt])
}
```

### SQLite → PostgreSQL Migration Checklist
1. Change `datasource db { provider = "postgresql" }`.
2. Promote documented `String` state/role columns to native PostgreSQL `enum` types (or `CHECK` constraints).
3. Promote `*Json` fields to `Json` (`jsonb`) and long prose fields to `@db.Text`.
4. Add DB-level invariants:
   - `ALTER TABLE "LedgerEntry" ADD CONSTRAINT chk_positive_amount CHECK ("amountCents" > 0);`
   - `CREATE UNIQUE INDEX idx_one_active_dispute_per_contract ON "Dispute"("contractId") WHERE "status" IN ('OPEN', 'UNDER_REVIEW');`
   - Revoke `UPDATE`/`DELETE` privileges on `AuditEvent` and `LedgerEntry` for the application role.
5. Retain optimistic `version` checks alongside `Serializable` isolation or row-level `SELECT ... FOR UPDATE` on sorted `LedgerAccount` rows.

---

## 3. Contract & Escrow Finite State Machine (FSM)

```mermaid
stateDiagram-v2
    [*] --> DRAFT : CREATE_CONTRACT

    DRAFT --> PENDING_CONTRACTOR_SIGNATURE : SEND_FOR_SIGNATURE
    DRAFT --> CANCELLED_BEFORE_FUNDING : CANCEL_DRAFT

    PENDING_CONTRACTOR_SIGNATURE --> AWAITING_FUNDING : CONTRACTOR_SIGN_ACCEPT
    PENDING_CONTRACTOR_SIGNATURE --> CANCELLED_BEFORE_FUNDING : CONTRACTOR_DECLINE
    PENDING_CONTRACTOR_SIGNATURE --> CANCELLED_BEFORE_FUNDING : VENDOR_WITHDRAW

    AWAITING_FUNDING --> FUNDING_IN_PROGRESS : INITIATE_FUNDING
    AWAITING_FUNDING --> ACTIVE_FUNDED : FUND_ESCROW_INSTANT
    AWAITING_FUNDING --> CANCELLED_BEFORE_FUNDING : CANCEL_UNFUNDED

    FUNDING_IN_PROGRESS --> ACTIVE_FUNDED : FUNDING_SETTLED_WEBHOOK
    FUNDING_IN_PROGRESS --> AWAITING_FUNDING : FUNDING_FAILED_WEBHOOK

    ACTIVE_FUNDED --> EVIDENCE_SUBMITTED : SUBMIT_EVIDENCE_AND_ATTEST
    ACTIVE_FUNDED --> DISPUTED : OPEN_DISPUTE
    ACTIVE_FUNDED --> REFUNDED_TO_VENDOR : MUTUAL_CANCEL_REFUND
    ACTIVE_FUNDED --> RESOLVED_SPLIT : LATE_CANCEL_SPLIT

    EVIDENCE_SUBMITTED --> REVISION_REQUESTED : VENDOR_REQUEST_REVISION
    EVIDENCE_SUBMITTED --> COMPLETED_RELEASED : VENDOR_FINAL_ACCEPT
    EVIDENCE_SUBMITTED --> COMPLETED_RELEASED : AUTO_RELEASE_TIMEOUT
    EVIDENCE_SUBMITTED --> DISPUTED : OPEN_DISPUTE

    REVISION_REQUESTED --> EVIDENCE_SUBMITTED : RESUBMIT_EVIDENCE_AND_ATTEST
    REVISION_REQUESTED --> DISPUTED : OPEN_DISPUTE

    DISPUTED --> COMPLETED_RELEASED : ARBITER_FULL_RELEASE
    DISPUTED --> REFUNDED_TO_VENDOR : ARBITER_FULL_REFUND
    DISPUTED --> RESOLVED_SPLIT : ARBITER_SPLIT_RESOLUTION
    DISPUTED --> EVIDENCE_SUBMITTED : WITHDRAW_DISPUTE_TO_REVIEW

    COMPLETED_RELEASED --> [*]
    RESOLVED_SPLIT --> [*]
    REFUNDED_TO_VENDOR --> [*]
    CANCELLED_BEFORE_FUNDING --> [*]
```

### Exact Transition Table

> **Universal Guard:** Every transition executes inside a single Prisma transaction with `WHERE id = contractId AND status = expectedFromState AND version = expectedVersion`, incrementing `version += 1` and appending a hash-chained `AuditEvent`.

| `from_state` | `event / action` | `actor` | `guards / preconditions` | `to_state` | `side_effects` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `(none)` | `CREATE_CONTRACT` | Vendor (`OWNER`/`ADMIN`) | Active `VendorContractorConnection`; published `ContractTemplateVersion`; `amountCents > 0`; `0 <= platformFeeBps <= 2500`. | `DRAFT` | Create `Contract` (`escrowStatus = UNFUNDED`); clone `EvidentiaryRequirementDef` into `ContractEvidentiaryItem`; append `AuditEvent`. |
| `DRAFT` | `SEND_FOR_SIGNATURE` | Vendor (`OWNER`/`ADMIN`) | All required placeholders populated; checklist non-empty. | `PENDING_CONTRACTOR_SIGNATURE` | Render Markdown; freeze `ContractSnapshot` (`sha256Hash`); lock checklist items; set `sentForSignatureAt`. |
| `DRAFT` | `CANCEL_DRAFT` | Vendor (`OWNER`/`ADMIN`) | `escrowStatus == UNFUNDED`. | `CANCELLED_BEFORE_FUNDING` | Set `cancelledAt`, `cancellationReason`. |
| `PENDING_CONTRACTOR_SIGNATURE` | `CONTRACTOR_SIGN_ACCEPT` | Contractor | Matches `contractorUserId`; client `acceptedSnapshotSha256 === snapshot.sha256Hash`; payout onboarding verified. | `AWAITING_FUNDING` | Record `contractorSignedAt`, `contractorSignatureHash`; notify Vendor to fund. |
| `PENDING_CONTRACTOR_SIGNATURE` | `CONTRACTOR_DECLINE` / `VENDOR_WITHDRAW` | Contractor / Vendor | `contractorSignedAt == null`. | `CANCELLED_BEFORE_FUNDING` | Set `cancelledAt`, `cancellationReason`. |
| `AWAITING_FUNDING` | `FUND_ESCROW_INSTANT` *(MVP Simulated Rail)* | Vendor (`OWNER`/`ADMIN`/`FINANCE`) | `escrowStatus == UNFUNDED`; rail returns `SETTLED`. | `ACTIVE_FUNDED` | Post `ESCROW_FUND` ledger tx; create `SETTLED` `PaymentIntentRecord`; generate & hash 6-digit `boardingPin` (returned once to Vendor); set `escrowStatus = FUNDED`, `fundedAt`. |
| `AWAITING_FUNDING` | `INITIATE_FUNDING` *(Async Rail)* | Vendor (`OWNER`/`ADMIN`/`FINANCE`) | `escrowStatus == UNFUNDED`. | `FUNDING_IN_PROGRESS` | Create `PaymentIntentRecord` (`INITIATED`); set `escrowStatus = FUNDING_PENDING`; return `clientSecret`. |
| `AWAITING_FUNDING` | `CANCEL_UNFUNDED` | Vendor / Contractor | `escrowStatus == UNFUNDED`. | `CANCELLED_BEFORE_FUNDING` | Set `cancelledAt`, `cancellationReason`. |
| `FUNDING_IN_PROGRESS` | `FUNDING_SETTLED_WEBHOOK` | Payment Webhook | Valid signature; deduplicated webhook; `amountCents` matches. | `ACTIVE_FUNDED` | Mark `PaymentIntentRecord = SETTLED`; post `ESCROW_FUND` ledger tx; issue boarding PIN; set `escrowStatus = FUNDED`. |
| `FUNDING_IN_PROGRESS` | `FUNDING_FAILED_WEBHOOK` | Payment Webhook | Valid signature; rail failed. | `AWAITING_FUNDING` | Mark `PaymentIntentRecord = FAILED`; reset `escrowStatus = UNFUNDED`. |
| `ACTIVE_FUNDED` | `SUBMIT_EVIDENCE_AND_ATTEST` | Contractor | `escrowStatus == FUNDED`; every `isRequired` item has valid `EvidenceSubmission` for `currentSubmissionRound`; driver attests. | `EVIDENCE_SUBMITTED` | Compute `evidenceBundleHash`; insert `DualPartyAcceptance(CONTRACTOR)`; set `reviewDeadlineAt = now + reviewWindowHours`. |
| `ACTIVE_FUNDED` | `MUTUAL_CANCEL_REFUND` | Dual Consent / Verified No-Show | `escrowStatus == FUNDED`; zero open disputes. | `REFUNDED_TO_VENDOR` | Post `ESCROW_REFUND` ledger tx; invoke `refundToVendor`; set `escrowStatus = REFUNDED`, `releaseReason`. |
| `ACTIVE_FUNDED` | `LATE_CANCEL_SPLIT` | Vendor (inside penalty window) | `escrowStatus == FUNDED`; policy kill fee `%` from snapshot. | `RESOLVED_SPLIT` | Post `DISPUTE_SPLIT` ledger tx (kill fee to driver, remainder to vendor); set `escrowStatus = SPLIT_SETTLED`, `releaseReason = LATE_CANCEL_SPLIT`. |
| `EVIDENCE_SUBMITTED` | `VENDOR_REQUEST_REVISION` | Vendor (`OWNER`/`ADMIN`/`REVIEWER`) | `currentSubmissionRound < maxRevisionRounds`; `>= 1` item flagged with note (`>= 20` chars); zero open disputes. | `REVISION_REQUESTED` | Insert `RevisionRequest`; clear `reviewDeadlineAt` (pauses SLA timer). |
| `REVISION_REQUESTED` | `RESUBMIT_EVIDENCE_AND_ATTEST` | Contractor | All rejected items have new valid `EvidenceSubmission` for `nextRound = currentSubmissionRound + 1`; driver re-attests. | `EVIDENCE_SUBMITTED` | Increment `currentSubmissionRound`; resolve `RevisionRequest`; insert new `DualPartyAcceptance(CONTRACTOR)`; set fresh `reviewDeadlineAt`. |
| `EVIDENCE_SUBMITTED` | `VENDOR_FINAL_ACCEPT` | Vendor (`OWNER`/`ADMIN`/`REVIEWER`) | `DualPartyAcceptance(CONTRACTOR)` exists; all required items `APPROVED`; client `acceptedEvidenceBundleSha256` matches; zero open disputes. | `COMPLETED_RELEASED` | Insert `DualPartyAcceptance(VENDOR)`; post `ESCROW_RELEASE` + `CONTRACTOR_PAYOUT` ledger txs; set `escrowStatus = RELEASED`, `releaseReason = DUAL_PARTY_ACCEPTANCE`, `completedAt`, clear `reviewDeadlineAt`. |
| `EVIDENCE_SUBMITTED` | `AUTO_RELEASE_TIMEOUT` | `SYSTEM_CRON` | `autoReleaseEnabled == true`; `now >= reviewDeadlineAt`; `DualPartyAcceptance(CONTRACTOR)` exists; zero active disputes; automated checks passed. | `COMPLETED_RELEASED` | Insert `DualPartyAcceptance(VENDOR, isAutoRelease = true)`; post `ESCROW_RELEASE` + `CONTRACTOR_PAYOUT`; set `escrowStatus = RELEASED`, `releaseReason = AUTO_RELEASE_TIMEOUT`. |
| `ACTIVE_FUNDED` / `EVIDENCE_SUBMITTED` / `REVISION_REQUESTED` | `OPEN_DISPUTE` | Vendor or Contractor | `escrowStatus == FUNDED`; zero active disputes. | `DISPUTED` | Insert `Dispute(OPEN)`; **immediately null `reviewDeadlineAt`**; lock funds in `ESCROW_HOLDING`. |
| `DISPUTED` | `WITHDRAW_DISPUTE_TO_REVIEW` | Dispute Opener | `Dispute.status == OPEN`; evidence exists. | `EVIDENCE_SUBMITTED` | Mark `Dispute = WITHDRAWN`; restore fresh `reviewDeadlineAt`. |
| `DISPUTED` | `ARBITER_FULL_RELEASE` | `ARBITER` | Active dispute; `arbiterId` not party to contract; `resolutionSummary` provided. | `COMPLETED_RELEASED` | Resolve `Dispute(FULL_RELEASE)`; post `ESCROW_RELEASE` + `CONTRACTOR_PAYOUT`; set `escrowStatus = RELEASED`, `releaseReason = ARBITER_FULL_RELEASE`. |
| `DISPUTED` | `ARBITER_FULL_REFUND` | `ARBITER` | Active dispute; `arbiterId` not party to contract. | `REFUNDED_TO_VENDOR` | Resolve `Dispute(FULL_REFUND)`; post `ESCROW_REFUND`; invoke `refundToVendor`; set `escrowStatus = REFUNDED`, `releaseReason = ARBITER_FULL_REFUND`. |
| `DISPUTED` | `ARBITER_SPLIT_RESOLUTION` | `ARBITER` | Active dispute; `contractorAwardGrossCents > 0`; `vendorRefundCents > 0`; sum === `contract.amountCents`. | `RESOLVED_SPLIT` | Resolve `Dispute(SPLIT)`; post `DISPUTE_SPLIT` + `CONTRACTOR_PAYOUT`; invoke `refundToVendor` & `disbursePayout`; set `escrowStatus = SPLIT_SETTLED`, `releaseReason = ARBITER_SPLIT`. |

---

## 4. Double-Entry Escrow Ledger Design

### Chart of Accounts (Platform Books Perspective)

| `accountType` | Deterministic `code` Format | Classification | Normal Balance | Meaning |
| :--- | :--- | :--- | :--- | :--- |
| `VENDOR_EXTERNAL` | `VENDOR_EXTERNAL:<vendorOrgId>:<currency>` | Asset / Rail Clearing | **DEBIT** (`DR - CR`) | Cash pulled from Vendor's external payment rail into FBO custody (reduced by refunds). |
| `ESCROW_HOLDING` | `ESCROW_HOLDING:<contractId>:<currency>` | Custodial Liability | **CREDIT** (`CR - DR`) | Ring-fenced escrow liability per contract. Equals `amountCents` while `FUNDED`; **strictly `0`** on any terminal state. |
| `CONTRACTOR_PAYABLE` | `CONTRACTOR_PAYABLE:<contractorUserId>:<currency>` | Liability | **CREDIT** (`CR - DR`) | Released net earnings legally owed to Contractor (decouples escrow release from bank payout retries). |
| `PLATFORM_FEE` | `PLATFORM_FEE:SYSTEM:<currency>` | Revenue | **CREDIT** (`CR - DR`) | Earned platform commission recognized on release or split award. |
| `CONTRACTOR_EXTERNAL` | `CONTRACTOR_EXTERNAL:<contractorUserId>:<currency>` | Contra-Asset / Clearing | **CREDIT** (`CR - DR`) | Cash disbursed out of FBO custody to Contractor's external payout rail. |

**Global Accounting Identity (Must Hold at All Times):**
$$\text{Net FBO Cash } (\text{VENDOR\_EXTERNAL}_{DR} - \text{CONTRACTOR\_EXTERNAL}_{CR}) = \text{ESCROW\_HOLDING}_{CR} + \text{CONTRACTOR\_PAYABLE}_{CR} + \text{PLATFORM\_FEE}_{CR}$$

### Integer Fee Arithmetic (Zero Penny Leakage)
```ts
export function calculateReleaseSplit(grossCents: number, platformFeeBps: number) {
  if (!Number.isInteger(grossCents) || grossCents <= 0) {
    throw new Error("grossCents must be a positive integer");
  }
  const platformFeeCents = Math.floor((grossCents * platformFeeBps + 5_000) / 10_000);
  const contractorNetCents = grossCents - platformFeeCents;
  return { contractorNetCents, platformFeeCents };
}
```

### Exact Debit / Credit Journal Entries
*(Example: `amountCents = 100_000` (`$1,000.00`), `platformFeeBps = 500` (5.00%))*

1. **Fund Escrow (`ESCROW_FUND`, key: `FUND:<contractId>`)**
   - **DR** `VENDOR_EXTERNAL:<vendorOrgId>:USD` `100_000`
   - **CR** `ESCROW_HOLDING:<contractId>:USD` `100_000`

2. **Full Release (`ESCROW_RELEASE`, key: `RELEASE:<contractId>`)**
   - **DR** `ESCROW_HOLDING:<contractId>:USD` `100_000` *(drops to `0`)*
   - **CR** `CONTRACTOR_PAYABLE:<contractorId>:USD` `95_000`
   - **CR** `PLATFORM_FEE:SYSTEM:USD` `5_000` *(omitted if `platformFeeBps === 0`)*
   - Followed by **External Payout (`CONTRACTOR_PAYOUT`, key: `PAYOUT:<contractId>:<attempt>`)**:
     - **DR** `CONTRACTOR_PAYABLE:<contractorId>:USD` `95_000`
     - **CR** `CONTRACTOR_EXTERNAL:<contractorId>:USD` `95_000`
   - *(On async payout failure, post compensating `PAYOUT_REVERSAL` referencing `reversesTransactionId`: **DR** `CONTRACTOR_EXTERNAL`, **CR** `CONTRACTOR_PAYABLE`.)*

3. **Full Refund (`ESCROW_REFUND`, key: `REFUND:<contractId>`)**
   - **DR** `ESCROW_HOLDING:<contractId>:USD` `100_000` *(drops to `0`)*
   - **CR** `VENDOR_EXTERNAL:<vendorOrgId>:USD` `100_000`

4. **Split Dispute Resolution (`DISPUTE_SPLIT`, key: `DISPUTE_SPLIT:<contractId>:<disputeId>`)**
   *(Example: `$600.00` gross award to Contractor, `$400.00` refund to Vendor; 5% fee on `$600` = `$30.00`)*
   - **DR** `ESCROW_HOLDING:<contractId>:USD` `100_000` *(drops to `0`)*
   - **CR** `CONTRACTOR_PAYABLE:<contractorId>:USD` `57_000`
   - **CR** `PLATFORM_FEE:SYSTEM:USD` `3_000`
   - **CR** `VENDOR_EXTERNAL:<vendorOrgId>:USD` `40_000`
   - Followed by `CONTRACTOR_PAYOUT` for `57_000`.

### Ledger Invariants & Concurrency Controls
1. **Zero-Sum Check:** Every `LedgerTransaction` has `entries.length >= 2`, all `amountCents > 0`, and `SUM(DEBIT) === SUM(CREDIT)`.
2. **Non-Negative Escrow Guard:** Before debiting `ESCROW_HOLDING` or `CONTRACTOR_PAYABLE`, assert `balanceCents - debitCents >= 0`.
3. **Strict Append-Only:** Zero `UPDATE`/`DELETE` operations on `LedgerTransaction` or `LedgerEntry`.
4. **Deterministic Idempotency:** Unique `idempotencyKey` replays identical transactions on retry and throws `IdempotencyConflictError` if amounts differ.
5. **Deadlock-Free Optimistic Locking:** Always sort touched `LedgerAccount` rows by `code ASC`, wrap FSM + Ledger + Audit in a single `prisma.$transaction`, and assert `updateMany({ where: { id, version }, data: { balanceCents, version: { increment: 1 } } }).count === 1`.

---

## 5. Payment Rail Abstraction (`PaymentRailProvider`)

```ts
// src/providers/payments/payment-rail.interface.ts

export type PaymentRailKey = "SIMULATED" | "STRIPE_CONNECT" | "ACH_FBO";
export type RailOperationStatus = "INITIATED" | "PROCESSING" | "SETTLED" | "FAILED" | "REVERSED";

export interface EnsureContractorAccountInput {
  connectionId: string;
  contractorUserId: string;
  email: string;
  returnUrl: string;
  refreshUrl: string;
}

export interface EnsureContractorAccountResult {
  externalPayoutAccountRef: string;
  onboardingStatus: "NOT_STARTED" | "PENDING_KYC" | "VERIFIED" | "RESTRICTED";
  onboardingUrl?: string;
}

export interface CreateFundingIntentInput {
  contractId: string;
  vendorOrgId: string;
  externalCustomerRef?: string | null;
  amountCents: number;
  currency: string;
  idempotencyKey: string;
  metadata?: Record<string, string>;
}

export interface CreateFundingIntentResult {
  provider: PaymentRailKey;
  externalRefId: string;
  status: RailOperationStatus; // "SETTLED" immediately for SIMULATED; "INITIATED" for Stripe
  clientSecret?: string;
  settledAt?: Date;
}

export interface DisbursePayoutInput {
  contractId: string;
  contractorUserId: string;
  externalPayoutAccountRef: string;
  amountCents: number;
  currency: string;
  idempotencyKey: string;
  sourceFundingRefId?: string;
}

export interface DisbursePayoutResult {
  provider: PaymentRailKey;
  externalRefId: string;
  status: RailOperationStatus;
  settledAt?: Date;
}

export interface RefundToVendorInput {
  contractId: string;
  originalFundingRefId: string;
  amountCents: number;
  currency: string;
  reason: "MUTUAL_CANCEL" | "DISPUTE_FULL_REFUND" | "DISPUTE_SPLIT" | "LATE_CANCEL_SPLIT";
  idempotencyKey: string;
}

export interface RefundToVendorResult {
  provider: PaymentRailKey;
  externalRefId: string;
  status: RailOperationStatus;
  settledAt?: Date;
}

export type NormalizedWebhookEventType =
  | "FUNDING_SETTLED"
  | "FUNDING_FAILED"
  | "PAYOUT_SETTLED"
  | "PAYOUT_FAILED"
  | "PAYOUT_REVERSED"
  | "REFUND_SETTLED"
  | "REFUND_FAILED"
  | "CONTRACTOR_ACCOUNT_UPDATED"
  | "IGNORED";

export interface NormalizedWebhookEvent {
  provider: PaymentRailKey;
  providerEventId: string;
  eventType: NormalizedWebhookEventType;
  externalRefId: string;
  contractId?: string;
  amountCents?: number;
  currency?: string;
  failureCode?: string;
  failureMessage?: string;
  occurredAt: Date;
  rawPayloadJson: string;
}

export interface PaymentRailProvider {
  readonly providerKey: PaymentRailKey;
  ensureContractorPayoutAccount(input: EnsureContractorAccountInput): Promise<EnsureContractorAccountResult>;
  createFundingIntent(input: CreateFundingIntentInput): Promise<CreateFundingIntentResult>;
  disbursePayout(input: DisbursePayoutInput): Promise<DisbursePayoutResult>;
  refundToVendor(input: RefundToVendorInput): Promise<RefundToVendorResult>;
  verifyAndNormalizeWebhook(
    rawBody: string,
    headers: Record<string, string | undefined>
  ): Promise<NormalizedWebhookEvent>;
}
```

### Simulated MVP vs. Stripe Connect Behavior
- **`SimulatedEscrowRail` (MVP):** Returns synchronous `SETTLED` refs (`sim_pi_*`, `sim_po_*`, `sim_re_*`) and instant contractor account verification (`sim_acct_*`), allowing full end-to-end testing of every ledger flow locally.
- **`StripeConnectRail` (Production):** Uses Stripe `PaymentIntents` (`transfer_group: contractId`) for funding, Stripe Connect Express `Transfers` for payouts, and `stripe.refunds.create` for full/partial refunds.
- **Webhook Idempotency Protocol:** Verify signature first → insert `(provider, providerEventId)` into `PaymentWebhookEvent` inbox (`P2002` returns `200 OK` on already-processed duplicates) → reconcile `PaymentIntentRecord`, FSM, and `LedgerTransaction` in a single atomic DB transaction → return `200 OK`.
