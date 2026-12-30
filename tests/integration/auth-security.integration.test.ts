import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test from "node:test";

import { hashPassword, symmetricDecrypt } from "better-auth/crypto";

import {
  applySessionCreationPolicy,
  enforceSessionLimit,
  listOwnSessions,
  listUserSessionsAsAdmin,
  markStepUp,
  revokeAllOwnSessions,
  revokeOtherOwnSessions,
  revokeOwnSession,
  revokeUserSessionsAsAdmin,
} from "../../src/domain/auth-security";
import { AUDIT_EVENT_TYPES } from "../../src/domain/audit";
import {
  ALL_PERMISSIONS,
  PermissionDeniedError,
  RbacError,
  assignUserRole,
  createCustomRole,
  loadAuthorization,
  setUserPermissionException,
  updateCustomRolePermissions,
} from "../../src/domain/rbac";
import { saveStaffBeforeSave } from "../../src/dashild/hooks";
import { customerAccountActions } from "../../src/dashild/actions/customer-accounts";
import { customerCsvActions } from "../../src/dashild/actions/customer-csv";
import { customerResource } from "../../src/dashild/resources/customer";
import { staffResource } from "../../src/dashild/resources/staff";
import { MfaEnrollmentRequiredError, StepUpRequiredError } from "../../src/domain/auth-security";
import {
  assertPanelActionSecurity,
  assertSecurityPolicyChangeAllowed,
  assertStepUpFromHeaders,
  disableMfaTotp,
  isMfaEnrollmentPending,
  requireFreshStepUpFromRequest,
  startMfaTotpSetup,
  verifyMfaTotpSetup,
  verifyStepUpPassword,
} from "../../src/lib/auth-security";
import { getAuth } from "../../src/lib/auth";
import {
  checkLoginBackoff,
  clearLoginFailures,
  recordLoginFailure,
} from "../../src/lib/login-rate-limit";
import {
  currentTotpForUser,
  hashRecoveryCode,
  normalizeRecoveryCode,
  replaceRecoveryCodes,
} from "../../src/lib/recovery-codes";
import { prisma } from "../../src/lib/prisma";
import { rateLimitKey } from "../../src/lib/rate-limit-store";
import { GET as authGet, POST as authPost } from "../../src/app/api/auth/[...all]/route";
import {
  freshAuthHeaders,
  makeAuthSessionStale,
} from "./helpers/auth-headers";

const PASSWORD = "Clave-Segura-2026!";

interface TestUser {
  id: string;
  email: string;
  password?: string;
}

const createdUserIds: string[] = [];
const createdRoleKeys: string[] = [];
const createdStaffIds: string[] = [];
const stepUpRateLimitUserIds: string[] = [];

async function createUser(
  role: string,
  options: { password?: string; twoFactorEnabled?: boolean } = {},
): Promise<TestUser> {
  const id = randomUUID();
  const email = `auth-sec-${role}-${randomUUID().slice(0, 10)}@example.test`;
  await prisma.user.create({
    data: {
      id,
      name: `Auth ${role}`,
      email,
      emailVerified: true,
      role,
      twoFactorEnabled: options.twoFactorEnabled ?? false,
    },
  });
  createdUserIds.push(id);
  if (options.password) {
    const hash = await hashPassword(options.password);
    await prisma.account.create({
      data: {
        id: randomUUID(),
        accountId: id,
        providerId: "credential",
        userId: id,
        password: hash,
      },
    });
  }
  return { id, email, password: options.password };
}

async function createSession(
  userId: string,
  options: {
    token?: string;
    createdAt?: Date;
    expiresAt?: Date;
    lastActiveAt?: Date | null;
    ipAddress?: string;
    userAgent?: string;
  } = {},
) {
  const token = options.token ?? `session-token-${randomUUID()}`;
  const session = await prisma.session.create({
    data: {
      id: randomUUID(),
      token,
      userId,
      createdAt: options.createdAt ?? new Date(),
      expiresAt: options.expiresAt ?? new Date(Date.now() + 86_400_000),
      lastActiveAt: options.lastActiveAt ?? null,
      ipAddress: options.ipAddress ?? "203.0.113.10",
      userAgent: options.userAgent ?? "Test Agent",
    },
    select: { id: true, token: true },
  });
  return session;
}

