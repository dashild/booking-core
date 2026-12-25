import assert from "node:assert/strict";
import test from "node:test";

import {
  claimNeedsReview,
  hashIdentityVerificationCode,
  hashIdentityVerificationToken,
  isVerifiedIdentityLink,
  canManageCustomerIdentity,
  mergeRequiresDualConfirmation,
} from "../../src/domain/customer-identity";

test("permisos de identidad: solo propietario y recepción", () => {
  assert.equal(canManageCustomerIdentity("owner"), true);
  assert.equal(canManageCustomerIdentity("receptionist"), true);
  assert.equal(canManageCustomerIdentity("staff"), false);
  assert.equal(canManageCustomerIdentity("customer"), false);
  assert.equal(canManageCustomerIdentity(null), false);
});

test("evidencia de vínculo manual: cuenta verificada y contacto verificado", () => {
  assert.equal(
    isVerifiedIdentityLink({
      userEmailVerified: true,
      contactVerifiedAt: new Date(),
    }),
    true,
  );
  assert.equal(
    isVerifiedIdentityLink({
      userEmailVerified: false,
      contactVerifiedAt: new Date(),
    }),
    false,
  );
  assert.equal(
    isVerifiedIdentityLink({
      userEmailVerified: true,
      contactVerifiedAt: null,
    }),
    false,
  );
});

test("fusión de dos cuentas distintas siempre requiere doble confirmación", () => {
  assert.equal(
    mergeRequiresDualConfirmation({ userId: "user-a" }, { userId: "user-b" }),
    true,
  );
  assert.equal(
    mergeRequiresDualConfirmation({ userId: null }, { userId: "user-b" }),
    false,
  );
  assert.equal(
    mergeRequiresDualConfirmation({ userId: "user-a" }, { userId: null }),
    false,
  );
  assert.equal(
    mergeRequiresDualConfirmation({ userId: null }, { userId: null }),
    false,
  );
});

test("reclamación: cualquier otra ficha con contacto compartido exige revisión", () => {
  assert.equal(claimNeedsReview([]), false);
  assert.equal(claimNeedsReview(["customer-other"]), true);
});

test("hash de OTP y token de identidad: determinista, vinculado al id y no reversible", () => {
  const id = "verification-1";
  const first = hashIdentityVerificationCode(id, "123456");
  const second = hashIdentityVerificationCode(id, "123456");
  assert.equal(first, second);
  assert.notEqual(first, "123456");
  assert.equal(first.length, 64);
  assert.notEqual(first, hashIdentityVerificationCode(id, "654321"));
  assert.notEqual(
    first,
    hashIdentityVerificationCode("verification-2", "123456"),
  );
  const tokenHash = hashIdentityVerificationToken("raw-token");
  assert.equal(tokenHash.length, 64);
  assert.notEqual(tokenHash, "raw-token");
});
