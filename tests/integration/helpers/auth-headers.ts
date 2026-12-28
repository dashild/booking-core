import { randomUUID } from "node:crypto";

import { hashPassword } from "better-auth/crypto";

import { getAuth } from "../../../src/lib/auth";
import { prisma } from "../../../src/lib/prisma";

const TEST_PASSWORD = "Clave-Segura-2026!";

function authBaseUrl(): string {
  return (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

function cookieFromResponse(response: Response): string {
  const headersWithGetSetCookie = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const values =
    typeof headersWithGetSetCookie.getSetCookie === "function"
      ? headersWithGetSetCookie.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""];
  return values
    .map((value) => value.split(";")[0]?.trim() ?? "")
    .filter(Boolean)
    .join("; ");
}

async function ensureCredentialAccount(userId: string): Promise<void> {
  const account = await prisma.account.findFirst({
    where: { userId, providerId: "credential" },
    select: { id: true, password: true },
  });
  if (account?.password) return;
  const hash = await hashPassword(TEST_PASSWORD);
  if (account) {
    await prisma.account.update({
      where: { id: account.id },
      data: { password: hash },
    });
    return;
  }
  await prisma.account.create({
    data: {
      id: randomUUID(),
      accountId: userId,
      providerId: "credential",
      userId,
      password: hash,
    },
  });
}

/**
 * Crea (si falta) una cuenta de contraseña de prueba e inicia sesión con Better
 * Auth para obtener cabeceras reales con cookie firmada. Solo para pruebas.
 */
export async function freshAuthHeaders(user: {
  id: string;
  email: string;
}): Promise<Headers> {
  await ensureCredentialAccount(user.id);
  const base = authBaseUrl();
  const response = await getAuth().handler(
    new Request(`${base}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: base,
      },
      body: JSON.stringify({ email: user.email, password: TEST_PASSWORD }),
    }),
  );
  if (!response.ok) {
    throw new Error(`No se pudo iniciar sesión de prueba (${response.status}).`);
  }
  const cookie = cookieFromResponse(response);
  if (!cookie) throw new Error("Better Auth no devolvió cookie de sesión.");
  return new Headers({ cookie });
}

export async function makeAuthSessionStale(
  headers: Headers,
  minutesAgo = 60,
): Promise<void> {
  const current = await getAuth().api.getSession({ headers });
  if (!current?.session?.id) throw new Error("Sesión de prueba no encontrada.");
  await prisma.session.update({
    where: { id: current.session.id },
    data: { lastActiveAt: new Date(Date.now() - minutesAgo * 60_000) },
  });
}