async function cleanupUsers() {
  if (createdStaffIds.length > 0) {
    await prisma.staff.deleteMany({ where: { id: { in: createdStaffIds } } });
  }
  if (createdUserIds.length > 0) {
    await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.account.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.twoFactor.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.userPermission.deleteMany({
      where: { userId: { in: createdUserIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  if (createdRoleKeys.length > 0) {
    await prisma.rolePermission.deleteMany({
      where: { roleKey: { in: createdRoleKeys } },
    });
    await prisma.role.deleteMany({ where: { key: { in: createdRoleKeys } } });
  }
  for (const userId of stepUpRateLimitUserIds) {
    await prisma.rateLimitEvent.deleteMany({
      where: {
        key: {
          in: [
            rateLimitKey(`step-up:${userId}`, "security-step-up"),
          ],
        },
      },
    });
  }
  // Evita que pruebas repetidas agoten el bucket compartido de Better Auth.
  const authPaths = [
    "/sign-in/email",
    "/sign-out",
    "/two-factor/verify-totp",
    "/two-factor/verify-backup-code",
    "/get-session",
  ];
  // Bun test define NODE_ENV=test y Better Auth cae a 127.0.0.1; Node no.
  const authIps = ["no-trusted-ip", "127.0.0.1"];
  await prisma.rateLimitEvent.deleteMany({
    where: {
      key: {
        in: authIps.flatMap((ip) =>
          authPaths.map((path) =>
            rateLimitKey(`auth:${ip}|${path}`, "better-auth"),
          ),
        ),
      },
    },
  });
  createdUserIds.length = 0;
  createdRoleKeys.length = 0;
  createdStaffIds.length = 0;
  stepUpRateLimitUserIds.length = 0;
}

async function withPolicy(
  patch: {
    requireMfa?: boolean;
    stepUpMinutes?: number;
    maxConcurrentSessions?: number;
    sessionMaxAgeDays?: number;
  },
  run: () => Promise<void>,
) {
  const previous = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      requireMfa: true,
      stepUpMinutes: true,
      maxConcurrentSessions: true,
      sessionMaxAgeDays: true,
    },
  });
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: patch,
    create: {
      id: 1,
      name: "Auth security test",
      ...patch,
    },
  });
  try {
    await run();
  } finally {
    if (previous) {
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: previous,
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
}

function base32Decode(value: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let buffer = 0;
  let bits = 0;
  const out: number[] = [];
  for (const char of value.toUpperCase()) {
    if (char === "=") break;
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("Carácter base32 no válido");
    buffer = (buffer << 5) | index;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

function totpFromUriSecret(secretBase32: string, now = Date.now()): string {
  const key = base32Decode(secretBase32);
  const counter = BigInt(Math.floor(now / 30_000));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(counter);
  const digest = createHmac("sha1", key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code =
    (((digest[offset] & 0x7f) << 24) |
      (digest[offset + 1] << 16) |
      (digest[offset + 2] << 8) |
      digest[offset + 3]) %
    1_000_000;
  return String(code).padStart(6, "0");
}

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

async function signInThroughHandler(email: string, password: string) {
  const base = authBaseUrl();
  const response = await getAuth().handler(
    new Request(`${base}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: base,
      },
      body: JSON.stringify({ email, password }),
    }),
  );
  const body = (await response.json()) as {
    twoFactorRedirect?: boolean;
    token?: string;
  };
  return {
    status: response.status,
    body,
    cookie: cookieFromResponse(response),
  };
}

async function verifyTotpThroughHandler(cookie: string, code: string) {
  const base = authBaseUrl();
  const response = await getAuth().handler(
    new Request(`${base}/api/auth/two-factor/verify-totp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: base,
        cookie,
      },
      body: JSON.stringify({ code }),
    }),
  );
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body, cookie: cookieFromResponse(response) };
}

test.afterEach(async () => {
  await cleanupUsers();
});

test("auth-security: lista sin tokens, markStepUp y revocación propia auditada", async () => {
  const user = await createUser("staff");
  const other = await createUser("staff");
  const s1 = await createSession(user.id, { userAgent: "Navegador A" });
  const s2 = await createSession(user.id, { userAgent: "Navegador B" });
  const s3 = await createSession(user.id, { userAgent: "Navegador C" });

  const sessions = await listOwnSessions(user.id, s1.id);
  assert.equal(sessions.length, 3);
  assert.equal(sessions.find((session) => session.id === s1.id)?.current, true);
  assert.equal(sessions.find((session) => session.id === s2.id)?.current, false);
  const serialized = JSON.stringify(sessions);
  assert.equal(serialized.includes("token"), false);
  assert.equal(serialized.includes(s1.token), false);
  assert.equal(serialized.includes(s2.token), false);
  assert.equal(serialized.includes(s3.token), false);
  for (const session of sessions) {
    assert.equal("token" in session, false);
    assert.ok(session.id);
    assert.ok(session.createdAt instanceof Date);
    assert.ok(session.expiresAt instanceof Date);
    assert.ok("lastActiveAt" in session);
    assert.ok("ipAddress" in session);
    assert.ok("userAgent" in session);
    assert.equal(typeof session.current, "boolean");
  }

  const now = new Date();
  assert.equal(await markStepUp(user.id, s1.id, now), true);
  assert.equal(await markStepUp(other.id, s1.id, now), false);
  const updated = await prisma.session.findUniqueOrThrow({
    where: { id: s1.id },
    select: { lastActiveAt: true },
  });
  assert.equal(updated.lastActiveAt?.getTime(), now.getTime());

  // No se puede revocar una sesión de otro usuario por id.
  assert.deepEqual(
    await revokeOwnSession({ userId: other.id, sessionId: s2.id }),
    { revoked: false },
  );
  assert.equal(
    await prisma.session.count({ where: { id: s2.id } }),
    1,
  );

  assert.deepEqual(
    await revokeOwnSession({
      userId: user.id,
      sessionId: s2.id,
      reason: "Prueba de revocación",
      now,
    }),
    { revoked: true },
  );
  assert.equal(await prisma.session.count({ where: { id: s2.id } }), 0);
  const singleAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securitySessionRevoked,
      entityId: s2.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(singleAudit.actorUserId, user.id);
  assert.equal(JSON.stringify(singleAudit).includes(s2.token), false);
  assert.equal(
    (singleAudit.newValues as Record<string, unknown>).sessionId,
    s2.id,
  );

  const others = await revokeOtherOwnSessions({
    userId: user.id,
    currentSessionId: s1.id,
    reason: "Cerrar las demás",
    now,
  });
  assert.equal(others.revoked, 1);
  assert.equal(await prisma.session.count({ where: { userId: user.id } }), 1);
  const otherAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityId: user.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    (otherAudit.newValues as Record<string, unknown>).sessionCount,
    1,
  );
  assert.equal(
    (otherAudit.newValues as Record<string, unknown>).scope,
    "others",
  );
  assert.equal(JSON.stringify(otherAudit).includes("session-token-"), false);

  await createSession(user.id);
  const later = new Date(now.getTime() + 1000);
  const all = await revokeAllOwnSessions({
    userId: user.id,
    reason: "Cerrar todas",
    now: later,
  });
  assert.equal(all.revoked, 2);
  assert.equal(await prisma.session.count({ where: { userId: user.id } }), 0);
  const allAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityId: user.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal((allAudit.newValues as Record<string, unknown>).scope, "all");
  assert.equal(JSON.stringify(allAudit).includes("session-token-"), false);
});

test("auth-security: límite de sesiones concurrentes y duración máxima al crear", async () => {
  await withPolicy(
    { maxConcurrentSessions: 2, sessionMaxAgeDays: 1, stepUpMinutes: 15 },
    async () => {
      const user = await createUser("staff");
      const now = new Date();
      const old1 = await createSession(user.id, {
        createdAt: new Date(now.getTime() - 4_000),
        expiresAt: new Date(now.getTime() + 30 * 86_400_000),
      });
      const old2 = await createSession(user.id, {
        createdAt: new Date(now.getTime() - 3_000),
      });
      const recent = await createSession(user.id, {
        createdAt: new Date(now.getTime() - 2_000),
      });
      const current = await createSession(user.id, {
        createdAt: new Date(now.getTime() - 1_000),
        expiresAt: new Date(now.getTime() + 30 * 86_400_000),
        lastActiveAt: null,
      });

      const result = await applySessionCreationPolicy({
        userId: user.id,
        sessionId: current.id,
        now,
      });
      assert.equal(result.revoked, 2);
      const remaining = await prisma.session.findMany({
        where: { userId: user.id, expiresAt: { gt: now } },
        select: { id: true },
      });
      assert.deepEqual(
        remaining.map((session) => session.id).sort(),
        [recent.id, current.id].sort(),
      );
      assert.equal(
        await prisma.session.count({
          where: { id: { in: [old1.id, old2.id] } },
        }),
        0,
      );
      const refreshed = await prisma.session.findUniqueOrThrow({
        where: { id: current.id },
        select: { lastActiveAt: true, expiresAt: true },
      });
      assert.equal(refreshed.lastActiveAt?.getTime(), now.getTime());
      assert.ok(
        refreshed.expiresAt.getTime() <= now.getTime() + 86_400_000 + 1000,
      );
      const audit = await prisma.auditEvent.findFirstOrThrow({
        where: {
          eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
          entityId: user.id,
        },
        orderBy: { createdAt: "desc" },
      });
      assert.equal(
        (audit.newValues as Record<string, unknown>).scope,
        "max_concurrent_sessions",
      );
      assert.equal(
        (audit.newValues as Record<string, unknown>).sessionCount,
        2,
      );
    },
  );
});

test("auth-security: límite conserva la sesión actual aunque sea antigua", async () => {
  await withPolicy({ maxConcurrentSessions: 2 }, async () => {
    const user = await createUser("staff");
    const now = new Date();
    const current = await createSession(user.id, {
      createdAt: new Date(now.getTime() - 5_000),
    });
    const middle = await createSession(user.id, {
      createdAt: new Date(now.getTime() - 3_000),
    });
    const newest = await createSession(user.id, {
      createdAt: new Date(now.getTime() - 1_000),
    });
    const result = await enforceSessionLimit({
      userId: user.id,
      currentSessionId: current.id,
      now,
    });
    assert.equal(result.revoked, 1);
    const remaining = await prisma.session.findMany({
      where: { userId: user.id },
      select: { id: true },
    });
    assert.deepEqual(
      remaining.map((session) => session.id).sort(),
      [current.id, newest.id].sort(),
    );
    assert.equal(
      await prisma.session.count({ where: { id: middle.id } }),
      0,
    );
  });
});

test("auth-security: revocación admin exige security.manage_sessions y audita alerta", async () => {
  const owner = await createUser("owner");
  const actor = await createUser("staff");
  const target = await createUser("receptionist");
  const s1 = await createSession(target.id);
  const s2 = await createSession(target.id);

  await assert.rejects(
    revokeUserSessionsAsAdmin({
      actorUserId: actor.id,
      targetUserId: target.id,
      reason: "No autorizado",
    }),
    (error: unknown) => error instanceof PermissionDeniedError,
  );
  assert.equal(await prisma.session.count({ where: { userId: target.id } }), 2);

  await assert.rejects(
    listUserSessionsAsAdmin({ actorUserId: actor.id, targetUserId: target.id }),
    (error: unknown) => error instanceof PermissionDeniedError,
  );
  const listed = await listUserSessionsAsAdmin({
    actorUserId: owner.id,
    targetUserId: target.id,
  });
  assert.equal(listed.length, 2);
  assert.equal(JSON.stringify(listed).includes(s1.token), false);
  assert.equal(JSON.stringify(listed).includes(s2.token), false);
  assert.ok(listed.every((session) => session.current === false));

  const now = new Date();
  const revoked = await revokeUserSessionsAsAdmin({
    actorUserId: owner.id,
    targetUserId: target.id,
    reason: "Actividad sospechosa",
    now,
  });
  assert.equal(revoked.revoked, 2);
  assert.equal(await prisma.session.count({ where: { userId: target.id } }), 0);

  const revokeAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityId: target.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal((revokeAudit.newValues as Record<string, unknown>).scope, "admin");
  assert.equal(
    (revokeAudit.newValues as Record<string, unknown>).sessionCount,
    2,
  );
  const alert = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityId: target.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(alert.actorUserId, owner.id);
  assert.equal(alert.reason, "Actividad sospechosa");
  assert.equal(JSON.stringify(alert).includes(s1.token), false);
  assert.equal(JSON.stringify(revokeAudit).includes(s1.token), false);
});

test("auth-security: MFA TOTP (enable/verify/disable), backup codes cifrados y step-up", async () => {
  await withPolicy({ stepUpMinutes: 15 }, async () => {
    const user = await createUser("owner", { password: PASSWORD });
    stepUpRateLimitUserIds.push(user.id);
    const signIn = await signInThroughHandler(user.email, PASSWORD);
    assert.equal(signIn.status, 200);
    assert.ok(signIn.cookie);
    const headers = new Headers({ cookie: signIn.cookie });
    const authSession = await getAuth().api.getSession({ headers });
    assert.ok(authSession?.session?.id);
    const sessionId = authSession.session.id;

    // Fuerza una sesión antigua para comprobar el marcado de step-up.
    const oldActive = new Date(Date.now() - 3_600_000);
    await prisma.session.update({
      where: { id: sessionId },
      data: { lastActiveAt: oldActive },
    });

    const wrong = await verifyStepUpPassword("incorrecta", headers);
    assert.equal(wrong.ok, false);
    if (!wrong.ok) assert.equal(wrong.code, "invalid_password");
    const unauthenticated = await verifyStepUpPassword(PASSWORD, new Headers());
    assert.equal(unauthenticated.ok, false);
    if (!unauthenticated.ok) assert.equal(unauthenticated.code, "unauthenticated");

    await assert.rejects(
      requireFreshStepUpFromRequest(headers),
      (error: unknown) => error instanceof StepUpRequiredError,
    );
    await assert.rejects(
      assertStepUpFromHeaders(headers),
      (error: unknown) => error instanceof StepUpRequiredError,
    );
    await assert.rejects(
      assertStepUpFromHeaders(new Headers()),
      (error: unknown) => error instanceof StepUpRequiredError,
    );

    const verified = await verifyStepUpPassword(PASSWORD, headers);
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.sessionId, sessionId);
      assert.equal(verified.userId, user.id);
    }
    const stepped = await prisma.session.findUniqueOrThrow({
      where: { id: sessionId },
      select: { lastActiveAt: true },
    });
    assert.ok((stepped.lastActiveAt?.getTime() ?? 0) > oldActive.getTime());
    const stepUpAudit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.securityStepUpVerified,
        entityId: sessionId,
      },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(stepUpAudit.actorUserId, user.id);
    assert.equal(JSON.stringify(stepUpAudit).includes(PASSWORD), false);
    await requireFreshStepUpFromRequest(headers);
    await assertStepUpFromHeaders(headers);

    const auth = getAuth();
    const started = await startMfaTotpSetup({
      headers,
      password: PASSWORD,
    });
    assert.equal(started.ok, true);
    if (!started.ok) return;
    assert.match(started.totpURI, /^otpauth:\/\/totp\//);
    assert.match(started.totpURI, /issuer=Booking\+Core/);
    assert.equal(started.backupCodes.length, 10);
    for (const code of started.backupCodes) {
      assert.match(code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
      assert.equal(normalizeRecoveryCode(code).length, 10);
    }
    const totpUrl = new URL(started.totpURI);
    const secretParam = totpUrl.searchParams.get("secret");
    assert.ok(secretParam);

    const stored = await prisma.twoFactor.findFirstOrThrow({
      where: { userId: user.id },
    });
    assert.equal(stored.verified, false);
    const decryptedPluginCodes = await symmetricDecrypt({
      key: process.env.BETTER_AUTH_SECRET ?? "better-auth-secret-12345678901234567890",
      data: stored.backupCodes,
    });
    assert.equal(decryptedPluginCodes, "[]");
    assert.equal(stored.secret.includes(secretParam!), false);
    const recoveryRows = await prisma.recoveryCode.findMany({
      where: { userId: user.id },
      select: { id: true, codeHash: true, usedAt: true },
    });
    assert.equal(recoveryRows.length, 10);
    assert.equal(new Set(recoveryRows.map((row) => row.codeHash)).size, 10);
    const currentTotp = await currentTotpForUser(user.id);
    assert.equal(currentTotp.totp, totpFromUriSecret(secretParam!));
    const recoverySerialized = JSON.stringify(recoveryRows);
    for (const row of recoveryRows) {
      assert.match(row.codeHash, /^hmac-sha256:[a-f0-9]{64}$/);
      assert.equal(row.usedAt, null);
    }
    for (const code of started.backupCodes) {
      const normalized = normalizeRecoveryCode(code);
      assert.equal(recoverySerialized.includes(code), false);
      assert.equal(recoverySerialized.includes(normalized), false);
    }
    const beforeVerify = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { twoFactorEnabled: true },
    });
    assert.equal(beforeVerify.twoFactorEnabled, false);

    const setupCode = totpFromUriSecret(secretParam!);
    const setupVerify = await verifyMfaTotpSetup({
      headers,
      code: setupCode,
    });
    assert.equal(setupVerify.ok, true);
    const afterVerify = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { twoFactorEnabled: true },
    });
    assert.equal(afterVerify.twoFactorEnabled, true);
    assert.equal(
      (await prisma.twoFactor.findFirstOrThrow({ where: { userId: user.id } })).verified,
      true,
    );

    // El siguiente login exige el segundo factor antes de crear sesión.
    const challengeSignIn = await signInThroughHandler(user.email, PASSWORD);
    assert.equal(challengeSignIn.status, 200);
    assert.equal(challengeSignIn.body.twoFactorRedirect, true);
    assert.ok(challengeSignIn.cookie);
    const challengeHeaders = new Headers({ cookie: challengeSignIn.cookie });
    const challengeSession = await auth.api.getSession({ headers: challengeHeaders });
    assert.equal(challengeSession, null);

    const challengeCode = totpFromUriSecret(secretParam!);
    const challengeVerify = await verifyTotpThroughHandler(
      challengeSignIn.cookie,
      challengeCode,
    );
    assert.equal(challengeVerify.status, 200);
    assert.ok(challengeVerify.cookie);
    const newSessionHeaders = new Headers({ cookie: challengeVerify.cookie });
    const newSession = await auth.api.getSession({ headers: newSessionHeaders });
    assert.ok(newSession?.session?.id);

    // Step-up con MFA activa exige segundo factor y solo actualiza al acertar.
    const mfaSessionId = newSession.session.id;
    const oldMfaActive = new Date(Date.now() - 3_600_000);
    await prisma.session.update({
      where: { id: mfaSessionId },
      data: { lastActiveAt: oldMfaActive },
    });
    const missingFactor = await verifyStepUpPassword(PASSWORD, newSessionHeaders);
    assert.equal(missingFactor.ok, false);
    if (!missingFactor.ok) assert.equal(missingFactor.code, "missing_second_factor");
    const noUpdate = await prisma.session.findUniqueOrThrow({
      where: { id: mfaSessionId },
      select: { lastActiveAt: true },
    });
    assert.equal(noUpdate.lastActiveAt?.getTime(), oldMfaActive.getTime());
    const badFactor = await verifyStepUpPassword(
      PASSWORD,
      newSessionHeaders,
      "000000",
    );
    assert.equal(badFactor.ok, false);
    if (!badFactor.ok) assert.equal(badFactor.code, "invalid_second_factor");
    const stillOld = await prisma.session.findUniqueOrThrow({
      where: { id: mfaSessionId },
      select: { lastActiveAt: true },
    });
    assert.equal(stillOld.lastActiveAt?.getTime(), oldMfaActive.getTime());
    const failureAlert = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.securityAlert,
        entityId: user.id,
        reason: { contains: "Fallo de reautenticación" },
      },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(JSON.stringify(failureAlert).includes("000000"), false);
    assert.equal(JSON.stringify(failureAlert).includes(PASSWORD), false);

    const mfaStepUpCode = totpFromUriSecret(secretParam!);
    const verifiedWithMfa = await verifyStepUpPassword(
      PASSWORD,
      newSessionHeaders,
      { code: mfaStepUpCode },
    );
    assert.equal(verifiedWithMfa.ok, true);
    if (verifiedWithMfa.ok) assert.equal(verifiedWithMfa.mfaVerified, true);
    const steppedWithMfa = await prisma.session.findUniqueOrThrow({
      where: { id: mfaSessionId },
      select: { lastActiveAt: true },
    });
    assert.ok((steppedWithMfa.lastActiveAt?.getTime() ?? 0) > oldMfaActive.getTime());
    const mfaStepAudit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.securityStepUpVerified,
        entityId: mfaSessionId,
      },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(
      (mfaStepAudit.newValues as Record<string, unknown>).mfaVerified,
      true,
    );

    // Código de recuperación también sirve como segundo factor de step-up.
    const backupStepUp = await verifyStepUpPassword(
      PASSWORD,
      newSessionHeaders,
      started.backupCodes[0],
    );
    assert.equal(backupStepUp.ok, true);
    const consumedRow = await prisma.recoveryCode.findUniqueOrThrow({
      where: { codeHash: hashRecoveryCode(started.backupCodes[0]) },
    });
    assert.ok(consumedRow.usedAt);

    const disabled = await disableMfaTotp({
      headers: newSessionHeaders,
      password: PASSWORD,
      code: totpFromUriSecret(secretParam!),
    });
    assert.equal(disabled.ok, true);
    const afterDisable = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { twoFactorEnabled: true },
    });
    assert.equal(afterDisable.twoFactorEnabled, false);
    assert.equal(
      await prisma.twoFactor.count({ where: { userId: user.id } }),
      0,
    );
    assert.equal(
      await prisma.recoveryCode.count({ where: { userId: user.id } }),
      0,
    );

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          eventType: AUDIT_EVENT_TYPES.securityMfaEnabled,
          entityId: user.id,
        },
      }),
      1,
    );
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          eventType: AUDIT_EVENT_TYPES.securityMfaDisabled,
          entityId: user.id,
        },
      }),
      1,
    );
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          eventType: AUDIT_EVENT_TYPES.securityAlert,
          entityId: user.id,
          reason: "Verificación en dos pasos desactivada",
        },
      }),
      1,
    );
  });
});

