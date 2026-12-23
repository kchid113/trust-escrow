import { ForbiddenError } from "@/lib/errors";
import type { SessionPayload } from "./auth";

export type ContractAction =
  | "READ"
  | "SEND_FOR_SIGNATURE"
  | "SIGN"
  | "FUND"
  | "UPLOAD_EVIDENCE"
  | "SUBMIT_EVIDENCE"
  | "REVIEW_EVIDENCE"
  | "OPEN_DISPUTE"
  | "RESOLVE_DISPUTE"
  | "CANCEL_PRE_FUNDING";

export interface ContractAuthContext {
  id: string;
  vendorOrgId: string;
  contractorUserId: string;
}

export interface TemplateAuthContext {
  id: string;
  organizationId: string;
}

export function isArbiterSession(session: SessionPayload): boolean {
  return (
    session.platformRole === "ARBITER" ||
    session.platformRole === "PLATFORM_ADMIN"
  );
}

export function isVendorOfContract(
  session: SessionPayload,
  contract: ContractAuthContext
): boolean {
  return Boolean(
    session.vendorOrgId && session.vendorOrgId === contract.vendorOrgId
  );
}

export function isContractorOfContract(
  session: SessionPayload,
  contract: ContractAuthContext
): boolean {
  return session.userId === contract.contractorUserId;
}

/**
 * Enforces both role-level and resource-level ownership invariants.
 * Prevents cross-tenant IDOR and enforces arbiter conflict-of-interest checks.
 */
export function authorizeContractAction(
  session: SessionPayload,
  action: ContractAction,
  contract: ContractAuthContext
): void {
  const isVendor = isVendorOfContract(session, contract);
  const isContractor = isContractorOfContract(session, contract);
  const isArbiter = isArbiterSession(session);

  switch (action) {
    case "READ":
      if (!isVendor && !isContractor && !isArbiter) {
        throw new ForbiddenError("Not authorized to view this contract");
      }
      return;

    case "SEND_FOR_SIGNATURE":
      if (
        !isVendor ||
        !["OWNER", "ADMIN"].includes(session.vendorOrgRole ?? "")
      ) {
        throw new ForbiddenError(
          "Only vendor OWNER or ADMIN can send contracts for signature"
        );
      }
      return;

    case "SIGN":
      if (!isContractor) {
        throw new ForbiddenError(
          "Only the assigned contractor can sign this contract"
        );
      }
      return;

    case "FUND":
      if (
        !isVendor ||
        !["OWNER", "ADMIN", "FINANCE"].includes(session.vendorOrgRole ?? "")
      ) {
        throw new ForbiddenError(
          "Only vendor OWNER, ADMIN, or FINANCE can fund escrow"
        );
      }
      return;

    case "UPLOAD_EVIDENCE":
    case "SUBMIT_EVIDENCE":
      if (!isContractor) {
        throw new ForbiddenError(
          "Only the assigned contractor can upload or submit evidence"
        );
      }
      return;

    case "REVIEW_EVIDENCE":
      if (
        !isVendor ||
        !["OWNER", "ADMIN", "REVIEWER"].includes(session.vendorOrgRole ?? "")
      ) {
        throw new ForbiddenError(
          "Only vendor OWNER, ADMIN, or REVIEWER can review submitted evidence"
        );
      }
      return;

    case "OPEN_DISPUTE":
    case "CANCEL_PRE_FUNDING":
      if (!isVendor && !isContractor) {
        throw new ForbiddenError(
          "Only a contract party (vendor or contractor) can perform this action"
        );
      }
      return;

    case "RESOLVE_DISPUTE":
      if (!isArbiter) {
        throw new ForbiddenError(
          "Only a platform arbiter can resolve disputes",
          "ARBITER_REQUIRED"
        );
      }
      if (isVendor || isContractor) {
        throw new ForbiddenError(
          "Conflict of interest: arbiter cannot be a party to the disputed contract",
          "ARBITER_CONFLICT_OF_INTEREST"
        );
      }
      return;
  }
}

export function authorizeTemplateAction(
  session: SessionPayload,
  action: "READ" | "WRITE",
  template: TemplateAuthContext
): void {
  const isOwnerOrg =
    Boolean(session.vendorOrgId) &&
    session.vendorOrgId === template.organizationId;

  if (action === "READ") {
    if (!isOwnerOrg && !isArbiterSession(session)) {
      throw new ForbiddenError("Not authorized to read this template");
    }
    return;
  }

  if (
    !isOwnerOrg ||
    !["OWNER", "ADMIN"].includes(session.vendorOrgRole ?? "")
  ) {
    throw new ForbiddenError(
      "Only vendor OWNER or ADMIN can create or publish template versions"
    );
  }
}
