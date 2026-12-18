import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";

import { sendEmail } from "./email";
import { prisma } from "./prisma";
import { nextCookies } from "better-auth/next-js";

/**
 * Better Auth with the app's Prisma client.
 *
 * Auth models live in prisma/schema.prisma. Keep BETTER_AUTH_SECRET out of
 * version control; see .env.example.
 *
 * The bootstrap CLI creates the first owner. Public sign-up stays disabled
 * until the verified customer registration flow is ready.
 */
function trustedOrigins(): string[] {
  return [
    process.env.BETTER_AUTH_URL,
    ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(","),
  ]
    .map((origin) => origin?.trim())
    .filter((origin): origin is string => Boolean(origin));
}

function createAuth() {
  return betterAuth({
    database: prismaAdapter(prisma, {
      provider: "postgresql",
    }),
    appName: "Booking Core",
    trustedOrigins: trustedOrigins(),
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      disableSignUp: true,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: "Restablece tu contraseña",
          text: "Abre este enlace para restablecer tu contraseña: " + url,
        });
      },
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: "Verifica tu correo",
          text: "Abre este enlace para verificar tu correo: " + url,
        });
      },
    },
    plugins: [nextCookies()],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  return (auth ??= createAuth());
}
