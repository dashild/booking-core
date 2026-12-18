import type { CurrentUser } from "@dashild/core";
import type { WriteHooks } from "@dashild/core/server";

import {
  normalizeOptionalEmail,
  normalizePhone,
} from "../domain/phone";

const PHONE_ERROR =
  "Introduce un teléfono válido, con prefijo si procede.";

function normalizeContact(
  values: Record<string, unknown>,
  options: { requirePhone: boolean },
) {
  const next: Record<string, unknown> = { ...values };

  if ("email" in values) {
    next.email = normalizeOptionalEmail(values.email);
  }

  const rawPhone = values.phone;
  const hasPhone = typeof rawPhone === "string" && rawPhone.trim() !== "";
  if (hasPhone) {
    const phone = normalizePhone(rawPhone);
    if (!phone) {
      return { ok: false as const, fieldErrors: { phone: [PHONE_ERROR] } };
    }
    next.phone = phone;
  } else if (options.requirePhone) {
    return { ok: false as const, fieldErrors: { phone: [PHONE_ERROR] } };
  }

  return { values: next };
}

/**
 * Server-only write hooks. They normalize contacts before validation and also
 * cover CSV import, replacing the old hand-written normalization in saveResource.
 */
export const writeHooks: WriteHooks<CurrentUser> = {
  Customer: {
    beforeSave: ({ values }) => normalizeContact(values, { requirePhone: true }),
  },
  Staff: {
    beforeSave: ({ values }) => normalizeContact(values, { requirePhone: false }),
  },
};
