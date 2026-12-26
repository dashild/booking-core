import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";

import { getProxyConfig } from "./client-ip";
import { linkCustomerForVerifiedUser } from "../domain/customer-accounts";
import {
  applySessionCreationPolicy,
  enforceAbsoluteSessionLifetime,
} from "../domain/auth-security";
import {
  sendPasswordResetMessage,
  sendVerificationEmailMessage,
  withCustomerVerificationCallback,
} from "./account-emails";
import { prisma } from "./prisma";
import { consumeRateLimit } from "./rate-limit-store";

/**
 * Better Auth with the app's Prisma client.
 *
 * Auth models live in prisma/schema.prisma. Keep BETTER_AUTH_SECRET out of
 * version control; see .env.example.
 *
 * Endpoint sign-up stays disabled: customer registration is a server action
 * gated by BusinessSettings.publicRegistration, so the public auth endpoint
 * cannot create users when registration is closed.
 */
function trustedOrigins(): string[] {
  return [
    process.env.BETTER_AUTH_URL,
    ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(","),
  ]
    .map((origin) => origin?.trim())
    .filter((origin): origin is string => Boolean(origin));
}

/**
 * Better Auth también usa el almacén compartido de PostgreSQL para su rate
 * limit (en vez de memoria por instancia). El claim/ventana es atómico.
 */
const authRateLimitStorage = {
  async consume(key: string, rule: { window: number; max: number }) {
    const result = await consumeRateLimit(
      `auth:${key}`,
      "better-auth",
      rule.max,
      rule.window * 1000,
    );
    return {
      allowed: result.allowed,
      retryAfter: result.allowed
        ? null
        : Math.max(1, Math.ceil((result.retryAfterMs ?? rule.window * 1000) / 1000)),
    };
  },
};

function passkeyRpId(): string {
  const configured = process.env.PASSKEY_RP_ID?.trim();
  if (configured) return configured;
  try {
    return new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").hostname;
  } catch {
    return "localhost";
  }
}

function passkeyOriginOption(): string | string[] | undefined {
  const raw = process.env.PASSKEY_ORIGIN?.trim();
  if (!raw) {
    // En dev/tests sin BETTER_AUTH_URL explícito, Better Auth tampoco tiene
    // baseURL: fijamos el origen local coherente con rpID para que la
    // ceremonia WebAuthn pueda validarse; en producción se configura la URL.
    try {
      return new URL(
        process.env.BETTER_AUTH_URL?.trim() || "http://localhost:3000",
      ).origin;
    } catch {
      return undefined;
    }
  }
  const origins: string[] = [];
  for (const entry of raw.split(",")) {
    const value = entry.trim();
    if (!value) continue;
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error("PASSKEY_ORIGIN contiene una URL no válida.");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("PASSKEY_ORIGIN solo admite orígenes http o https.");
    }
    origins.push(url.origin);
  }
  const unique = [...new Set(origins)];
  if (unique.length === 0) return undefined;
  return unique.length === 1 ? unique[0] : unique;
}

function authIpAddressConfig() {
  const config = getProxyConfig(process.env);
  if (config.mode === "netlify") {
    return { ipAddressHeaders: ["x-nf-client-connection-ip"] };
  }
  if (config.mode === "cloudflare") {
    return { ipAddressHeaders: ["cf-connecting-ip"] };
  }
  if (config.mode === "proxy") {
    // Sin TRUSTED_PROXY_IPS explícitos no se confía en cabeceras del proxy.
    if (config.trustedProxies.length === 0) return { ipAddressHeaders: [] };
    return {
      ipAddressHeaders: ["x-forwarded-for"],
      trustedProxies: config.trustedProxies,
    };
  }
  // Sin proxy confiable no se acepta ninguna cabecera de IP del cliente.
  return { ipAddressHeaders: [] };
}

function hookContextPath(context: unknown): string | null {
  if (!context || typeof context !== "object") return null;
  const candidate = context as {
    path?: unknown;
    context?: { path?: unknown };
  };
  if (typeof candidate.path === "string") return candidate.path;
  if (typeof candidate.context?.path === "string") return candidate.context.path;
  return null;
}

async function isPendingTwoFactorSignIn(
  userId: string,
  context: unknown,
): Promise<boolean> {
  const path = hookContextPath(context);
  if (!path || !path.startsWith("/sign-in")) return false;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  return user?.twoFactorEnabled === true;
}

