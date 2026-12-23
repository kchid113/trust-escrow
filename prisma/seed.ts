import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { ensureSqlitePragmas, prisma } from "../src/lib/prisma";
import {
  hashBoardingPin,
  hashCanonicalJson,
  hashPassword,
  renderTemplateMarkdown,
  sha256Hex,
} from "../src/security/crypto";
import {
  postContractorPayout,
  postEscrowFund,
  postEscrowRelease,
  verifyGlobalAccountingIdentity,
} from "../src/domain/ledger/ledger-engine";
import { appendAuditEvent } from "../src/domain/services/audit.service";

const TEMPLATE_BODY_MARKDOWN = `# VIP Airport & Corporate Charter Agreement

**Trip Reference:** {{trip_code}}  
**Vendor:** MetroExec Travel LLC  
**Scheduled Pickup:** {{pickup_datetime}}  
**Pickup Location:** {{pickup_location}}  
**Drop-Off Location:** {{dropoff_location}}  
**Agreed Escrowed Fare:** {{fare_amount}}

## 1. Service & Punctuality Terms
The Independent Contractor ("Driver") agrees to perform the executive ground transfer above in a clean, late-model luxury vehicle. A **15-minute grace period** applies to pickup arrival; unexcused lateness beyond 15 minutes is subject to a \$50 service credit unless airport or FBO operational delay is documented.

## 2. Wait-Time, Cancellation & No-Show Policy
- **Extra Wait-Time Rate:** {{wait_time_rate}}
- **Free Cancellation Window:** {{cancellation_window_hours}} hours prior to scheduled pickup
- **Late Cancellation Kill Fee:** {{late_cancel_fee_percent}}% of escrowed fare
- **Passenger No-Show Payout:** {{no_show_fee_percent}}% of escrowed fare (requires documented pickup GPS + wait-end GPS)

## 3. Escrow & Evidentiary Release Protocol
MetroExec Travel shall fund **{{fare_amount}}** into TrustEscrow prior to dispatch. Payout releases atomically upon dual-party acceptance of all required evidentiary items—or automatically if MetroExec Travel fails to review or dispute within **48 hours** of Driver completion attestation.
`;

const PLACEHOLDER_SCHEMA = [
  { key: "trip_code", label: "Trip Reference Code", type: "STRING", required: true },
  { key: "pickup_location", label: "Pickup Location", type: "ADDRESS", required: true },
  { key: "dropoff_location", label: "Drop-off Location", type: "ADDRESS", required: true },
  { key: "pickup_datetime", label: "Scheduled Pickup", type: "DATE", required: true },
  { key: "fare_amount", label: "Agreed Escrowed Fare", type: "CURRENCY", required: true },
  { key: "wait_time_rate", label: "Extra Wait-Time Rate", type: "STRING", required: true },
  {
    key: "cancellation_window_hours",
    label: "Free Cancel Window (hrs)",
    type: "NUMBER",
    required: true,
  },
  {
    key: "late_cancel_fee_percent",
    label: "Late Cancel Kill Fee (%)",
    type: "NUMBER",
    required: true,
  },
  {
    key: "no_show_fee_percent",
    label: "Passenger No-Show Payout (%)",
    type: "NUMBER",
    required: true,
  },
];

const EVIDENTIARY_DEFS = [
  {
    code: "PICKUP_GPS_CHECKIN",
    label: "Pickup Arrival GPS Check-In",
    instructions:
      "Capture GPS coordinates and server UTC timestamp upon arriving at the pickup terminal/FBO (advisory radius: 800m).",
    stage: "PICKUP",
    requirementType: "GPS_TIMESTAMP",
    isRequired: true,
    sortOrder: 1,
    configJson: JSON.stringify({ maxDistanceMeters: 800 }),
  },
  {
    code: "PASSENGER_BOARDING_PIN",
    label: "Passenger Boarding Confirmation",
    instructions:
      "Verify the 6-digit Passenger Boarding PIN provided by MetroExec Travel (or collect passenger signature fallback).",
    stage: "PICKUP",
    requirementType: "SIGNATURE_PIN",
    isRequired: true,
    sortOrder: 2,
    configJson: JSON.stringify({ requireBoardingPinMatch: true }),
  },
  {
    code: "DROPOFF_PHOTO_RECEIPT",
    label: "Drop-Off Arrival & Odometer/Receipt Photo",
    instructions:
      "Upload a clear JPEG/PNG/WebP photo of the drop-off odometer/curbside or toll receipt (max 10MB).",
    stage: "DROPOFF",
    requirementType: "PHOTO",
    isRequired: true,
    sortOrder: 3,
    configJson: JSON.stringify({
      acceptedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    }),
  },
  {
    code: "POST_TRIP_ATTESTATION",
    label: "Post-Trip Service & Incident-Free Attestation",
    instructions:
      "Confirm the passenger arrived safely, vehicle was inspected for left items, and all submitted evidence is authentic.",
    stage: "POST_TRIP",
    requirementType: "ATTESTATION",
    isRequired: true,
    sortOrder: 4,
    configJson: JSON.stringify({
      prompt:
        "I certify the trip was completed safely per contract and all uploaded evidence is genuine.",
    }),
  },
];

