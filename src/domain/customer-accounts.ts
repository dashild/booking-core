import { prisma } from "../lib/prisma";
import { verifyCustomerIdentityInTransaction } from "./customer-identity";

/**
 * Marks the already-linked customer profile of a verified account as verified.
 *
 * BC-SEC-03: never searches or links legacy/unlinked `Customer` rows by email.
 * Claiming a legacy record requires explicit verification (OTP, verified
 * booking or manual review) in `customer-identity.ts`.
 */
export async function linkCustomerForVerifiedUser(
  userId: string,
): Promise<{ id: string } | null> {
  return prisma.$transaction(async (tx) => {
    const verified = await verifyCustomerIdentityInTransaction(tx, {
      userId,
      method: "registration",
      evidence: "email_verified",
    });
    return verified ? { id: verified.customerId } : null;
  });
}