function createAuth() {
  const auth = betterAuth({
    database: prismaAdapter(prisma, {
      provider: "postgresql",
    }),
    appName: "Booking Core",
    trustedOrigins: trustedOrigins(),
    advanced: {
      ipAddress: authIpAddressConfig(),
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customStorage: authRateLimitStorage,
      customRules: {
        "/sign-in/email": { window: 60, max: 20 },
        "/request-password-reset": { window: 900, max: 5 },
        "/send-verification-email": { window: 900, max: 5 },
        "/reset-password": { window: 900, max: 10 },
        "/change-password": { window: 900, max: 5 },
        "/change-email": { window: 900, max: 5 },
        "/sign-out": { window: 60, max: 20 },
        "/two-factor/verify-totp": { window: 60, max: 15 },
        "/two-factor/verify-backup-code": { window: 60, max: 15 },
        "/two-factor/*": { window: 60, max: 5 },
      },
    },
    /**
     * Base estática de sesión. La política dinámica de `BusinessSettings`
     * (stepUpMinutes/sessionMaxAgeDays/maxConcurrentSessions) se aplica en el
     * hook de creación y con los helpers de `domain/auth-security` usando
     * `Session.lastActiveAt`; Better Auth solo admite `freshAge` estático.
     */
    session: {
      expiresIn: 7 * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
      freshAge: 15 * 60,
    },
    databaseHooks: {
      session: {
        create: {
          after: async (session, context) => {
            try {
              // En login con MFA activa, Better Auth crea una sesión temporal
              // y la elimina al exigir el segundo factor. No debe recortar
              // sesiones reales del usuario antes de superar el 2FA.
              if (await isPendingTwoFactorSignIn(session.userId, context)) {
                return;
              }
              await applySessionCreationPolicy({
                userId: session.userId,
                sessionId: session.id,
              });
            } catch (error) {
              // Fail-closed: si no se pudo aplicar la política, no se deja la
              // sesión creada sin límite.
              try {
                await prisma.session.deleteMany({
                  where: { id: session.id, userId: session.userId },
                });
              } catch {
                // Se propaga el error original.
              }
              console.error("No se pudo aplicar la política de sesiones", {
                userId: session.userId,
                error: error instanceof Error ? error.message : String(error),
              });
              throw error;
            }
          },
        },
        update: {
          after: async (session) => {
            try {
              await enforceAbsoluteSessionLifetime({
                sessionId: session.id,
                userId: session.userId,
              });
            } catch (error) {
              try {
                await prisma.session.deleteMany({
                  where: { id: session.id, userId: session.userId },
                });
              } catch {
                // Se propaga el error original.
              }
              console.error("No se pudo validar la duración absoluta de sesión", {
                userId: session.userId,
                error: error instanceof Error ? error.message : String(error),
              });
              throw error;
            }
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      disableSignUp: true,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendPasswordResetMessage(
          { email: user.email, name: user.name },
          url,
        );
      },
    },
    emailVerification: {
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendVerificationEmailMessage(
          { email: user.email, name: user.name },
          withCustomerVerificationCallback(url),
        );
      },
      afterEmailVerification: async (user) => {
        try {
          await linkCustomerForVerifiedUser(user.id);
        } catch (error) {
          console.error("No se pudo vincular el cliente tras verificar el correo", {
            userId: user.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      },
    },
    plugins: [
      // MFA opcional TOTP con códigos de recuperación cifrados por el plugin.
      // No se usa el plugin admin: `User.role` sigue siendo la autoridad RBAC.
      twoFactor({
        issuer: "Booking Core",
        backupCodeOptions: {
          storeBackupCodes: "encrypted",
        },
      }),
      passkey({
        rpID: passkeyRpId(),
        rpName: "Booking Core",
        origin: passkeyOriginOption(),
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "preferred",
        },
      }),
      nextCookies(),
    ],
  });

  // Límite absoluto real desde Session.createdAt: los refrescos deslizantes
  // de Better Auth alargan expiresAt, pero getSession debe rechazar/eliminar
  // cualquier sesión que haya superado sessionMaxAgeDays (también si su
  // createdAt se retrasa o se simula el paso del tiempo).
  const api = auth.api as unknown as {
    getSession: (input: unknown) => Promise<{
      session?: { id?: string };
      user?: { id?: string };
    } | null>;
  };
  const originalGetSession = api.getSession.bind(api);
  api.getSession = async (input: unknown) => {
    const session = await originalGetSession(input);
    if (!session?.session?.id || !session.user?.id) return session;
    const policy = await enforceAbsoluteSessionLifetime({
      sessionId: session.session.id,
      userId: session.user.id,
    });
    return policy.valid ? session : null;
  };

  return auth;
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  return (auth ??= createAuth());
}
