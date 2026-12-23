import { describe, expect, it } from "vitest";
import { evaluateContractTransition } from "@/domain/fsm/contract-fsm";
import {
  TERMINAL_CONTRACT_STATUSES,
  type ContractStatus,
} from "@/domain/fsm/states";
import { ForbiddenError, InvalidStateTransitionError } from "@/lib/errors";

describe("Contract & Escrow Finite State Machine", () => {
  it("supports the complete happy path lifecycle from DRAFT to COMPLETED_RELEASED", () => {
    const t1 = evaluateContractTransition({
      fromStatus: "DRAFT",
      escrowStatus: "UNFUNDED",
      event: "SEND_FOR_SIGNATURE",
      actorType: "VENDOR",
    });
    expect(t1.toStatus).toBe("PENDING_CONTRACTOR_SIGNATURE");
    expect(t1.nextEscrowStatus).toBe("UNFUNDED");

    const t2 = evaluateContractTransition({
      fromStatus: t1.toStatus,
      escrowStatus: t1.nextEscrowStatus,
      event: "CONTRACTOR_SIGN_ACCEPT",
      actorType: "CONTRACTOR",
    });
    expect(t2.toStatus).toBe("AWAITING_FUNDING");

    const t3 = evaluateContractTransition({
      fromStatus: t2.toStatus,
      escrowStatus: t2.nextEscrowStatus,
      event: "FUND_ESCROW_INSTANT",
      actorType: "VENDOR",
    });
    expect(t3.toStatus).toBe("ACTIVE_FUNDED");
    expect(t3.nextEscrowStatus).toBe("FUNDED");

    const t4 = evaluateContractTransition({
      fromStatus: t3.toStatus,
      escrowStatus: t3.nextEscrowStatus,
      event: "SUBMIT_EVIDENCE_AND_ATTEST",
      actorType: "CONTRACTOR",
    });
    expect(t4.toStatus).toBe("EVIDENCE_SUBMITTED");

    const t5 = evaluateContractTransition({
      fromStatus: t4.toStatus,
      escrowStatus: t4.nextEscrowStatus,
      event: "VENDOR_FINAL_ACCEPT",
      actorType: "VENDOR",
    });
    expect(t5.toStatus).toBe("COMPLETED_RELEASED");
    expect(t5.nextEscrowStatus).toBe("RELEASED");
  });

  it("supports revision loops, SLA auto-release, and arbiter split rulings", () => {
    const rev = evaluateContractTransition({
      fromStatus: "EVIDENCE_SUBMITTED",
      escrowStatus: "FUNDED",
      event: "VENDOR_REQUEST_REVISION",
      actorType: "VENDOR",
    });
    expect(rev.toStatus).toBe("REVISION_REQUESTED");

    const resubmit = evaluateContractTransition({
      fromStatus: "REVISION_REQUESTED",
      escrowStatus: "FUNDED",
      event: "RESUBMIT_EVIDENCE_AND_ATTEST",
      actorType: "CONTRACTOR",
    });
    expect(resubmit.toStatus).toBe("EVIDENCE_SUBMITTED");

    const autoRelease = evaluateContractTransition({
      fromStatus: "EVIDENCE_SUBMITTED",
      escrowStatus: "FUNDED",
      event: "AUTO_RELEASE_TIMEOUT",
      actorType: "SYSTEM_CRON",
    });
    expect(autoRelease.toStatus).toBe("COMPLETED_RELEASED");
    expect(autoRelease.nextEscrowStatus).toBe("RELEASED");

    const disputed = evaluateContractTransition({
      fromStatus: "EVIDENCE_SUBMITTED",
      escrowStatus: "FUNDED",
      event: "OPEN_DISPUTE",
      actorType: "CONTRACTOR",
    });
    expect(disputed.toStatus).toBe("DISPUTED");

    const split = evaluateContractTransition({
      fromStatus: "DISPUTED",
      escrowStatus: "FUNDED",
      event: "ARBITER_SPLIT_RESOLUTION",
      actorType: "ARBITER",
    });
    expect(split.toStatus).toBe("RESOLVED_SPLIT");
    expect(split.nextEscrowStatus).toBe("SPLIT_SETTLED");
  });

  it("rejects illegal state jumps such as skipping evidence or funding", () => {
    expect(() =>
      evaluateContractTransition({
        fromStatus: "DRAFT",
        escrowStatus: "UNFUNDED",
        event: "VENDOR_FINAL_ACCEPT",
        actorType: "VENDOR",
      })
    ).toThrow(InvalidStateTransitionError);

    expect(() =>
      evaluateContractTransition({
        fromStatus: "ACTIVE_FUNDED",
        escrowStatus: "FUNDED",
        event: "VENDOR_FINAL_ACCEPT",
        actorType: "VENDOR",
      })
    ).toThrow(InvalidStateTransitionError);

    expect(() =>
      evaluateContractTransition({
        fromStatus: "AWAITING_FUNDING",
        escrowStatus: "UNFUNDED",
        event: "SUBMIT_EVIDENCE_AND_ATTEST",
        actorType: "CONTRACTOR",
      })
    ).toThrow(InvalidStateTransitionError);
  });

  it("blocks all transitions out of terminal states", () => {
    for (const terminal of TERMINAL_CONTRACT_STATUSES) {
      expect(() =>
        evaluateContractTransition({
          fromStatus: terminal as ContractStatus,
          escrowStatus: "RELEASED",
          event: "OPEN_DISPUTE",
          actorType: "VENDOR",
        })
      ).toThrow(InvalidStateTransitionError);
    }
  });

  it("enforces actor role guards on transitions", () => {
    expect(() =>
      evaluateContractTransition({
        fromStatus: "EVIDENCE_SUBMITTED",
        escrowStatus: "FUNDED",
        event: "VENDOR_FINAL_ACCEPT",
        actorType: "CONTRACTOR",
      })
    ).toThrow(ForbiddenError);

    expect(() =>
      evaluateContractTransition({
        fromStatus: "DISPUTED",
        escrowStatus: "FUNDED",
        event: "ARBITER_FULL_RELEASE",
        actorType: "VENDOR",
      })
    ).toThrow(ForbiddenError);

    expect(() =>
      evaluateContractTransition({
        fromStatus: "EVIDENCE_SUBMITTED",
        escrowStatus: "FUNDED",
        event: "AUTO_RELEASE_TIMEOUT",
        actorType: "CONTRACTOR",
      })
    ).toThrow(ForbiddenError);
  });

  it("rejects transitions when escrowStatus does not satisfy required precondition", () => {
    expect(() =>
      evaluateContractTransition({
        fromStatus: "ACTIVE_FUNDED",
        escrowStatus: "UNFUNDED",
        event: "SUBMIT_EVIDENCE_AND_ATTEST",
        actorType: "CONTRACTOR",
      })
    ).toThrow(InvalidStateTransitionError);
  });
});