test("auth-security: cambios RBAC revocan sesiones afectadas y auditan", async () => {
  const owner = await createUser("owner");
  const ownerHeaders = await freshAuthHeaders(owner);
  const target = await createUser("staff");
  const roleKey = `sec_role_${randomUUID().slice(0, 8)}`;
  createdRoleKeys.push(roleKey);
  await createCustomRole({
    key: roleKey,
    name: "Rol seguridad",
    permissions: ["panel.access", "customer.view"],
    actorUserId: owner.id,
    headers: ownerHeaders,
  });

  await createSession(target.id);
  await createSession(target.id);
  await assignUserRole({
    userId: target.id,
    roleKey,
    actorUserId: owner.id,
    headers: await freshAuthHeaders(owner),
  });
  assert.equal(await prisma.session.count({ where: { userId: target.id } }), 0);
  const roleAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.rbacUserRoleChanged,
      entityId: target.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal((roleAudit.newValues as Record<string, unknown>).role, roleKey);
  assert.equal((roleAudit.oldValues as Record<string, unknown>).role, "staff");

  await createSession(target.id);
  await setUserPermissionException({
    userId: target.id,
    permission: "customer.view_notes",
    effect: "allow",
    reason: "Apoyo",
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  assert.equal(await prisma.session.count({ where: { userId: target.id } }), 0);
  const permissionAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.rbacUserPermissionChanged,
      entityId: target.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    (permissionAudit.newValues as Record<string, unknown>).permission,
    "customer.view_notes",
  );

  await createSession(target.id);
  await updateCustomRolePermissions({
    roleKey,
    permissions: ["panel.access", "customer.view", "booking.view"],
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  assert.equal(await prisma.session.count({ where: { userId: target.id } }), 0);
  const roleUpdated = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.rbacRoleUpdated,
      entityId: roleKey,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.deepEqual(
    (roleUpdated.newValues as Record<string, unknown>).permissions,
    ["booking.view", "customer.view", "panel.access"],
  );
  assert.ok(
    await prisma.auditEvent.findFirst({
      where: {
        eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
        entityId: target.id,
      },
      orderBy: { createdAt: "desc" },
    }),
  );
});

test("auth-security: hooks de Staff revocan sesiones en cambio de rol y de correo", async () => {
  const owner = await createUser("owner");
  const ownerHeaders = await freshAuthHeaders(owner);
  const target = await createUser("staff");
  const staff = await prisma.staff.create({
    data: {
      firstName: "Personal",
      lastName: "Prueba",
      email: target.email,
      panelRole: "staff",
      userId: target.id,
    },
    select: { id: true },
  });
  createdStaffIds.push(staff.id);
  const actorUser = {
    id: owner.id,
    email: owner.email,
    name: "Owner",
    roles: ["owner"],
    permissions: [...ALL_PERMISSIONS],
  };
  const beforeSave = saveStaffBeforeSave;
  assert.ok(beforeSave);

  await createSession(target.id);
  await createSession(target.id);
  const roleResult = await beforeSave(
    {
      resource: staffResource,
      db: prisma,
      user: actorUser,
      values: {
        email: target.email,
        firstName: "Personal",
        lastName: "Prueba",
        panelRole: "receptionist",
      },
      mode: "update",
      id: staff.id,
    },
    { headers: ownerHeaders },
  );
  assert.ok(typeof roleResult === "object" && roleResult !== null);
  assert.equal(await prisma.session.count({ where: { userId: target.id } }), 0);
  const updated = await prisma.user.findUniqueOrThrow({
    where: { id: target.id },
    select: { role: true },
  });
  assert.equal(updated.role, "receptionist");
  const roleAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.rbacUserRoleChanged,
      entityId: target.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    (roleAudit.newValues as Record<string, unknown>).role,
    "receptionist",
  );
  assert.ok(
    await prisma.auditEvent.findFirst({
      where: {
        eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
        entityId: target.id,
      },
      orderBy: { createdAt: "desc" },
    }),
  );

  const newEmail = `staff-new-${randomUUID().slice(0, 8)}@example.test`;
  await createSession(target.id);
  await beforeSave(
    {
      resource: staffResource,
      db: prisma,
      user: actorUser,
      values: {
        email: newEmail,
        firstName: "Personal",
        lastName: "Prueba",
        panelRole: "receptionist",
      },
      mode: "update",
      id: staff.id,
    },
    { headers: ownerHeaders },
  );
  assert.equal(await prisma.session.count({ where: { userId: target.id } }), 0);
  const emailChanged = await prisma.user.findUniqueOrThrow({
    where: { id: target.id },
    select: { email: true },
  });
  assert.equal(emailChanged.email, newEmail);
  const sessionAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityId: target.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    (sessionAudit.newValues as Record<string, unknown>).scope,
    "staff_email_change",
  );
});

test("auth-security: promoción concurrente a owner bloquea cambio de correo por gestor no propietario", async () => {
  const owner = await createUser("owner");
  const ownerHeaders = await freshAuthHeaders(owner);
  const manager = await createUser("customer");
  const target = await createUser("staff");
  const roleKey = `race_mgr_${randomUUID().slice(0, 8)}`;
  createdRoleKeys.push(roleKey);
  await createCustomRole({
    key: roleKey, name: "Gestor de prueba",
    permissions: ["panel.access", "rbac.manage", "staff.manage", "staff.view_contact"],
    actorUserId: owner.id, headers: ownerHeaders,
  });
  await assignUserRole({
    userId: manager.id, roleKey, actorUserId: owner.id, headers: ownerHeaders,
  });
  const managerHeaders = await freshAuthHeaders(manager);
  const authorization = await loadAuthorization(prisma, manager.id);
  const staff = await prisma.staff.create({
    data: { firstName: "Carrera", lastName: "RBAC", email: target.email, panelRole: "staff", userId: target.id },
    select: { id: true },
  });
  createdStaffIds.push(staff.id);

  let release!: () => void;
  let signalRead!: () => void;
  const readComplete = new Promise<void>((resolve) => { signalRead = resolve; });
  const proceed = new Promise<void>((resolve) => { release = resolve; });
  // Solo intercalamos las operaciones; la lectura y todas las escrituras son PostgreSQL reales.
  const staffDelegate = new Proxy(prisma.staff, {
    get(delegate, property) {
      if (property === "findUnique") {
        return async (...args: Parameters<typeof prisma.staff.findUnique>) => {
          const result = await prisma.staff.findUnique(...args);
          signalRead();
          await proceed;
          return result;
        };
      }
      return Reflect.get(delegate, property);
    },
  });
  const coordinatedDb = new Proxy(prisma, {
    get(client, property) {
      if (property === "staff") return staffDelegate;
      const value = Reflect.get(client, property);
      return typeof value === "function" ? value.bind(client) : value;
    },
  });
  const changedEmail = `race-${randomUUID()}@example.test`;
  const managerActor = {
    id: manager.id,
    email: manager.email,
    name: "Gestor",
    roles: [roleKey],
    permissions: authorization.permissions,
  };
  const operation = saveStaffBeforeSave({
    resource: staffResource,
    db: coordinatedDb,
    user: managerActor,
    values: { email: changedEmail, firstName: "Carrera", lastName: "RBAC", panelRole: "staff" },
    mode: "update",
    id: staff.id,
  }, { headers: managerHeaders });
  const rejected = assert.rejects(operation, (error: unknown) =>
    error instanceof RbacError && /Solo un administrador propietario/.test(error.message));
  try {
    await Promise.race([
      readComplete,
      operation.then(() => { throw new Error("El hook terminó antes de la barrera."); }),
    ]);
    await assignUserRole({
      userId: target.id, roleKey: "owner", actorUserId: owner.id, headers: ownerHeaders,
    });
  } finally {
    release();
  }
  await rejected;
  const result = await prisma.user.findUniqueOrThrow({ where: { id: target.id }, select: { role: true, email: true } });
  assert.equal(result.role, "owner");
  assert.equal(result.email, target.email);
});

test("auth-security: cambio de rol exige rbac.manage, propietario para owner y step-up fresco", async () => {
  const owner = await createUser("owner");
  const ownerHeaders = await freshAuthHeaders(owner);
  const target = await createUser("staff");
  const staff = await prisma.staff.create({
    data: {
      firstName: "Rol",
      lastName: "Guard",
      email: target.email,
      panelRole: "staff",
      userId: target.id,
    },
    select: { id: true },
  });
  createdStaffIds.push(staff.id);
  const staffValues = {
    email: target.email,
    firstName: "Rol",
    lastName: "Guard",
  };

  // Un rol personalizado con staff.manage pero sin rbac.manage no puede conceder owner.
  const staffManagerRole = `staff_mgr_${randomUUID().slice(0, 8)}`;
  createdRoleKeys.push(staffManagerRole);
  await createCustomRole({
    key: staffManagerRole,
    name: "Gestor de personal",
    permissions: ["panel.access", "staff.manage", "staff.view_contact"],
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  const limited = await createUser("customer");
  await assignUserRole({
    userId: limited.id,
    roleKey: staffManagerRole,
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  const limitedAuth = await loadAuthorization(prisma, limited.id);
  const limitedActor = {
    id: limited.id,
    email: limited.email,
    name: "Limited",
    roles: [limitedAuth.role],
    permissions: limitedAuth.permissions,
  };
  const limitedHeaders = await freshAuthHeaders(limited);
  await assert.rejects(
    saveStaffBeforeSave(
      {
        resource: staffResource,
        db: prisma,
        user: limitedActor,
        values: { ...staffValues, panelRole: "owner" },
        mode: "update",
        id: staff.id,
      },
      { headers: limitedHeaders },
    ),
    (error: unknown) => error instanceof PermissionDeniedError,
  );
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: target.id }, select: { role: true } }))
      .role,
    "staff",
  );

  // Un rol con rbac.manage que no es owner tampoco puede conceder owner.
  const roleManagerRole = `role_mgr_${randomUUID().slice(0, 8)}`;
  createdRoleKeys.push(roleManagerRole);
  await createCustomRole({
    key: roleManagerRole,
    name: "Gestor RBAC no propietario",
    permissions: [
      "panel.access",
      "staff.manage",
      "staff.view_contact",
      "rbac.manage",
    ],
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  const manager = await createUser("customer");
  await assignUserRole({
    userId: manager.id,
    roleKey: roleManagerRole,
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  const managerAuth = await loadAuthorization(prisma, manager.id);
  const managerActor = {
    id: manager.id,
    email: manager.email,
    name: "Manager",
    roles: [managerAuth.role],
    permissions: managerAuth.permissions,
  };
  const managerHeaders = await freshAuthHeaders(manager);
  await assert.rejects(
    saveStaffBeforeSave(
      {
        resource: staffResource,
        db: prisma,
        user: managerActor,
        values: { ...staffValues, panelRole: "owner" },
        mode: "update",
        id: staff.id,
      },
      { headers: managerHeaders },
    ),
    (error: unknown) => error instanceof RbacError,
  );
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: target.id }, select: { role: true } }))
      .role,
    "staff",
  );

  // Owner con sesión caducada no puede cambiar el rol: StepUpRequired.
  const ownerActor = {
    id: owner.id,
    email: owner.email,
    name: "Owner",
    roles: ["owner"],
    permissions: [...ALL_PERMISSIONS],
  };
  const staleHeaders = await freshAuthHeaders(owner);
  await makeAuthSessionStale(staleHeaders);
  await assert.rejects(
    saveStaffBeforeSave(
      {
        resource: staffResource,
        db: prisma,
        user: ownerActor,
        values: { ...staffValues, panelRole: "receptionist" },
        mode: "update",
        id: staff.id,
      },
      { headers: staleHeaders },
    ),
    (error: unknown) => error instanceof StepUpRequiredError,
  );
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: target.id }, select: { role: true } }))
      .role,
    "staff",
  );

  // Owner fresco con rbac.manage sí puede cambiar el rol.
  const allowed = await saveStaffBeforeSave(
    {
      resource: staffResource,
      db: prisma,
      user: ownerActor,
      values: { ...staffValues, panelRole: "receptionist" },
      mode: "update",
      id: staff.id,
    },
    { headers: ownerHeaders },
  );
  assert.ok(typeof allowed === "object" && allowed !== null);
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: target.id }, select: { role: true } }))
      .role,
    "receptionist",
  );
});

