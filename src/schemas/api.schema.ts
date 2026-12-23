import { z } from "zod";

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

export const DemoSwitchSchema = z.object({
  email: z.string().email().optional(),
  role: z.enum(["VENDOR", "DRIVER", "ARBITER"]).optional(),
});

export const EvidentiaryRuleInputSchema = z.object({
  code: z.string().min(2).max(64),
  label: z.string().min(3).max(120),
  instructions: z.string().min(5).max(1000),
  stage: z.enum(["PICKUP", "IN_TRANSIT", "DROPOFF", "POST_TRIP"]).default("DROPOFF"),
  requirementType: z.enum([
    "PHOTO",
    "GPS_TIMESTAMP",
    "SIGNATURE_PIN",
    "RECEIPT_DOCUMENT",
    "ATTESTATION",
  ]),
  isRequired: z.boolean().default(true),
  config: z.record(z.unknown()).optional(),
});

export const CreateTemplateSchema = z.object({
  name: z.string().min(3).max(150),
  category: z
    .enum(["DRIVER_TRAVEL", "DELIVERY", "FIELD_SERVICE", "CUSTOM"])
    .default("DRIVER_TRAVEL"),
  description: z.string().max(500).optional(),
  bodyMarkdown: z.string().min(30),
  defaultReviewWindowHours: z.number().int().min(1).max(168).default(48),
  defaultMaxRevisions: z.number().int().min(1).max(3).default(2),
  placeholderSchema: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        type: z.enum(["STRING", "NUMBER", "DATE", "ADDRESS", "CURRENCY"]),
        required: z.boolean().default(true),
      })
    )
    .default([]),
  evidentiaryRules: z.array(EvidentiaryRuleInputSchema).min(1),
});

export const CreateInviteSchema = z.object({
  driverEmail: z.string().email(),
});

export const AcceptInviteSchema = z.object({
  inviteCode: z.string().min(3),
  vehicleInfo: z.string().max(160).optional(),
});

export const CreateContractSchema = z.object({
  templateVersionId: z.string().min(1),
  contractorUserId: z.string().min(1),
  title: z.string().min(3).max(160),
  amountCents: z.number().int().min(100).max(10_000_000),
  placeholderValues: z.record(z.union([z.string(), z.number(), z.boolean()])),
  jobMetadata: z
    .object({
      pickupLocation: z.string().optional(),
      dropoffLocation: z.string().optional(),
      scheduledPickupAt: z.string().optional(),
      pickupLatLng: z
        .object({ lat: z.number(), lng: z.number() })
        .optional(),
      dropoffLatLng: z
        .object({ lat: z.number(), lng: z.number() })
        .optional(),
    })
    .optional(),
  sendImmediately: z.boolean().default(true),
});

export const SignContractSchema = z.object({
  expectedVersion: z.number().int().positive(),
  acceptedSnapshotSha256: z.string().length(64),
  signerName: z.string().min(2).max(120),
});

export const FundContractSchema = z.object({
  expectedVersion: z.number().int().positive(),
});

export const SubmitEvidenceBundleSchema = z.object({
  expectedVersion: z.number().int().positive(),
  attestationStatement: z.string().min(10).max(500),
});

export const ReviewContractSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ITEM_APPROVE"),
    submissionId: z.string().min(1),
  }),
  z.object({
    action: z.literal("ITEM_FLAG"),
    submissionId: z.string().min(1),
    reasonCode: z.enum([
      "BLURRY_OR_UNREADABLE",
      "WRONG_LOCATION_OR_TIME",
      "MISSING_VERIFICATION",
      "SCOPE_NOT_MET",
      "SUSPECTED_FRAUD",
      "OTHER",
    ]),
    reviewNote: z.string().min(10).max(1000),
  }),
  z.object({
    action: z.literal("REQUEST_REVISION"),
    expectedVersion: z.number().int().positive(),
    reasonSummary: z.string().min(10).max(1000),
  }),
  z.object({
    action: z.literal("FINAL_ACCEPT"),
    expectedVersion: z.number().int().positive(),
    acceptedEvidenceBundleHash: z.string().length(64).optional(),
  }),
]);

export const OpenDisputeSchema = z.object({
  expectedVersion: z.number().int().positive(),
  reasonCode: z.enum([
    "EVIDENCE_INCOMPLETE",
    "WRONG_LOCATION_OR_TIME",
    "UNFAIR_REJECTION",
    "NO_SHOW",
    "SUSPECTED_FRAUD",
    "OTHER",
  ]),
  description: z.string().min(15).max(2000),
});

export const ResolveDisputeSchema = z.object({
  expectedVersion: z.number().int().positive(),
  resolutionType: z.enum(["FULL_RELEASE", "FULL_REFUND", "SPLIT"]),
  contractorAwardGrossCents: z.number().int().min(0),
  vendorRefundCents: z.number().int().min(0),
  resolutionSummary: z.string().min(15).max(2000),
});

export const WalletTopUpSchema = z.object({
  amountCents: z.number().int().min(100).max(5_000_000),
});

export const WalletWithdrawSchema = z.object({
  amountCents: z.number().int().min(100).max(5_000_000).optional(),
});
