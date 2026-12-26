import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { hashPassword } from "better-auth/crypto";

import { AUDIT_EVENT_TYPES } from "../../src/domain/audit";
import { getAuth } from "../../src/lib/auth";
import {
  deleteUserPasskey,
  hashPasskeyCredentialId,
  listUserPasskeys,
  recordPasskeyRegistered,
  recordPasskeySignedIn,
  renameUserPasskey,
} from "../../src/lib/passkey-security";
import { prisma } from "../../src/lib/prisma";
import {
  GET as authGet,
  POST as authPost,
} from "../../src/app/api/auth/[...all]/route";

const PASSWORD = "Clave-Passkey-2026!";

interface TestUser {
  id: string;
  email: string;
}

const createdUserIds: string[] = [];
const createdPasskeyIds: string[] = [];

async function createUser(role: string, password?: string): Promise<TestUser> {
  const id = randomUUID();
  const email = `passkey-${role}-${randomUUID().slice(0, 10)}@example.test`;
  await prisma.user.create({
    data: {
      id,
      name: `Passkey ${role}`,
      email,
      emailVerified: true,
      role,
    },
  });
  createdUserIds.push(id);
  if (password) {
    const hash = await hashPassword(password);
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
  return { id, email };
}

async function createPasskeyFixture(
  userId: string,
  input: { name?: string; credentialID?: string; publicKey?: string } = {},
) {
  const credentialID = input.credentialID ?? `cred-${randomUUID()}`;
  const publicKey = input.publicKey ?? `public-key-${randomUUID()}`;
  const row = await prisma.passkey.create({
    data: {
      name: input.name ?? "Portátil",
      userId,
      publicKey,
      credentialID,
      counter: 2,
      deviceType: "singleDevice",
      backedUp: false,
      transports: "internal,hybrid",
      aaguid: "00000000-0000-0000-0000-000000000000",
    },
    select: { id: true, credentialID: true, publicKey: true },
  });
  createdPasskeyIds.push(row.id);
  return row;
}

async function cleanup() {
  if (createdPasskeyIds.length > 0) {
    await prisma.passkey.deleteMany({
      where: { id: { in: createdPasskeyIds } },
    });
  }
  if (createdUserIds.length > 0) {
    await prisma.session.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.account.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  createdUserIds.length = 0;
  createdPasskeyIds.length = 0;
}

function authBaseUrl(): string {
  return (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

function expectedRpId(): string {
  const configured = process.env.PASSKEY_RP_ID?.trim();
  if (configured) return configured;
  return new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").hostname;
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
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ email, password }),
    }),
  );
  return { status: response.status, cookie: cookieFromResponse(response) };
}

test.afterEach(async () => {
  await cleanup();
});

test("passkeys: generar opciones de registro crea reto/Verification y registro inválido falla", async () => {
  const user = await createUser("owner", PASSWORD);
  const signIn = await signInThroughHandler(user.email, PASSWORD);
  assert.equal(signIn.status, 200);
  assert.ok(signIn.cookie);
  const headers = new Headers({ cookie: signIn.cookie });
  const auth = getAuth();
  const optionsResponse = await auth.api.generatePasskeyRegistrationOptions({
    headers,
    query: { name: "Portátil de prueba" },
    asResponse: true,
  });
  assert.equal(optionsResponse.status, 200);
  const options = (await optionsResponse.json()) as {
    challenge?: string;
    rp?: { id?: string; name?: string };
  };
  assert.ok(options.challenge);
  assert.equal(options.rp?.id, expectedRpId());
  assert.equal(options.rp?.name, "Booking Core");
  const challengeCookie = cookieFromResponse(optionsResponse);
  assert.ok(challengeCookie);

  const verification = await prisma.verification.findFirst({
    where: { value: { contains: options.challenge } },
    orderBy: { createdAt: "desc" },
  });
  assert.ok(verification);
  assert.ok(verification.expiresAt.getTime() > Date.now());

  const combinedCookie = `${signIn.cookie}; ${challengeCookie}`;
  const invalidResponse = await auth.api.verifyPasskeyRegistration({
    headers: new Headers({ cookie: combinedCookie }),
    body: { response: {} },
    asResponse: true,
  });
  assert.equal(invalidResponse.status, 400);
  assert.equal(await prisma.passkey.count({ where: { userId: user.id } }), 0);
});

