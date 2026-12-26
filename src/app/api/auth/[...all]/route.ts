import { toNextJsHandler } from "better-auth/next-js";

import {
  assertDemoDatabaseIsolation,
  DEMO_BLOCKED_AUTH_PATHS,
  isDemoMode,
} from "../../../../lib/demo";
import { getAuth } from "../../../../lib/auth";
import { extractClientIp } from "../../../../lib/client-ip";
import {
  auditSecurityFailure,
  getCurrentAuthSession,
} from "../../../../lib/auth-security";
import {
  checkLoginBackoff,
  clearLoginFailures,
  normalizeLoginEmail,
  recordLoginFailure,
} from "../../../../lib/login-rate-limit";

const ALWAYS_BLOCKED_MFA_PATHS = new Set([
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
]);

const CHALLENGE_VERIFY_PATHS = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
]);

function authPath(request: Request): string {
  const pathname = new URL(request.url).pathname;
  const marker = "/api/auth";
  const index = pathname.indexOf(marker);
  if (index < 0) return pathname;
  return pathname.slice(index + marker.length) || "/";
}

function cookieNamesForSuffix(cookieHeader: string, suffix: string): string[] {
  const names: string[] = [];
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const name = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();
    if (!name || !value) continue;
    if (name === suffix || name.endsWith(`.${suffix}`) || name.endsWith(`_${suffix}`)) {
      names.push(name);
    }
  }
  return names;
}

function shouldBlockDirectMfa(
  path: string,
  method: string,
  cookieHeader: string,
): boolean {
  if (method === "GET" || method === "HEAD") return false;
  if (ALWAYS_BLOCKED_MFA_PATHS.has(path)) return true;
  if (CHALLENGE_VERIFY_PATHS.has(path)) {
    const hasSession = cookieNamesForSuffix(cookieHeader, "session_token").length > 0;
    const hasChallenge = cookieNamesForSuffix(cookieHeader, "two_factor").length > 0;
    return hasSession || !hasChallenge;
  }
  return false;
}

function isPublicAuthPath(path: string): boolean {
  return (
    path.startsWith("/sign-in/") ||
    path.startsWith("/sign-up/") ||
    path.startsWith("/callback/") ||
    path === "/request-password-reset" ||
    path === "/reset-password" ||
    path === "/send-verification-email" ||
    path === "/verify-email" ||
    path === "/error" ||
    path === "/ok" ||
    path === "/sign-out" ||
    path === "/two-factor/verify-totp" ||
    path === "/two-factor/verify-backup-code" ||
    path === "/two-factor/verify-otp"
  );
}

function expiredSessionResponse(
  path: string,
  cookieHeader: string,
): Response {
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set("cache-control", "no-store");
  for (const name of cookieNamesForSuffix(cookieHeader, "session_token")) {
    headers.append(
      "set-cookie",
      `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${
        name.startsWith("__Secure-") ? "; Secure" : ""
      }`,
    );
  }
  if (path === "/get-session") {
    return Response.json(null, { status: 200, headers });
  }
  return Response.json(
    {
      message:
        "Tu sesión no es válida o ha caducado. Vuelve a iniciar sesión.",
    },
    { status: 401, headers },
  );
}

async function authHandler(request: Request): Promise<Response> {
  const path = authPath(request);
  const method = request.method.toUpperCase();
  const cookieHeader = request.headers.get("cookie") ?? "";

  // Las mutaciones MFA solo pueden ejecutarse desde Server Actions con
  // `auth.api` (o helper de dominio) para no saltar auditoría/step-up.
  if (shouldBlockDirectMfa(path, method, cookieHeader)) {
    let userId: string | null = null;
    if (cookieNamesForSuffix(cookieHeader, "session_token").length > 0) {
      try {
        const session = await getCurrentAuthSession(new Headers(request.headers));
        userId = session?.user?.id ?? null;
      } catch {
        userId = null;
      }
    }
    await auditSecurityFailure({
      userId,
      entityType: "AuthEndpoint",
      entityId: path,
      reason: `Intento bloqueado de acceso directo al endpoint MFA ${path}`,
      scope: "mfa_http_blocked",
      method,
    });
    return Response.json(
      { message: "Esta operación de seguridad solo está disponible desde el panel." },
      { status: 403 },
    );
  }

  if (isDemoMode()) {
    try {
      assertDemoDatabaseIsolation();
    } catch {
      return Response.json(
        { message: "La demo no está disponible temporalmente." },
        { status: 503 },
      );
    }
    const pathname = new URL(request.url).pathname;
    if (DEMO_BLOCKED_AUTH_PATHS.some((blocked) => pathname.endsWith(blocked))) {
      return Response.json(
        { message: "Esta acción está desactivada en la demo pública." },
        { status: 403 },
      );
    }
  }

  const isSignInEmail = path === "/sign-in/email" && method === "POST";
  let signInEmail = "";
  let clientIpAddress = "local";
  if (isSignInEmail) {
    clientIpAddress = extractClientIp(request.headers, process.env);
    try {
      const body = (await request.clone().json()) as { email?: unknown };
      if (typeof body.email === "string") {
        signInEmail = normalizeLoginEmail(body.email);
      }
    } catch {
      signInEmail = "";
    }
    if (signInEmail) {
      const backoff = await checkLoginBackoff(signInEmail, clientIpAddress);
      if (backoff.blocked) {
        return Response.json(
          {
            message:
              "Demasiados intentos fallidos. Espera antes de volver a intentarlo.",
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(backoff.retryAfterSeconds),
              "Cache-Control": "no-store",
            },
          },
        );
      }
    }
  }

  // Límite absoluto de sesión también en HTTP (get-session y mutaciones auth).
  const sessionCookiePresent =
    cookieNamesForSuffix(cookieHeader, "session_token").length > 0;
  if (sessionCookiePresent && !isPublicAuthPath(path)) {
    const current = await getCurrentAuthSession(new Headers(request.headers));
    if (!current?.session) {
      return expiredSessionResponse(path, cookieHeader);
    }
  }

  const response = await getAuth().handler(request);

  if (isSignInEmail && signInEmail) {
    if (response.status >= 200 && response.status < 300) {
      await clearLoginFailures(signInEmail, clientIpAddress).catch(() => undefined);
    } else if (
      response.status === 400 ||
      response.status === 401 ||
      response.status === 403
    ) {
      await recordLoginFailure(signInEmail, clientIpAddress).catch(() => undefined);
    }
  }

  if (CHALLENGE_VERIFY_PATHS.has(path) && response.status >= 400) {
    await auditSecurityFailure({
      entityType: "AuthEndpoint",
      entityId: path,
      reason: "Fallo de verificación 2FA en inicio de sesión",
      scope: "mfa_login_verify_failed",
      method: path.endsWith("verify-backup-code") ? "backup_code" : "totp",
    });
  }

  return response;
}

const handler = toNextJsHandler(authHandler);

export const { GET, POST } = handler;
