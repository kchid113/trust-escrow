import crypto from "crypto";
import {
  contractorExternalCode,
  contractorPayableCode,
} from "@/domain/ledger/accounts";
import { postContractorPayout } from "@/domain/ledger/ledger-engine";
import { getPaymentRailProvider } from "@/lib/container";
import { BusinessRuleError, ForbiddenError } from "@/lib/errors";
import { prisma, type AppPrismaClient } from "@/lib/prisma";
import type { SessionPayload } from "@/security/auth";

export async function topUpVendorDemoBank(
  session: SessionPayload,
  amountCents: number,
  db: AppPrismaClient = prisma
) {
  if (!session.vendorOrgId) {
    throw new ForbiddenError("Vendor organization membership required");
  }
  const org = await db.organization.update({
    where: { id: session.vendorOrgId },
    data: { demoBankBalanceCents: { increment: amountCents } },
  });
  return { demoBankBalanceCents: org.demoBankBalanceCents };
}

export async function withdrawDriverPayableToBank(
  session: SessionPayload,
  requestedCents?: number,
  db: AppPrismaClient = prisma
) {
  const paymentRail = getPaymentRailProvider();
  const payableCode = contractorPayableCode(session.userId, "USD");
  const payableAcct = await db.ledgerAccount.findUnique({
    where: { code: payableCode },
  });

  const availableCents = payableAcct?.balanceCents ?? 0;
  const amountCents = requestedCents ?? availableCents;

  if (amountCents <= 0 || availableCents < amountCents) {
    throw new BusinessRuleError(
      "INSUFFICIENT_PAYABLE_BALANCE",
      `No withdrawable payout balance available ($${(availableCents / 100).toFixed(2)} available)`
    );
  }

  const withdrawId = crypto.randomBytes(6).toString("hex");
  const railKey = `RAIL_WITHDRAW:${session.userId}:${withdrawId}`;
  const railResult = await paymentRail.disbursePayout({
    contractId: "WALLET_WITHDRAWAL",
    contractorUserId: session.userId,
    externalPayoutAccountRef: `sim_acct_${session.userId}`,
    amountCents,
    currency: "USD",
    idempotencyKey: railKey,
  });

  return db.$transaction(async (tx) => {
    const { transaction } = await postContractorPayout(tx, {
      contractId: null,
      contractorUserId: session.userId,
      amountCents,
      idempotencyKey: `PAYOUT_WITHDRAW:${session.userId}:${withdrawId}`,
      metadata: { externalRefId: railResult.externalRefId },
    });

    const user = await tx.user.update({
      where: { id: session.userId },
      data: { demoBankBalanceCents: { increment: amountCents } },
    });

    const updatedPayable = await tx.ledgerAccount.findUnique({
      where: { code: payableCode },
    });
    const externalAcct = await tx.ledgerAccount.findUnique({
      where: { code: contractorExternalCode(session.userId, "USD") },
    });

    return {
      withdrawnCents: amountCents,
      availablePayableCents: updatedPayable?.balanceCents ?? 0,
      demoBankBalanceCents: user.demoBankBalanceCents,
      totalDisbursedCents: externalAcct?.balanceCents ?? 0,
      ledgerTransactionId: transaction.id,
      railReferenceId: railResult.externalRefId,
    };
  });
}