test("auth-security: acciones críticas de cliente devuelven ok:false si falta step-up", async () => {
  const owner = await createUser("owner");
  const actor = {
    id: owner.id,
    email: owner.email,
    name: "Owner",
    roles: ["owner"],
    permissions: [...ALL_PERMISSIONS],
  };
  const result = await customerAccountActions.blockCustomerOnline!({
    resource: customerResource,
    db: prisma,
    user: actor,
    id: randomUUID(),
    values: { reason: "Prueba de step-up" },
  });
  assert.equal(result.ok, false);
  assert.match(result.message ?? "", /sesión|identidad|verificar/i);

  const mergeResult = await customerAccountActions.mergeCustomers!({
    resource: customerResource,
    db: prisma,
    user: actor,
    id: randomUUID(),
    values: { targetCustomerId: randomUUID(), reason: "Prueba de fusión" },
  });
  assert.equal(mergeResult.ok, false);
  assert.match(mergeResult.message ?? "", /sesión|identidad|verificar/i);

  const csvResult = await customerCsvActions.createCustomerCsvExport!({
    resource: customerResource,
    db: prisma,
    user: actor,
    values: {},
  });
  assert.equal(csvResult.ok, false);
  assert.match(csvResult.message ?? "", /sesión|identidad|verificar/i);
});

