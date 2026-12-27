import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Lógica compartida de creación del propietario (owner).
 *
 * La usan `scripts/create-owner.ts` y la CLI operativa (`pnpm ops:bootstrap`).
 * La transacción toma un advisory lock para serializar intentos concurrentes
 * con correos distintos y nunca imprime credenciales.
 */
export const ownerCredentialsSchema = z.object({
  OWNER_NAME: z.string().trim().min(1).max(120),
  OWNER_EMAIL: z.string().trim().toLowerCase().email(),
  OWNER_PASSWORD: z.string().min(12).max(128),
});

export const OWNER_CREDENTIALS_MESSAGE =
  "Define OWNER_NAME, OWNER_EMAIL y OWNER_PASSWORD (12 a 128 caracteres).";

export interface OwnerCredentials {
  name: string;
  email: string;
  password: string;
}

export class OwnerAlreadyExistsError extends Error {
  constructor() {
    super("Ya existe un propietario.");
    this.name = "OwnerAlreadyExistsError";
  }
}

export type ParseOwnerCredentialsResult =
  | { ok: true; credentials: OwnerCredentials }
  | { ok: false; missing: string[]; message: string };

export function parseOwnerCredentials(
  env: Record<string, string | undefined>,
): ParseOwnerCredentialsResult {
  const parsed = ownerCredentialsSchema.safeParse({
    OWNER_NAME: env.OWNER_NAME,
    OWNER_EMAIL: env.OWNER_EMAIL,
    OWNER_PASSWORD: env.OWNER_PASSWORD,
  });
  if (!parsed.success) {
    const missing = [
      ...new Set(
        parsed.error.issues
          .map((issue) => issue.path[0])
          .filter((key): key is string => typeof key === "string" && key.length > 0),
      ),
    ];
    return {
      ok: false,
      missing,
      message: OWNER_CREDENTIALS_MESSAGE,
    };
  }
  return {
    ok: true,
    credentials: {
      name: parsed.data.OWNER_NAME,
      email: parsed.data.OWNER_EMAIL,
      password: parsed.data.OWNER_PASSWORD,
    },
  };
}

type OwnerDbClient = Prisma.TransactionClient | PrismaClient;

export async function hasOwner(client: OwnerDbClient): Promise<boolean> {
  const existing = await client.user.findFirst({
    where: { role: "owner" },
    select: { id: true },
  });
  return Boolean(existing);
}

export async function createOwner(
  client: PrismaClient,
  credentials: OwnerCredentials,
): Promise<{ id: string }> {
  const password = await hashPassword(credentials.password);
  return client.$transaction(async (tx) => {
    // Serialize bootstrap attempts, including attempts with different emails.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(917051)`;
    if (await hasOwner(tx)) {
      throw new OwnerAlreadyExistsError();
    }

    const firstName = credentials.name.trim().split(/\s+/)[0] || "Administrador";
    const lastName =
      credentials.name.trim().split(/\s+/).slice(1).join(" ") || "Equipo";

    const userId = randomUUID();
    await tx.user.create({
      data: {
        id: userId,
        name: credentials.name,
        email: credentials.email,
        emailVerified: true,
        role: "owner",
        staff: {
          create: {
            firstName,
            lastName,
            email: credentials.email,
            specialty: "Administración",
            panelRole: "owner",
            active: true,
            publiclyBookable: false,
          },
        },
        accounts: {
          create: {
            id: randomUUID(),
            providerId: "credential",
            accountId: userId,
            password,
          },
        },
      },
    });
    return { id: userId };
  });
}
