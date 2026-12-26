import assert from "node:assert/strict";
import test from "node:test";

import { resolveRecipientLocale } from "../../src/domain/notification-preferences";
import { resolveTransactionalEmailLocale } from "../../src/lib/transactional-email-locale";

test("emails transaccionales: locale explícito y fallback de negocio a es", async () => {
  assert.equal(await resolveTransactionalEmailLocale({ locale: "en-US" }), "en");
  assert.equal(await resolveTransactionalEmailLocale({ locale: "es-ES" }), "es");
  assert.equal(
    await resolveRecipientLocale({ businessLocale: "en-US" }),
    "en",
  );
  assert.equal(
    await resolveRecipientLocale({ businessLocale: "fr-FR" }),
    "es",
  );
  assert.equal(
    await resolveRecipientLocale({ businessLocale: null }),
    "es",
  );
});