test("auth-security: sessionMaxAgeDays es límite absoluto aunque expiresAt se extienda", async () => {
  await withPolicy(
    { sessionMaxAgeDays: 1, maxConcurrentSessions: 5, stepUpMinutes: 15 },
    async () => {
      const user = await createUser("owner", { password: PASSWORD });
      const firstSignIn = await signInThroughHandler(user.email, PASSWORD);
      const headers = new Headers({ cookie: firstSignIn.cookie });
      const firstSession = await getAuth().api.getSession({ headers });
      assert.ok(firstSession?.session?.id);
      const firstId = firstSession.session.id;

      // Simula un refresco deslizante con expiresAt futuro y createdAt > 1 día.
      await prisma.session.update({
        where: { id: firstId },
        data: {
          createdAt: new Date(Date.now() - 2 * 86_400_000),
          expiresAt: new Date(Date.now() + 6 * 86_400_000),
        },
      });
      const sessionResponse = await authGet(
        new Request(`${authBaseUrl()}/api/auth/get-session`, {
          headers: { cookie: firstSignIn.cookie },
        }),
      );
      assert.equal(sessionResponse.status, 200);
      assert.equal(await sessionResponse.json(), null);
      assert.match(
        sessionResponse.headers.get("set-cookie") ?? "",
        /Max-Age=0/i,
      );
      assert.equal(await prisma.session.count({ where: { id: firstId } }), 0);
      const expiredAudit = await prisma.auditEvent.findFirstOrThrow({
        where: {
          eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
          entityId: user.id,
          reason: { contains: "Duración máxima absoluta" },
        },
        orderBy: { createdAt: "desc" },
      });
      assert.equal(
        (expiredAudit.newValues as Record<string, unknown>).scope,
        "absolute_max_age",
      );

      const secondSignIn = await signInThroughHandler(user.email, PASSWORD);
      const secondHeaders = new Headers({ cookie: secondSignIn.cookie });
      const secondSession = await getAuth().api.getSession({
        headers: secondHeaders,
      });
      assert.ok(secondSession?.session?.id);
      const secondId = secondSession.session.id;
      const createdAt = new Date(Date.now() - 20 * 3_600_000);
      await prisma.session.update({
        where: { id: secondId },
        data: {
          createdAt,
          expiresAt: new Date(Date.now() + 6 * 86_400_000),
        },
      });
      const clampedSession = await getAuth().api.getSession({
        headers: secondHeaders,
      });
      assert.ok(clampedSession?.session?.id);
      const row = await prisma.session.findUniqueOrThrow({
        where: { id: secondId },
        select: { createdAt: true, expiresAt: true },
      });
      assert.ok(
        row.expiresAt.getTime() <= row.createdAt.getTime() + 86_400_000 + 1000,
      );
      assert.ok(row.expiresAt.getTime() < Date.now() + 6 * 86_400_000);
    },
  );
});

