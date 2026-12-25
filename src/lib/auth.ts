import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";

import { getProxyConfig } from "./client-ip";
import { linkCustomerForVerifiedUser } from "../domain/customer-accounts";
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

function authIpAddressConfig() {
  const config = getProxyConfig(process.env);
  if (config.mode === "netlify") {
    return { ipAddressHeaders: ["x-nf-client-connection-ip"] };
  }
  if (config.mode === "cloudflare") {
    return { ipAddressHeaders: ["cf-connecting-ip"] };
  }
  if (config.mode === "proxy") {
    return {
      ipAddressHeaders:
        config.trustedProxies.length > 0 ? ["x-forwarded-for"] : ["x-real-ip"],
      ...(config.trustedProxies.length > 0
        ? { trustedProxies: config.trustedProxies }
        : {}),
    };
  }
  // Sin proxy confiable no se acepta ninguna cabecera de IP del cliente.
  return { ipAddressHeaders: [] };
}

function createAuth() {
  return betterAuth({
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
    plugins: [nextCookies()],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  return (auth ??= createAuth());
}
