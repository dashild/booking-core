import { prisma } from "../lib/prisma";

/**
 * Links a verified customer account to an existing unlinked Customer row only
 * when exactly one active Customer has the same email. Never links by phone.
 */
export async function linkCustomerForVerifiedUser(
  userId: string,
): Promise<{ id: string } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      emailVerified: true,
      role: true,
      customer: { select: { id: true } },
    },
  });
  if (!user || user.role !== "customer" || !user.emailVerified) return null;
  if (user.customer) return user.customer;

  const email = user.email.trim().toLowerCase();
  if (!email) return null;

  const matches = await prisma.customer.findMany({
    where: {
      email: { equals: email, mode: "insensitive" },
      userId: null,
      active: true,
    },
    select: { id: true },
    take: 2,
  });
  if (matches.length !== 1) return null;

  const linked = await prisma.customer.updateMany({
    where: { id: matches[0].id, userId: null },
    data: { userId: user.id },
  });
  if (linked.count === 1) return { id: matches[0].id };

  return prisma.customer.findUnique({
    where: { userId: user.id },
    select: { id: true },
  });
}