test("auth-security: límite de sesiones concurrente bajo carrera no supera el máximo", async () => {
  await withPolicy({ maxConcurrentSessions: 1 }, async () => {
    const user = await createUser("staff");
    const now = new Date();
    const a = await createSession(user.id, {
      createdAt: new Date(now.getTime() - 1000),
    });
    const b = await createSession(user.id, { createdAt: now });
    await Promise.all([
      applySessionCreationPolicy({ userId: user.id, sessionId: a.id, now }),
      applySessionCreationPolicy({ userId: user.id, sessionId: b.id, now }),
    ]);
    const count = await prisma.session.count({ where: { userId: user.id } });
    assert.equal(count, 1);
  });
});

test("auth-security: login MFA pendiente no revoca sesiones reales; al verificar aplica límite", async () => {
  await withPolicy(
    { maxConcurrentSessions: 1, sessionMaxAgeDays: 7, stepUpMinutes: 15 },
    async () => {
      const user = await createUser("owner", { password: PASSWORD });
      const initial = await signInThroughHandler(user.email, PASSWORD);
      const initialHeaders = new Headers({ cookie: initial.cookie });
      const start = await startMfaTotpSetup({
        headers: initialHeaders,
        password: PASSWORD,
      });
      assert.equal(start.ok, true);
      if (!start.ok) return;
      const secret = new URL(start.totpURI).searchParams.get("secret");
      assert.ok(secret);
      const verifySetup = await verifyMfaTotpSetup({
        headers: initialHeaders,
        code: totpFromUriSecret(secret),
      });
      assert.equal(verifySetup.ok, true);

      const challengeSignIn = await signInThroughHandler(user.email, PASSWORD);
      assert.equal(challengeSignIn.body.twoFactorRedirect, true);
      const challengeVerify = await verifyTotpThroughHandler(
        challengeSignIn.cookie,
        totpFromUriSecret(secret),
      );
      assert.equal(challengeVerify.status, 200);
      const realHeaders = new Headers({ cookie: challengeVerify.cookie });
      const realSession = await getAuth().api.getSession({
        headers: realHeaders,
      });
      assert.ok(realSession?.session?.id);
      const realSessionId = realSession.session.id;

      const pending = await signInThroughHandler(user.email, PASSWORD);
      assert.equal(pending.body.twoFactorRedirect, true);
      const duringPending = await prisma.session.findMany({
        where: { userId: user.id },
        select: { id: true },
      });
      assert.ok(
        duringPending.some((session) => session.id === realSessionId),
        "El login pendiente de 2FA no debe recortar la sesión real del usuario",
      );

      const completed = await verifyTotpThroughHandler(
        pending.cookie,
        totpFromUriSecret(secret),
      );
      assert.equal(completed.status, 200);
      assert.ok(completed.cookie);
      const afterCompletion = await prisma.session.findMany({
        where: { userId: user.id },
        select: { id: true },
      });
      assert.equal(afterCompletion.length, 1);
      assert.notEqual(afterCompletion[0].id, realSessionId);

      await disableMfaTotp({
        headers: new Headers({ cookie: completed.cookie }),
        password: PASSWORD,
        code: totpFromUriSecret(secret),
      });
    },
  );
});

test("auth-security: política MFA bloquea acciones y cambios de política al actor pendiente", async () => {
  await withPolicy({ requireMfa: true, stepUpMinutes: 15 }, async () => {
    const pending = await createUser("owner", { password: PASSWORD });
    assert.equal(
      await isMfaEnrollmentPending({ id: pending.id, role: "owner" }),
      true,
    );
    await assert.rejects(
      assertPanelActionSecurity({ id: pending.id, role: "owner" }),
      (error: unknown) => error instanceof MfaEnrollmentRequiredError,
    );
    const signIn = await signInThroughHandler(pending.email, PASSWORD);
    const headers = new Headers({ cookie: signIn.cookie });
    await assert.rejects(
      assertSecurityPolicyChangeAllowed(
        { id: pending.id, role: "owner" },
        headers,
      ),
      (error: unknown) => error instanceof MfaEnrollmentRequiredError,
    );

    const customer = await createUser("customer");
    assert.equal(
      await isMfaEnrollmentPending({ id: customer.id, role: "customer" }),
      false,
    );

    const mfaUser = await createUser("owner", { password: PASSWORD });
    const mfaSignIn = await signInThroughHandler(mfaUser.email, PASSWORD);
    await prisma.user.update({
      where: { id: mfaUser.id },
      data: { twoFactorEnabled: true },
    });
    assert.equal(
      await isMfaEnrollmentPending({ id: mfaUser.id, role: "owner" }),
      false,
    );
    const mfaHeaders = new Headers({ cookie: mfaSignIn.cookie });
    await prisma.session.updateMany({
      where: { userId: mfaUser.id },
      data: { lastActiveAt: new Date(Date.now() - 3_600_000) },
    });
    await assert.rejects(
      assertSecurityPolicyChangeAllowed(
        { id: mfaUser.id, role: "owner" },
        mfaHeaders,
      ),
      (error: unknown) => error instanceof StepUpRequiredError,
    );
    await prisma.session.updateMany({
      where: { userId: mfaUser.id },
      data: { lastActiveAt: new Date() },
    });
    await assert.doesNotReject(
      assertSecurityPolicyChangeAllowed(
        { id: mfaUser.id, role: "owner" },
        mfaHeaders,
      ),
    );
  });
});

test("auth-security: login con 2FA completo funciona a través de la ruta HTTP", async () => {
  const user = await createUser("owner", { password: PASSWORD });
  const initial = await signInThroughHandler(user.email, PASSWORD);
  const initialHeaders = new Headers({ cookie: initial.cookie });
  const start = await startMfaTotpSetup({
    headers: initialHeaders,
    password: PASSWORD,
  });
  assert.equal(start.ok, true);
  if (!start.ok) return;
  const secret = new URL(start.totpURI).searchParams.get("secret");
  assert.ok(secret);
  const verify = await verifyMfaTotpSetup({
    headers: initialHeaders,
    code: totpFromUriSecret(secret),
  });
  assert.equal(verify.ok, true);

  const base = authBaseUrl();
  const signInResponse = await authPost(
    new Request(`${base}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ email: user.email, password: PASSWORD }),
    }),
  );
  assert.equal(signInResponse.status, 200);
  const signInBody = (await signInResponse.json()) as {
    twoFactorRedirect?: boolean;
  };
  assert.equal(signInBody.twoFactorRedirect, true);
  const challengeCookie = cookieFromResponse(signInResponse);
  assert.ok(challengeCookie);

  const verifyResponse = await authPost(
    new Request(`${base}/api/auth/two-factor/verify-totp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: base,
        cookie: challengeCookie,
      },
      body: JSON.stringify({ code: totpFromUriSecret(secret) }),
    }),
  );
  assert.equal(verifyResponse.status, 200);
  const sessionCookie = cookieFromResponse(verifyResponse);
  assert.ok(sessionCookie);
  const session = await getAuth().api.getSession({
    headers: new Headers({ cookie: sessionCookie }),
  });
  assert.ok(session?.session?.id);
});