test("passkeys: helpers de listado, renombrado y borrado respetan ownership y auditan sin claves", async () => {
  const owner = await createUser("owner");
  const other = await createUser("staff");
  const fixture = await createPasskeyFixture(owner.id, {
    name: "MacBook",
    credentialID: `cred-secret-${randomUUID()}`,
    publicKey: `public-key-secret-${randomUUID()}`,
  });
  const listed = await listUserPasskeys(owner.id);
  assert.equal(listed.length, 1);
  const serialized = JSON.stringify(listed);
  assert.equal(serialized.includes(fixture.credentialID), false);
  assert.equal(serialized.includes(fixture.publicKey), false);
  assert.equal("publicKey" in listed[0], false);
  assert.equal("credentialID" in listed[0], false);
  assert.equal("counter" in listed[0], false);
  assert.deepEqual(listed[0].transports, ["internal", "hybrid"]);

  assert.deepEqual(
    await renameUserPasskey({
      userId: other.id,
      passkeyId: fixture.id,
      name: "No autorizado",
    }),
    { updated: false },
  );
  const renamed = await renameUserPasskey({
    userId: owner.id,
    passkeyId: fixture.id,
    name: "MacBook personal",
    actorUserId: owner.id,
  });
  assert.equal(renamed.updated, true);
  assert.equal(renamed.passkey?.name, "MacBook personal");
  const renameAlert = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityId: owner.id,
      reason: "Clave de acceso renombrada",
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    (renameAlert.newValues as Record<string, unknown>).scope,
    "passkey_renamed",
  );

  assert.deepEqual(
    await deleteUserPasskey({ userId: other.id, passkeyId: fixture.id }),
    { removed: false },
  );
  assert.equal(
    await prisma.passkey.count({ where: { id: fixture.id } }),
    1,
  );
  const deleted = await deleteUserPasskey({
    userId: owner.id,
    passkeyId: fixture.id,
    actorUserId: owner.id,
  });
  assert.deepEqual(deleted, { removed: true, passkeyId: fixture.id });
  assert.equal(
    await prisma.passkey.count({ where: { id: fixture.id } }),
    0,
  );
  const removedAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityPasskeyRemoved,
      entityId: owner.id,
      reason: "Clave de acceso eliminada",
    },
    orderBy: { createdAt: "desc" },
  });
  const removedValues = removedAudit.newValues as Record<string, unknown>;
  assert.equal(removedValues.passkeyId, fixture.id);
  assert.equal(removedValues.passkeyName, "MacBook personal");
  assert.equal(
    removedValues.credentialIDHash,
    hashPasskeyCredentialId(fixture.credentialID),
  );
  assert.equal(removedValues.passkeyCount, 0);
  assert.equal(JSON.stringify(removedAudit).includes(fixture.credentialID), false);
  assert.equal(JSON.stringify(removedAudit).includes(fixture.publicKey), false);
  const removedAlert = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityId: owner.id,
      reason: "Clave de acceso eliminada",
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    (removedAlert.newValues as Record<string, unknown>).scope,
    "passkey_removed",
  );

  const credentialID = `cred-registered-${randomUUID()}`;
  const publicKey = `public-key-registered-${randomUUID()}`;
  await recordPasskeyRegistered({
    userId: owner.id,
    passkeyId: "pk-registered",
    passkeyName: "Llave nueva",
    credentialID,
    passkeyCount: 1,
  });
  const registeredAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityPasskeyRegistered,
      entityId: owner.id,
    },
    orderBy: { createdAt: "desc" },
  });
  const registeredValues = registeredAudit.newValues as Record<string, unknown>;
  assert.equal(registeredValues.passkeyId, "pk-registered");
  assert.equal(registeredValues.passkeyName, "Llave nueva");
  assert.equal(
    registeredValues.credentialIDHash,
    hashPasskeyCredentialId(credentialID),
  );
  assert.equal(JSON.stringify(registeredAudit).includes(credentialID), false);
  assert.equal(JSON.stringify(registeredAudit).includes(publicKey), false);

  await recordPasskeySignedIn({ userId: owner.id });
  const signedInAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityPasskeySignedIn,
      entityId: owner.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(signedInAudit.actorUserId, owner.id);
  assert.equal(
    (signedInAudit.newValues as Record<string, unknown>).scope,
    "passkey_login",
  );
  const signInAlert = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityId: owner.id,
      reason: "Nuevo inicio de sesión con clave de acceso",
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    (signInAlert.newValues as Record<string, unknown>).scope,
    "passkey_login",
  );
});

test("passkeys: endpoints de login existen; verify-authentication sin reto devuelve 400 y audita fallo", async () => {
  const base = authBaseUrl();
  const optionsResponse = await authGet(
    new Request(`${base}/api/auth/passkey/generate-authenticate-options`, {
      headers: { origin: base },
    }),
  );
  assert.equal(optionsResponse.status, 200);
  const options = (await optionsResponse.json()) as {
    challenge?: string;
    rpId?: string;
  };
  assert.ok(options.challenge);
  assert.equal(options.rpId, expectedRpId());

  const response = await authPost(
    new Request(`${base}/api/auth/passkey/verify-authentication`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ response: {} }),
    }),
  );
  assert.equal(response.status, 400);
  const alert = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityId: "/passkey/verify-authentication",
      reason: { contains: "Fallo de inicio de sesión con clave de acceso" },
    },
    orderBy: { createdAt: "desc" },
  });
  assert.equal((alert.newValues as Record<string, unknown>).method, "passkey");
});

test("passkeys: borrado por endpoint HTTP audita con ownership y sin exponer credencial", async () => {
  const user = await createUser("owner", PASSWORD);
  const signIn = await signInThroughHandler(user.email, PASSWORD);
  assert.equal(signIn.status, 200);
  const fixture = await createPasskeyFixture(user.id, {
    name: "Llave endpoint",
    credentialID: `cred-endpoint-${randomUUID()}`,
    publicKey: `public-key-endpoint-${randomUUID()}`,
  });
  const base = authBaseUrl();
  const response = await authPost(
    new Request(`${base}/api/auth/passkey/delete-passkey`, {
      method: "POST",
      headers: {
        cookie: signIn.cookie,
        "content-type": "application/json",
        origin: base,
      },
      body: JSON.stringify({ id: fixture.id }),
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(await prisma.passkey.count({ where: { id: fixture.id } }), 0);
  const audit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: AUDIT_EVENT_TYPES.securityPasskeyRemoved,
      entityId: user.id,
    },
    orderBy: { createdAt: "desc" },
  });
  const values = audit.newValues as Record<string, unknown>;
  assert.equal(values.passkeyId, fixture.id);
  assert.equal(
    values.credentialIDHash,
    hashPasskeyCredentialId(fixture.credentialID),
  );
  assert.equal(JSON.stringify(audit).includes(fixture.credentialID), false);
  assert.equal(JSON.stringify(audit).includes(fixture.publicKey), false);
});
