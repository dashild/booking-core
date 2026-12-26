import assert from "node:assert/strict";
import test from "node:test";

import {
  PasskeySecurityError,
  hashPasskeyCredentialId,
  normalizePasskeyName,
  parsePasskeyTransports,
  passkeyToDTO,
  validatePasskeyName,
} from "../../src/lib/passkey-security";
import { isWebAuthnSupported } from "../../src/lib/webauthn";

test("passkey-security: DTO minimizado sin publicKey ni credentialID", () => {
  const dto = passkeyToDTO({
    id: "pk-1",
    name: "Portátil",
    deviceType: "singleDevice",
    backedUp: false,
    transports: "internal, hybrid,,",
    createdAt: new Date("2026-12-26T10:00:00.000Z"),
    aaguid: "00000000-0000-0000-0000-000000000000",
  });
  assert.deepEqual(Object.keys(dto).sort(), [
    "aaguid",
    "backedUp",
    "createdAt",
    "deviceType",
    "id",
    "name",
    "transports",
  ]);
  assert.deepEqual(dto.transports, ["internal", "hybrid"]);
  assert.equal("publicKey" in dto, false);
  assert.equal("credentialID" in dto, false);
  assert.equal("counter" in dto, false);
});

test("passkey-security: hash SHA-256 de credentialID y utilidades puras", () => {
  const credentialID = "credential-id-secreto";
  const hash = hashPasskeyCredentialId(credentialID);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(hash, hashPasskeyCredentialId(credentialID));
  assert.notEqual(hash, hashPasskeyCredentialId(`${credentialID}-otro`));
  assert.equal(hash.includes(credentialID), false);

  assert.deepEqual(parsePasskeyTransports("internal,hybrid"), [
    "internal",
    "hybrid",
  ]);
  assert.deepEqual(parsePasskeyTransports(null), []);
  assert.equal(normalizePasskeyName("  Mi llave  "), "Mi llave");
  assert.equal(validatePasskeyName("  Mi llave  "), "Mi llave");
  assert.throws(
    () => validatePasskeyName("   "),
    (error: unknown) => error instanceof PasskeySecurityError,
  );
  assert.throws(
    () => validatePasskeyName("x".repeat(101)),
    (error: unknown) => error instanceof PasskeySecurityError,
  );
});

test("passkey-security: detección WebAuthn devuelve false fuera del navegador", () => {
  assert.equal(isWebAuthnSupported("get"), false);
  assert.equal(isWebAuthnSupported("create"), false);
});
