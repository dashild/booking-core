import { hashPassword } from "better-auth/crypto";
import { config } from "dotenv";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../src/lib/prisma";

config({ path: ".env.development.local", quiet: true });

const ownerCredentials = z.object({
  OWNER_NAME: z.string().trim().min(1).max(120),
  OWNER_EMAIL: z.string().trim().toLowerCase().email(),
  OWNER_PASSWORD: z.string().min(12).max(128),
});

async function main() {
  const credentials = ownerCredentials.safeParse(process.env);
  if (!credentials.success) {
    throw new Error("Define OWNER_NAME, OWNER_EMAIL y OWNER_PASSWORD (12 a 128 caracteres).");
  }
  const { OWNER_NAME, OWNER_EMAIL, OWNER_PASSWORD } = credentials.data;
  const password = await hashPassword(OWNER_PASSWORD);

  await prisma.$transaction(async (tx) => {
    // Serialize bootstrap attempts, including attempts with different emails.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(917051)`;
    if (await tx.user.findFirst({ where: { role: "owner" }, select: { id: true } })) {
      throw new Error("Ya existe un propietario.");
    }

    const firstName = OWNER_NAME.trim().split(/\s+/)[0] || "Administrador";
    const lastName =
      OWNER_NAME.trim().split(/\s+/).slice(1).join(" ") || "Equipo";

    const userId = randomUUID();
    await tx.user.create({
      data: {
        id: userId,
        name: OWNER_NAME,
        email: OWNER_EMAIL,
        emailVerified: true,
        role: "owner",
        staff: {
          create: {
            firstName,
            lastName,
            email: OWNER_EMAIL,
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
  });
  console.info("Propietario creado.");
}

main()
  .catch((error: unknown) => {
    if (error instanceof Error && !("clientVersion" in error)) {
      console.error(error.message);
    } else {
      console.error("No se pudo crear el propietario en PostgreSQL.");
    }
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