async function clearDatabaseForSeed() {
  // Raw Prisma client used solely for idempotent local dev seed resets
  const raw = new PrismaClient();
  try {
    await raw.$executeRawUnsafe("PRAGMA foreign_keys = OFF;");
    const tables = [
      "AuditEvent",
      "IdempotencyRecord",
      "PaymentWebhookEvent",
      "PaymentIntentRecord",
      "LedgerEntry",
      "LedgerTransaction",
      "LedgerAccount",
      "Dispute",
      "DualPartyAcceptance",
      "RevisionRequest",
      "EvidenceSubmission",
      "ContractEvidentiaryItem",
      "ContractSnapshot",
      "Contract",
      "EvidentiaryRequirementDef",
      "ContractTemplateVersion",
      "ContractTemplate",
      "VendorContractorConnection",
      "OrganizationMember",
      "Organization",
      "User",
    ];
    for (const table of tables) {
      await raw.$executeRawUnsafe(`DELETE FROM "${table}";`);
    }
    await raw.$executeRawUnsafe("PRAGMA foreign_keys = ON;");
  } finally {
    await raw.$disconnect();
  }
}

async function seed() {
  await ensureSqlitePragmas(prisma);
  await clearDatabaseForSeed();

  const demoPasswordHash = hashPassword("demo1234");
  const now = new Date();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);
  const hoursFromNow = (h: number) => new Date(now.getTime() + h * 3600_000);

  // 1. Seed Users
  const sarah = await prisma.user.create({
    data: {
      email: "sarah@metroexec.com",
      passwordHash: demoPasswordHash,
      fullName: "Sarah Chen",
      phone: "+1-212-555-0101",
      platformRole: "USER",
    },
  });

  const marcus = await prisma.user.create({
    data: {
      email: "marcus@driver.test",
      passwordHash: demoPasswordHash,
      fullName: "Marcus Vance",
      phone: "+1-917-555-0142",
      vehicleInfo: "2025 Mercedes-Benz S580 · TLC #592841",
      platformRole: "USER",
      demoBankBalanceCents: 84_000,
    },
  });

  const elena = await prisma.user.create({
    data: {
      email: "elena@driver.test",
      passwordHash: demoPasswordHash,
      fullName: "Elena Rostova",
      phone: "+1-646-555-0188",
      vehicleInfo: "2025 Cadillac Escalade ESV · TLC #614209",
      platformRole: "USER",
      demoBankBalanceCents: 31_000,
    },
  });

  const devon = await prisma.user.create({
    data: {
      email: "arbiter@trustescrow.test",
      passwordHash: demoPasswordHash,
      fullName: "Devon Park",
      phone: "+1-212-555-0199",
      platformRole: "ARBITER",
    },
  });

  // 2. Seed Organization & Membership
  const metroExec = await prisma.organization.create({
    data: {
      name: "MetroExec Travel",
      slug: "metroexec-travel",
      inviteCode: "METRO-VIP-2026",
      taxIdLast4: "8841",
      defaultCurrency: "USD",
      defaultPlatformFeeBps: 0,
      externalCustomerRef: "sim_cus_metroexec",
      demoBankBalanceCents: 500_000,
    },
  });

  await prisma.organizationMember.create({
    data: {
      organizationId: metroExec.id,
      userId: sarah.id,
      role: "OWNER",
    },
  });

  // 3. Seed Active Vendor-Driver Connections
  const marcusConn = await prisma.vendorContractorConnection.create({
    data: {
      vendorOrgId: metroExec.id,
      contractorUserId: marcus.id,
      invitedByUserId: sarah.id,
      inviteEmail: marcus.email,
      inviteTokenHash: sha256Hex("seed-invite-marcus-metroexec"),
      status: "ACTIVE",
      payoutOnboardingStatus: "VERIFIED",
      externalPayoutAccountRef: `sim_acct_${marcus.id}`,
      acceptedAt: hoursAgo(120),
    },
  });

  const elenaConn = await prisma.vendorContractorConnection.create({
    data: {
      vendorOrgId: metroExec.id,
      contractorUserId: elena.id,
      invitedByUserId: sarah.id,
      inviteEmail: elena.email,
      inviteTokenHash: sha256Hex("seed-invite-elena-metroexec"),
      status: "ACTIVE",
      payoutOnboardingStatus: "VERIFIED",
      externalPayoutAccountRef: `sim_acct_${elena.id}`,
      acceptedAt: hoursAgo(96),
    },
  });

  // 4. Seed Boilerplate Template v1 + Evidentiary Rules
  const template = await prisma.contractTemplate.create({
    data: {
      organizationId: metroExec.id,
      createdByUserId: sarah.id,
      name: "VIP Airport & Corporate Charter Agreement",
      slug: "vip-airport-corporate-charter",
      category: "DRIVER_TRAVEL",
      description:
        "Standard boilerplate charter contract with GPS check-in, passenger boarding PIN, drop-off receipt photo, and post-trip attestation.",
    },
  });

  const templateContentHash = hashCanonicalJson({
    title: "VIP Airport & Corporate Charter Agreement",
    bodyMarkdown: TEMPLATE_BODY_MARKDOWN,
    placeholderSchema: PLACEHOLDER_SCHEMA,
  });

  const templateV1 = await prisma.contractTemplateVersion.create({
    data: {
      templateId: template.id,
      versionNumber: 1,
      createdByUserId: sarah.id,
      title: "VIP Airport & Corporate Charter Agreement",
      bodyMarkdown: TEMPLATE_BODY_MARKDOWN,
      placeholderSchemaJson: JSON.stringify(PLACEHOLDER_SCHEMA),
      defaultReviewWindowHours: 48,
      defaultMaxRevisions: 2,
      defaultAutoRelease: true,
      contentHash: templateContentHash,
      isPublished: true,
      publishedAt: hoursAgo(100),
    },
  });

  await prisma.contractTemplate.update({
    where: { id: template.id },
    data: { activeVersionId: templateV1.id },
  });

  const createdDefs: Awaited<
    ReturnType<typeof prisma.evidentiaryRequirementDef.create>
  >[] = [];
  for (const def of EVIDENTIARY_DEFS) {
    createdDefs.push(
      await prisma.evidentiaryRequirementDef.create({
        data: {
          organizationId: metroExec.id,
          templateVersionId: templateV1.id,
          ...def,
        },
      })
    );
  }

  // Helper to instantiate a contract + frozen snapshot + cloned checklist items
  async function createSeededContract(opts: {
    contractNumber: string;
    title: string;
    contractor: typeof marcus;
    connection: typeof marcusConn;
    amountCents: number;
    pickupLocation: string;
    dropoffLocation: string;
    pickupDatetime: string;
    pickupCoords: { lat: number; lng: number };
    dropoffCoords: { lat: number; lng: number };
    status: string;
    escrowStatus: string;
    releaseReason?: string;
    boardingPin?: string;
    reviewDeadlineAt?: Date | null;
    currentSubmissionRound?: number;
    fundedAt?: Date | null;
    signedAt?: Date | null;
    completedAt?: Date | null;
  }) {
    const fareDisplay = `$${(opts.amountCents / 100).toFixed(2)}`;
    const placeholderValues = {
      trip_code: opts.contractNumber,
      pickup_location: opts.pickupLocation,
      dropoff_location: opts.dropoffLocation,
      pickup_datetime: opts.pickupDatetime,
      fare_amount: fareDisplay,
      wait_time_rate: "$1.50/min after 15-min grace period",
      cancellation_window_hours: 2,
      late_cancel_fee_percent: 25,
      no_show_fee_percent: 50,
    };

    const renderedMarkdown = renderTemplateMarkdown(
      TEMPLATE_BODY_MARKDOWN,
      placeholderValues
    );
    const financialTerms = {
      currency: "USD",
      amountCents: opts.amountCents,
      platformFeeBps: 0,
      reviewWindowHours: 48,
      maxRevisionRounds: 2,
      autoReleaseEnabled: true,
    };
    const snapshotHash = hashCanonicalJson({
      renderedBodyMarkdown: renderedMarkdown,
      evidentiaryChecklist: EVIDENTIARY_DEFS,
      financialTerms,
    });

    const pinData = opts.boardingPin ? hashBoardingPin(opts.boardingPin) : null;

    const contract = await prisma.contract.create({
      data: {
        contractNumber: opts.contractNumber,
        vendorOrgId: metroExec.id,
        connectionId: opts.connection.id,
        contractorUserId: opts.contractor.id,
        createdByUserId: sarah.id,
        templateVersionId: templateV1.id,
        title: opts.title,
        status: opts.status,
        escrowStatus: opts.escrowStatus,
        releaseReason: opts.releaseReason ?? null,
        currency: "USD",
        amountCents: opts.amountCents,
        platformFeeBps: 0,
        placeholderValuesJson: JSON.stringify(placeholderValues),
        jobMetadataJson: JSON.stringify({
          pickupLocation: opts.pickupLocation,
          dropoffLocation: opts.dropoffLocation,
          pickupLatLng: opts.pickupCoords,
          dropoffLatLng: opts.dropoffCoords,
          scheduledPickupAt: opts.pickupDatetime,
        }),
        boardingPinHash: pinData?.pinHash ?? null,
        boardingPinSalt: pinData?.pinSalt ?? null,
        reviewWindowHours: 48,
        reviewDeadlineAt: opts.reviewDeadlineAt ?? null,
        autoReleaseEnabled: true,
        currentSubmissionRound: opts.currentSubmissionRound ?? 1,
        maxRevisionRounds: 2,
        sentForSignatureAt: hoursAgo(24),
        contractorSignedAt: opts.signedAt ?? null,
        contractorSignatureHash: opts.signedAt
          ? sha256Hex(`${opts.contractor.id}:${snapshotHash}`)
          : null,
        fundedAt: opts.fundedAt ?? null,
        completedAt: opts.completedAt ?? null,
      },
    });

    await prisma.contractSnapshot.create({
      data: {
        contractId: contract.id,
        templateId: template.id,
        templateVersionId: templateV1.id,
        templateVersionNumber: 1,
        renderedBodyMarkdown: renderedMarkdown,
        placeholderValuesJson: JSON.stringify(placeholderValues),
        evidentiaryChecklistJson: JSON.stringify(EVIDENTIARY_DEFS),
        financialTermsJson: JSON.stringify(financialTerms),
        sha256Hash: snapshotHash,
        frozenAt: hoursAgo(24),
      },
    });

    const items: Awaited<
      ReturnType<typeof prisma.contractEvidentiaryItem.create>
    >[] = [];
    for (const def of createdDefs) {
      items.push(
        await prisma.contractEvidentiaryItem.create({
          data: {
            contractId: contract.id,
            sourceRequirementDefId: def.id,
            code: def.code,
            label: def.label,
            instructions: def.instructions,
            stage: def.stage,
            requirementType: def.requirementType,
            isRequired: def.isRequired,
            sortOrder: def.sortOrder,
            configJson: def.configJson,
          },
        })
      );
    }

    // Seed genesis audit event (CONTRACT_CREATED + SEND_FOR_SIGNATURE)
    await appendAuditEvent(prisma, {
      organizationId: metroExec.id,
      contractId: contract.id,
      actorUserId: sarah.id,
      actorType: "USER",
      action: "SEND_FOR_SIGNATURE",
      entityType: "Contract",
      entityId: contract.id,
      fromState: "DRAFT",
      toState: "PENDING_CONTRACTOR_SIGNATURE",
      createdAt: hoursAgo(24),
      metadata: {
        contractNumber: opts.contractNumber,
        snapshotSha256: snapshotHash,
        amountCents: opts.amountCents,
      },
    });

    if (opts.signedAt) {
      await appendAuditEvent(prisma, {
        organizationId: metroExec.id,
        contractId: contract.id,
        actorUserId: opts.contractor.id,
        actorType: "USER",
        action: "CONTRACTOR_SIGN_ACCEPT",
        entityType: "Contract",
        entityId: contract.id,
        fromState: "PENDING_CONTRACTOR_SIGNATURE",
        toState: "AWAITING_FUNDING",
        createdAt: opts.signedAt,
        metadata: { acceptedSnapshotSha256: snapshotHash },
      });
    }

    if (opts.fundedAt) {
      await prisma.$transaction(async (tx) => {
        const { transaction } = await postEscrowFund(tx, {
          contractId: contract.id,
          vendorOrgId: metroExec.id,
          amountCents: opts.amountCents,
          metadata: { seed: true, contractNumber: opts.contractNumber },
        });
        await tx.paymentIntentRecord.create({
          data: {
            contractId: contract.id,
            ledgerTransactionId: transaction.id,
            provider: "SIMULATED",
            operationType: "FUNDING",
            idempotencyKey: `RAIL_FUND:${contract.id}`,
            externalRefId: `sim_pi_${opts.contractNumber.toLowerCase()}`,
            amountCents: opts.amountCents,
            currency: "USD",
            status: "SETTLED",
            settledAt: opts.fundedAt,
          },
        });
        await appendAuditEvent(tx, {
          organizationId: metroExec.id,
          contractId: contract.id,
          actorUserId: sarah.id,
          actorType: "USER",
          action: "FUND_ESCROW_INSTANT",
          entityType: "Contract",
          entityId: contract.id,
          fromState: "AWAITING_FUNDING",
          toState: "ACTIVE_FUNDED",
          createdAt: opts.fundedAt!,
          metadata: {
            amountCents: opts.amountCents,
            ledgerTransactionId: transaction.id,
          },
        });
      });
    }

    return { contract, items, snapshotHash };
  }

  // Helper to populate 4 standard evidence submissions for a funded contract
  async function seedFourSubmissions(params: {
    contractId: string;
    items: Awaited<ReturnType<typeof createSeededContract>>["items"];
    contractorId: string;
    pickupCoords: { lat: number; lng: number };
    reviewStatuses: [string, string, string, string];
    flaggedNote?: string;
    flaggedReasonCode?: string;
    submittedAt: Date;
    snapshotHash: string;
  }) {
    const [gpsItem, pinItem, photoItem, attestItem] = params.items;
    const sub1 = await prisma.evidenceSubmission.create({
      data: {
        contractId: params.contractId,
        evidentiaryItemId: gpsItem.id,
        submittedByUserId: params.contractorId,
        submissionRound: 1,
        capturedAt: params.submittedAt,
        latitude: params.pickupCoords.lat,
        longitude: params.pickupCoords.lng,
        gpsAccuracyMeters: 12.5,
        metadataJson: JSON.stringify({ distanceMeters: 95, status: "ON_TIME" }),
        reviewStatus: params.reviewStatuses[0],
        reviewedByUserId: params.reviewStatuses[0] !== "SUBMITTED" ? sarah.id : null,
        reviewedAt: params.reviewStatuses[0] !== "SUBMITTED" ? hoursAgo(1) : null,
      },
    });
    const sub2 = await prisma.evidenceSubmission.create({
      data: {
        contractId: params.contractId,
        evidentiaryItemId: pinItem.id,
        submittedByUserId: params.contractorId,
        submissionRound: 1,
        capturedAt: params.submittedAt,
        pinVerified: true,
        metadataJson: JSON.stringify({ verificationMethod: "BOARDING_PIN" }),
        reviewStatus: params.reviewStatuses[1],
        reviewedByUserId: params.reviewStatuses[1] !== "SUBMITTED" ? sarah.id : null,
        reviewedAt: params.reviewStatuses[1] !== "SUBMITTED" ? hoursAgo(1) : null,
      },
    });
    const sub3 = await prisma.evidenceSubmission.create({
      data: {
        contractId: params.contractId,
        evidentiaryItemId: photoItem.id,
        submittedByUserId: params.contractorId,
        submissionRound: 1,
        fileOriginalName: `receipt-${params.contractId.slice(-6)}.jpg`,
        fileMimeType: "image/jpeg",
        fileSizeBytes: 184320,
        fileSha256: sha256Hex(`seed-receipt-${params.contractId}`),
        capturedAt: params.submittedAt,
        metadataJson: JSON.stringify({ caption: "Drop-off odometer & toll receipt" }),
        reviewStatus: params.reviewStatuses[2],
        reviewedByUserId: params.reviewStatuses[2] !== "SUBMITTED" ? sarah.id : null,
        reviewedAt: params.reviewStatuses[2] !== "SUBMITTED" ? hoursAgo(1) : null,
        reviewReasonCode:
          params.reviewStatuses[2] === "REVISION_REQUESTED"
            ? params.flaggedReasonCode ?? "BLURRY_OR_UNREADABLE"
            : null,
        reviewNote:
          params.reviewStatuses[2] === "REVISION_REQUESTED"
            ? params.flaggedNote ?? null
            : null,
      },
    });
    const sub4 = await prisma.evidenceSubmission.create({
      data: {
        contractId: params.contractId,
        evidentiaryItemId: attestItem.id,
        submittedByUserId: params.contractorId,
        submissionRound: 1,
        capturedAt: params.submittedAt,
        attestationText:
          "I certify the trip was completed safely per contract and all uploaded evidence is genuine.",
        attestationAccepted: true,
        reviewStatus: params.reviewStatuses[3],
        reviewedByUserId: params.reviewStatuses[3] !== "SUBMITTED" ? sarah.id : null,
        reviewedAt: params.reviewStatuses[3] !== "SUBMITTED" ? hoursAgo(1) : null,
      },
    });

    const bundleHash = hashCanonicalJson([sub1.id, sub2.id, sub3.id, sub4.id]);

    await prisma.dualPartyAcceptance.create({
      data: {
        contractId: params.contractId,
        submissionRound: 1,
        partyRole: "CONTRACTOR",
        acceptedByUserId: params.contractorId,
        snapshotHash: params.snapshotHash,
        evidenceBundleHash: bundleHash,
        attestationStatement:
          "I attest that all submitted evidence is authentic and corresponds to the completed service.",
        acceptedAt: params.submittedAt,
      },
    });

    await appendAuditEvent(prisma, {
      organizationId: metroExec.id,
      contractId: params.contractId,
      actorUserId: params.contractorId,
      actorType: "USER",
      action: "SUBMIT_EVIDENCE_AND_ATTEST",
      entityType: "Contract",
      entityId: params.contractId,
      fromState: "ACTIVE_FUNDED",
      toState: "EVIDENCE_SUBMITTED",
      createdAt: params.submittedAt,
      metadata: { evidenceBundleHash: bundleHash, submissionRound: 1 },
    });

    return { bundleHash, submissions: [sub1, sub2, sub3, sub4] };
  }

  // ============================================================================
  // 5. Seed the 6 Live MetroExec Contracts (MX-1001 .. MX-1006)
  // ============================================================================

  // MX-1001: PENDING_CONTRACTOR_SIGNATURE ($260.00)
  await createSeededContract({
    contractNumber: "MX-1001",
    title: "JFK Terminal 4 -> The Plaza Hotel",
    contractor: marcus,
    connection: marcusConn,
    amountCents: 26_000,
    pickupLocation: "JFK International Airport, Terminal 4 Arrivals",
    dropoffLocation: "The Plaza Hotel, 768 5th Ave, New York, NY",
    pickupDatetime: "2026-12-24 14:30 EST",
    pickupCoords: { lat: 40.6413, lng: -73.7781 },
    dropoffCoords: { lat: 40.7644, lng: -73.9745 },
    status: "PENDING_CONTRACTOR_SIGNATURE",
    escrowStatus: "UNFUNDED",
  });

  // MX-1002: ACTIVE_FUNDED ($195.00, Boarding PIN: 482917)
  await createSeededContract({
    contractNumber: "MX-1002",
    title: "LGA Terminal B -> 30 Hudson Yards",
    contractor: marcus,
    connection: marcusConn,
    amountCents: 19_500,
    pickupLocation: "LaGuardia Airport, Terminal B VIP Curbside",
    dropoffLocation: "30 Hudson Yards, New York, NY",
    pickupDatetime: "2026-12-23 11:00 EST",
    pickupCoords: { lat: 40.7769, lng: -73.874 },
    dropoffCoords: { lat: 40.7536, lng: -74.0005 },
    status: "ACTIVE_FUNDED",
    escrowStatus: "FUNDED",
    boardingPin: "482917",
    signedAt: hoursAgo(20),
    fundedAt: hoursAgo(18),
  });

  // MX-1003: EVIDENCE_SUBMITTED ($320.00, ~46h remaining on SLA)
  const mx1003 = await createSeededContract({
    contractNumber: "MX-1003",
    title: "EWR Private Aviation FBO -> Greenwich, CT",
    contractor: elena,
    connection: elenaConn,
    amountCents: 32_000,
    pickupLocation: "Signature Aviation FBO, Newark Liberty Intl Airport",
    dropoffLocation: "Delamar Greenwich Harbor, 500 Steamboat Rd, Greenwich, CT",
    pickupDatetime: "2026-12-22 18:00 EST",
    pickupCoords: { lat: 40.6895, lng: -74.1745 },
    dropoffCoords: { lat: 41.0211, lng: -73.6213 },
    status: "EVIDENCE_SUBMITTED",
    escrowStatus: "FUNDED",
    boardingPin: "739104",
    signedAt: hoursAgo(16),
    fundedAt: hoursAgo(14),
    reviewDeadlineAt: hoursFromNow(46),
  });
  await seedFourSubmissions({
    contractId: mx1003.contract.id,
    items: mx1003.items,
    contractorId: elena.id,
    pickupCoords: { lat: 40.6895, lng: -74.1745 },
    reviewStatuses: ["SUBMITTED", "SUBMITTED", "SUBMITTED", "SUBMITTED"],
    submittedAt: hoursAgo(2),
    snapshotHash: mx1003.snapshotHash,
  });

  // MX-1004: REVISION_REQUESTED ($180.00, Item #3 blurry receipt)
  const mx1004 = await createSeededContract({
    contractNumber: "MX-1004",
    title: "Midtown Manhattan -> JFK Terminal 8",
    contractor: marcus,
    connection: marcusConn,
    amountCents: 18_000,
    pickupLocation: "383 Madison Ave, New York, NY",
    dropoffLocation: "JFK International Airport, Terminal 8 Departures",
    pickupDatetime: "2026-12-22 15:00 EST",
    pickupCoords: { lat: 40.7556, lng: -73.9772 },
    dropoffCoords: { lat: 40.6468, lng: -73.79 },
    status: "REVISION_REQUESTED",
    escrowStatus: "FUNDED",
    boardingPin: "551823",
    signedAt: hoursAgo(18),
    fundedAt: hoursAgo(16),
  });
  await seedFourSubmissions({
    contractId: mx1004.contract.id,
    items: mx1004.items,
    contractorId: marcus.id,
    pickupCoords: { lat: 40.7556, lng: -73.9772 },
    reviewStatuses: ["APPROVED", "APPROVED", "REVISION_REQUESTED", "APPROVED"],
    flaggedReasonCode: "BLURRY_OR_UNREADABLE",
    flaggedNote:
      "Odometer digits and EZ-Pass receipt total are unreadable due to motion blur. Please re-upload a clear photo.",
    submittedAt: hoursAgo(5),
    snapshotHash: mx1004.snapshotHash,
  });
  await prisma.revisionRequest.create({
    data: {
      contractId: mx1004.contract.id,
      submissionRound: 1,
      requestedByUserId: sarah.id,
      reasonSummary:
        "Drop-off odometer & toll receipt photo is blurry; please upload a clear v2 photo.",
      rejectedItemIdsJson: JSON.stringify([mx1004.items[2].id]),
      resubmitDueAt: hoursFromNow(24),
    },
  });
  await appendAuditEvent(prisma, {
    organizationId: metroExec.id,
    contractId: mx1004.contract.id,
    actorUserId: sarah.id,
    actorType: "USER",
    action: "VENDOR_REQUEST_REVISION",
    entityType: "Contract",
    entityId: mx1004.contract.id,
    fromState: "EVIDENCE_SUBMITTED",
    toState: "REVISION_REQUESTED",
    createdAt: hoursAgo(1),
    metadata: { rejectedItemCodes: ["DROPOFF_PHOTO_RECEIPT"], round: 1 },
  });

  // MX-1005: DISPUTED ($290.00, 28m late pickup vs FBO security hold)
  const mx1005 = await createSeededContract({
    contractNumber: "MX-1005",
    title: "Teterboro FBO -> 14 Wall Street",
    contractor: elena,
    connection: elenaConn,
    amountCents: 29_000,
    pickupLocation: "Jet Aviation FBO, Teterboro Airport, NJ",
    dropoffLocation: "14 Wall Street, New York, NY",
    pickupDatetime: "2026-12-22 09:00 EST",
    pickupCoords: { lat: 40.8501, lng: -74.0608 },
    dropoffCoords: { lat: 40.7077, lng: -74.0104 },
    status: "DISPUTED",
    escrowStatus: "FUNDED",
    boardingPin: "904112",
    signedAt: hoursAgo(22),
    fundedAt: hoursAgo(20),
  });
  await seedFourSubmissions({
    contractId: mx1005.contract.id,
    items: mx1005.items,
    contractorId: elena.id,
    pickupCoords: { lat: 40.8501, lng: -74.0608 },
    reviewStatuses: ["REJECTED", "APPROVED", "APPROVED", "APPROVED"],
    submittedAt: hoursAgo(10),
    snapshotHash: mx1005.snapshotHash,
  });
  const dispute1005 = await prisma.dispute.create({
    data: {
      contractId: mx1005.contract.id,
      openedByUserId: elena.id,
      openedByRole: "CONTRACTOR",
      reasonCode: "WRONG_LOCATION_OR_TIME",
      description:
        "Vendor requested a $75 late deduction; delay was caused by mandatory Teterboro FBO tarmac security hold.",
      vendorStatement:
        "Pickup GPS logged at 09:28 (28 min past 09:00 schedule). Requesting $75 deduction per tardiness clause.",
      contractorStatement:
        "Arrived at FBO gate at 08:52, held by tarmac security clearance until 09:26. Contract clause exempts documented FBO operational delays.",
      status: "OPEN",
      assignedArbiterId: devon.id,
    },
  });
  await appendAuditEvent(prisma, {
    organizationId: metroExec.id,
    contractId: mx1005.contract.id,
    actorUserId: elena.id,
    actorType: "USER",
    action: "OPEN_DISPUTE",
    entityType: "Dispute",
    entityId: dispute1005.id,
    fromState: "EVIDENCE_SUBMITTED",
    toState: "DISPUTED",
    createdAt: hoursAgo(4),
    metadata: { reasonCode: "WRONG_LOCATION_OR_TIME", assignedArbiterId: devon.id },
  });

  // MX-1006: COMPLETED_RELEASED ($210.00, full settled ledger + dual acceptance)
  const mx1006 = await createSeededContract({
    contractNumber: "MX-1006",
    title: "JFK Terminal 1 -> SoHo Grand Hotel",
    contractor: marcus,
    connection: marcusConn,
    amountCents: 21_000,
    pickupLocation: "JFK International Airport, Terminal 1 Arrivals",
    dropoffLocation: "SoHo Grand Hotel, 310 W Broadway, New York, NY",
    pickupDatetime: "2026-12-21 19:30 EST",
    pickupCoords: { lat: 40.6431, lng: -73.7885 },
    dropoffCoords: { lat: 40.722, lng: -74.0044 },
    status: "COMPLETED_RELEASED",
    escrowStatus: "RELEASED",
    releaseReason: "DUAL_PARTY_ACCEPTANCE",
    boardingPin: "318244",
    signedAt: hoursAgo(40),
    fundedAt: hoursAgo(38),
    completedAt: hoursAgo(30),
  });
  const mx1006Subs = await seedFourSubmissions({
    contractId: mx1006.contract.id,
    items: mx1006.items,
    contractorId: marcus.id,
    pickupCoords: { lat: 40.6431, lng: -73.7885 },
    reviewStatuses: ["APPROVED", "APPROVED", "APPROVED", "APPROVED"],
    submittedAt: hoursAgo(32),
    snapshotHash: mx1006.snapshotHash,
  });
  await prisma.$transaction(async (tx) => {
    await tx.dualPartyAcceptance.create({
      data: {
        contractId: mx1006.contract.id,
        submissionRound: 1,
        partyRole: "VENDOR",
        acceptedByUserId: sarah.id,
        snapshotHash: mx1006.snapshotHash,
        evidenceBundleHash: mx1006Subs.bundleHash,
        attestationStatement:
          "All 4 evidentiary items verified and accepted for escrow release.",
        acceptedAt: hoursAgo(30),
      },
    });
    const rel = await postEscrowRelease(tx, {
      contractId: mx1006.contract.id,
      vendorOrgId: metroExec.id,
      contractorUserId: marcus.id,
      amountCents: 21_000,
      platformFeeBps: 0,
    });
    const payout = await postContractorPayout(tx, {
      contractId: mx1006.contract.id,
      contractorUserId: marcus.id,
      amountCents: rel.contractorNetCents,
    });
    await tx.paymentIntentRecord.create({
      data: {
        contractId: mx1006.contract.id,
        ledgerTransactionId: payout.transaction.id,
        provider: "SIMULATED",
        operationType: "PAYOUT",
        idempotencyKey: `RAIL_PAYOUT:${mx1006.contract.id}:1`,
        externalRefId: "sim_po_mx1006",
        amountCents: rel.contractorNetCents,
        currency: "USD",
        status: "SETTLED",
        settledAt: hoursAgo(30),
      },
    });
    await appendAuditEvent(tx, {
      organizationId: metroExec.id,
      contractId: mx1006.contract.id,
      actorUserId: sarah.id,
      actorType: "USER",
      action: "VENDOR_FINAL_ACCEPT",
      entityType: "Contract",
      entityId: mx1006.contract.id,
      fromState: "EVIDENCE_SUBMITTED",
      toState: "COMPLETED_RELEASED",
      createdAt: hoursAgo(30),
      metadata: {
        acceptedEvidenceBundleHash: mx1006Subs.bundleHash,
        releaseLedgerTxId: rel.transaction.id,
        payoutLedgerTxId: payout.transaction.id,
      },
    });
  });

  // Verify global accounting invariant after seeding
  const check = await verifyGlobalAccountingIdentity(prisma, "USD");
  if (!check.valid) {
    throw new Error(`Seed failed ledger reconciliation: ${JSON.stringify(check)}`);
  }

  console.log("Seeded TrustEscrow (MetroExec Travel) successfully:");
  console.log("  Users: sarah@metroexec.com, marcus@driver.test, elena@driver.test, arbiter@trustescrow.test (pw: demo1234)");
  console.log("  Contracts: MX-1001 .. MX-1006");
  console.log("  Ledger reconciliation:", JSON.stringify(check.totalsByType));
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
