import type { Prisma, PrismaClient } from "@prisma/client";

type DbClient = Prisma.TransactionClient | PrismaClient;

/** Expiración perezosa de holds vencidos; nunca depende solo del scheduler. */
export async function expireExpiredHolds(
  db: DbClient,
  now: Date,
): Promise<number> {
  const result = await db.hold.updateMany({
    where: { status: "active", expiresAt: { lte: now } },
    data: { status: "expired" },
  });
  return result.count;
}