test("auth-security: endpoints MFA directos por HTTP se bloquean y auditan", async () => {
  const user = await createUser("owner", { password: PASSWORD });
  const signIn = await signInThroughHandler(user.email, PASSWORD);
  const base = authBaseUrl();
  const blocked = await authPost(
    new Request(`${base}/api/auth/two-factor/disable`, {
      method: "POST",
      headers: {
        cookie: signIn.cookie,
        "content-type": "application/json",
        origin: base,
      },
      body: JSON.stringify({ password: PASSWORD }),
    }),
  );
  assert.equal(blocked.status, 403);
  const alert = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityId: "/two-factor/disable",
      reason: { contains: "Intento bloqueado" },
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(alert.actorUserId, user.id);
  assert.equal(JSON.stringify(alert).includes(PASSWORD), false);

  const blockedVerify = await authPost(
    new Request(`${base}/api/auth/two-factor/verify-totp`, {
      method: "POST",
      headers: {
        cookie: signIn.cookie,
        "content-type": "application/json",
        origin: base,
      },
      body: JSON.stringify({ code: "000000" }),
    }),
  );
  assert.equal(blockedVerify.status, 403);

  const blockedRecoveryVerify = await authPost(
    new Request(`${base}/api/auth/two-factor/verify-backup-code`, {
      method: "POST",
      headers: {
        cookie: signIn.cookie,
        "content-type": "application/json",
        origin: base,
      },
      body: JSON.stringify({ code: "AAAAA-BBBBB" }),
    }),
  );
  assert.equal(blockedRecoveryVerify.status, 403);
});

test("auth-security: backoff compartido de login por cuenta+IP", async () => {
  const email = `login-backoff-${randomUUID().slice(0, 8)}@example.test`;
  const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
  assert.equal((await checkLoginBackoff(email, ip)).blocked, false);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await recordLoginFailure(email, ip);
  }
  assert.equal((await checkLoginBackoff(email, ip)).blocked, false);
  await recordLoginFailure(email, ip);
  const blocked = await checkLoginBackoff(email, ip);
  assert.equal(blocked.blocked, true);
  assert.ok(blocked.retryAfterSeconds > 0);
  const otherIp = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  assert.equal((await checkLoginBackoff(email, otherIp)).blocked, false);
  await clearLoginFailures(email, ip);
  await clearLoginFailures(email, otherIp);
  assert.equal((await checkLoginBackoff(email, ip)).blocked, false);
});

test("auth-security: ruta HTTP de login aplica backoff compartido tras fallos", async () => {
  const user = await createUser("owner", { password: PASSWORD });
  const base = authBaseUrl();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await authPost(
      new Request(`${base}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: base },
        body: JSON.stringify({
          email: user.email,
          password: "Contraseña-Incorrecta-2026!",
        }),
      }),
    );
    assert.ok(
      response.status === 400 || response.status === 401,
      `estado inesperado ${response.status}`,
    );
  }
  const blocked = await authPost(
    new Request(`${base}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ email: user.email, password: PASSWORD }),
    }),
  );
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after") ?? 0) > 0);
  await clearLoginFailures(user.email, "local");
});

test("auth-security: login 2FA con código de recuperación por HTTP es de un solo uso y audita fallos", async () => {
  const user = await createUser("owner", { password: PASSWORD });
  const initial = await signInThroughHandler(user.email, PASSWORD);
  const initialHeaders = new Headers({ cookie: initial.cookie });
  const started = await startMfaTotpSetup({
    headers: initialHeaders,
    password: PASSWORD,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;
  const secret = new URL(started.totpURI).searchParams.get("secret");
  assert.ok(secret);
  const verifySetup = await verifyMfaTotpSetup({
    headers: initialHeaders,
    code: totpFromUriSecret(secret),
  });
  assert.equal(verifySetup.ok, true);

  const base = authBaseUrl();
  const recoveryCode = started.backupCodes[0];
  const signInResponse = await authPost(
    new Request(`${base}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ email: user.email, password: PASSWORD }),
    }),
  );
  assert.equal(signInResponse.status, 200);
  const signInBody = (await signInResponse.json()) as { twoFactorRedirect?: boolean };
  assert.equal(signInBody.twoFactorRedirect, true);
  const challengeCookie = cookieFromResponse(signInResponse);
  assert.ok(challengeCookie);

  const recoveryResponse = await authPost(
    new Request(`${base}/api/auth/two-factor/verify-backup-code`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: base,
        cookie: challengeCookie,
      },
      body: JSON.stringify({ code: recoveryCode }),
    }),
  );
  assert.equal(recoveryResponse.status, 200);
  const sessionCookie = cookieFromResponse(recoveryResponse);
  assert.ok(sessionCookie);
  const session = await getAuth().api.getSession({
    headers: new Headers({ cookie: sessionCookie }),
  });
  assert.ok(session?.session?.id);
  assert.equal(
    await prisma.recoveryCode.count({
      where: {
        userId: user.id,
        codeHash: hashRecoveryCode(recoveryCode),
        usedAt: { not: null },
      },
    }),
    1,
  );

  // Segundo uso del mismo código: nuevo reto y fallo auditado sin el código.
  const reuseSignIn = await authPost(
    new Request(`${base}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ email: user.email, password: PASSWORD }),
    }),
  );
  assert.equal(reuseSignIn.status, 200);
  const reuseChallenge = cookieFromResponse(reuseSignIn);
  const reused = await authPost(
    new Request(`${base}/api/auth/two-factor/verify-backup-code`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: base,
        cookie: reuseChallenge,
      },
      body: JSON.stringify({ code: recoveryCode }),
    }),
  );
  assert.equal(reused.status, 400);
  const reusedBody = (await reused.json()) as { code?: string };
  assert.equal(reusedBody.code, "INVALID_BACKUP_CODE");

  const invalidSignIn = await authPost(
    new Request(`${base}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ email: user.email, password: PASSWORD }),
    }),
  );
  assert.equal(invalidSignIn.status, 200);
  const invalidChallenge = cookieFromResponse(invalidSignIn);
  const invalidCode = "AAAAA-BBBBB";
  const invalid = await authPost(
    new Request(`${base}/api/auth/two-factor/verify-backup-code`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: base,
        cookie: invalidChallenge,
      },
      body: JSON.stringify({ code: invalidCode }),
    }),
  );
  assert.equal(invalid.status, 400);
  const recoveryFailAlert = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityId: "/two-factor/verify-backup-code",
      reason: { contains: "Fallo de verificación 2FA" },
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    (recoveryFailAlert.newValues as Record<string, unknown>).method,
    "backup_code",
  );
  assert.equal(JSON.stringify(recoveryFailAlert).includes(recoveryCode), false);
  assert.equal(JSON.stringify(recoveryFailAlert).includes(invalidCode), false);
});

test("auth-security: recovery codes step-up/disable un solo uso y aislados por usuario", async () => {
  const user = await createUser("owner", { password: PASSWORD });
  stepUpRateLimitUserIds.push(user.id);
  const initial = await signInThroughHandler(user.email, PASSWORD);
  const initialHeaders = new Headers({ cookie: initial.cookie });
  const started = await startMfaTotpSetup({
    headers: initialHeaders,
    password: PASSWORD,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;
  const secret = new URL(started.totpURI).searchParams.get("secret");
  assert.ok(secret);
  const verifySetup = await verifyMfaTotpSetup({
    headers: initialHeaders,
    code: totpFromUriSecret(secret),
  });
  assert.equal(verifySetup.ok, true);

  const challenge = await signInThroughHandler(user.email, PASSWORD);
  assert.equal(challenge.body.twoFactorRedirect, true);
  const completed = await verifyTotpThroughHandler(
    challenge.cookie,
    totpFromUriSecret(secret),
  );
  assert.equal(completed.status, 200);
  const headers = new Headers({ cookie: completed.cookie });
  const session = await getAuth().api.getSession({ headers });
  assert.ok(session?.session?.id);
  await prisma.session.update({
    where: { id: session.session.id },
    data: { lastActiveAt: new Date(Date.now() - 3_600_000) },
  });

  const other = await createUser("staff");
  const otherCodes = await replaceRecoveryCodes(other.id, 3);
  const otherCodeTry = await verifyStepUpPassword(
    PASSWORD,
    headers,
    otherCodes[0],
  );
  assert.equal(otherCodeTry.ok, false);
  if (!otherCodeTry.ok) {
    assert.equal(otherCodeTry.code, "invalid_second_factor");
  }
  const otherCodeRow = await prisma.recoveryCode.findUniqueOrThrow({
    where: { codeHash: hashRecoveryCode(otherCodes[0]) },
  });
  assert.equal(otherCodeRow.userId, other.id);
  assert.equal(otherCodeRow.usedAt, null);

  const firstUse = await verifyStepUpPassword(
    PASSWORD,
    headers,
    started.backupCodes[0],
  );
  assert.equal(firstUse.ok, true);
  const reused = await verifyStepUpPassword(
    PASSWORD,
    headers,
    started.backupCodes[0],
  );
  assert.equal(reused.ok, false);
  if (!reused.ok) assert.equal(reused.code, "invalid_second_factor");

  await prisma.session.update({
    where: { id: session.session.id },
    data: { lastActiveAt: new Date(Date.now() - 3_600_000) },
  });
  const wrongPassword = await disableMfaTotp({
    headers,
    password: "Contraseña-Incorrecta-2026!",
    code: started.backupCodes[1],
  });
  assert.equal(wrongPassword.ok, false);
  assert.equal(
    (
      await prisma.recoveryCode.findUniqueOrThrow({
        where: { codeHash: hashRecoveryCode(started.backupCodes[1]) },
      })
    ).usedAt,
    null,
  );

  const disabled = await disableMfaTotp({
    headers,
    password: PASSWORD,
    code: started.backupCodes[1],
  });
  assert.equal(disabled.ok, true);
  assert.equal(
    await prisma.recoveryCode.count({ where: { userId: user.id } }),
    0,
  );
  assert.equal(
    await prisma.recoveryCode.count({ where: { userId: other.id } }),
    3,
  );
  const afterDisable = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { twoFactorEnabled: true },
  });
  assert.equal(afterDisable.twoFactorEnabled, false);
});

test("auth-security: hook de Staff rechaza en DEMO_MODE un payload parcial sin panelRole sobre el admin demo", async () => {
  const previous = {
    mode: process.env.DEMO_MODE,
    email: process.env.DEMO_ADMIN_EMAIL,
    password: process.env.DEMO_ADMIN_PASSWORD,
  };
  try {
    const demoEmail = `demo-${randomUUID().slice(0, 8)}@nortebarberia.test`;
    process.env.DEMO_MODE = "true";
    process.env.DEMO_ADMIN_EMAIL = demoEmail;
    process.env.DEMO_ADMIN_PASSWORD = "Demo-Panel-2026!";

    const owner = await createUser("owner");
    const ownerActor = {
      id: owner.id,
      email: owner.email,
      name: "Owner",
      roles: ["owner"],
      permissions: [...ALL_PERMISSIONS],
    };
    const demoUserId = randomUUID();
    await prisma.user.create({
      data: {
        id: demoUserId,
        name: "Admin demo",
        email: demoEmail,
        emailVerified: true,
        role: "owner",
      },
    });
    createdUserIds.push(demoUserId);
    const staff = await prisma.staff.create({
      data: {
        firstName: "Admin",
        lastName: "Demo",
        email: demoEmail,
        panelRole: "owner",
        userId: demoUserId,
        active: false,
        publiclyBookable: false,
      },
      select: { id: true },
    });
    createdStaffIds.push(staff.id);

    // Payload parcial del formulario sin panelRole: no debe saltarse el guard demo.
    const result = await saveStaffBeforeSave({
      resource: staffResource,
      db: prisma,
      user: ownerActor,
      values: {
        firstName: "Admin",
        lastName: "Demo",
        active: true,
        publiclyBookable: true,
      },
      mode: "update",
      id: staff.id,
    });
    assert.ok(typeof result === "object" && result !== null);
    const fieldErrors = (result as { fieldErrors?: Record<string, string[]> })
      .fieldErrors;
    assert.match(fieldErrors?.panelRole?.[0] ?? "", /no puede figurar como profesional activo/);

    const unchanged = await prisma.staff.findUniqueOrThrow({
      where: { id: staff.id },
      select: { active: true, publiclyBookable: true, panelRole: true },
    });
    assert.equal(unchanged.active, false);
    assert.equal(unchanged.publiclyBookable, false);
    assert.equal(unchanged.panelRole, "owner");
  } finally {
    for (const [key, value] of [
      ["DEMO_MODE", previous.mode],
      ["DEMO_ADMIN_EMAIL", previous.email],
      ["DEMO_ADMIN_PASSWORD", previous.password],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("auth-security: staff.manage sin staff.view_contact no puede escribir phone/email por el hook", async () => {
  const owner = await createUser("owner");
  const ownerHeaders = await freshAuthHeaders(owner);
  const limited = await createUser("customer");
  const roleKey = `staff_manage_no_contact_${randomUUID().slice(0, 8)}`;
  createdRoleKeys.push(roleKey);
  await createCustomRole({
    key: roleKey,
    name: "Gestor de personal sin contacto",
    permissions: ["panel.access", "staff.manage"],
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  await assignUserRole({
    userId: limited.id,
    roleKey,
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  const limitedAuth = await loadAuthorization(prisma, limited.id);
  assert.ok(limitedAuth.permissions.includes("staff.manage"));
  assert.equal(limitedAuth.permissions.includes("staff.view_contact"), false);
  const limitedActor = {
    id: limited.id,
    email: limited.email,
    name: "Limited",
    roles: [limitedAuth.role],
    permissions: limitedAuth.permissions,
  };
  const originalPhone = "+34600111222";
  const originalEmail = `contacto-original-${randomUUID().slice(0, 8)}@example.test`;
  const staff = await prisma.staff.create({
    data: {
      firstName: "Contacto",
      lastName: "Protegido",
      phone: originalPhone,
      email: originalEmail,
      panelRole: "staff",
    },
    select: { id: true },
  });
  createdStaffIds.push(staff.id);

  const denied = await saveStaffBeforeSave({
    resource: staffResource,
    db: prisma,
    user: limitedActor,
    values: {
      firstName: "Contacto",
      lastName: "Protegido",
      phone: "+34600999888",
      email: "cambiado@example.test",
    },
    mode: "update",
    id: staff.id,
  });
  assert.ok(typeof denied === "object" && denied !== null);
  const fieldErrors = (denied as { fieldErrors?: Record<string, string[]> })
    .fieldErrors;
  assert.ok(fieldErrors?.phone?.length);
  assert.ok(fieldErrors?.email?.length);
  const stored = await prisma.staff.findUniqueOrThrow({
    where: { id: staff.id },
    select: { phone: true, email: true },
  });
  assert.equal(stored.phone, originalPhone);
  assert.equal(stored.email, originalEmail);

  // Con staff.view_contact el hook permite normalizar y devolver el contacto.
  const allowedRole = `staff_manage_contact_${randomUUID().slice(0, 8)}`;
  createdRoleKeys.push(allowedRole);
  await createCustomRole({
    key: allowedRole,
    name: "Gestor de personal con contacto",
    permissions: ["panel.access", "staff.manage", "staff.view_contact"],
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  await assignUserRole({
    userId: limited.id,
    roleKey: allowedRole,
    actorUserId: owner.id,
    headers: ownerHeaders,
  });
  const allowedAuth = await loadAuthorization(prisma, limited.id);
  const allowedActor = {
    id: limited.id,
    email: limited.email,
    name: "Allowed",
    roles: [allowedAuth.role],
    permissions: allowedAuth.permissions,
  };
  const allowed = await saveStaffBeforeSave({
    resource: staffResource,
    db: prisma,
    user: allowedActor,
    values: {
      firstName: "Contacto",
      lastName: "Protegido",
      phone: "+34600123456",
      email: "permitido@example.test",
    },
    mode: "update",
    id: staff.id,
  });
  assert.ok(typeof allowed === "object" && allowed !== null);
  assert.equal("fieldErrors" in allowed, false);
  const returned = allowed as { phone?: string; email?: string };
  assert.equal(returned.phone, "+34600123456");
  assert.equal(returned.email, "permitido@example.test");
});
