"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";

import {
  AUDIT_EVENT_TYPES,
  customerAuditActor,
  writeAuditEvent,
} from "../../domain/audit";
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  matchLocale,
} from "../../i18n/config";
import type { LocaleActionState } from "../../lib/i18n-action-types";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

/**
 * Cambia el idioma de la interfaz del usuario.
 *
 * - Valida que el locale esté soportado (`es` | `en`).
 * - Persiste la preferencia en `User.locale`, `Customer.locale` y
 *   `CustomerPreference.locale` cuando hay sesión (sin tocar timezone,
 *   moneda ni el formato regional de `BusinessSettings`).
 * - Fija la cookie `NEXT_LOCALE` (lectura solo servidor) durante un año.
 * - Audita únicamente `{ locale }`, sin PII.
 */
export async function setLocaleAction(
  _previous: LocaleActionState,
  formData: FormData,
): Promise<LocaleActionState> {
  const locale = matchLocale(formData.get("locale"));
  if (!locale) {
    return { status: "error" };
  }

  try {
    const user = await getCurrentUser();
    if (user) {
      await prisma.$transaction(async (tx) => {
        const [storedUser, customer] = await Promise.all([
          tx.user.findUnique({
            where: { id: user.id },
            select: { locale: true },
          }),
          tx.customer.findUnique({
            where: { userId: user.id },
            select: { id: true, locale: true },
          }),
        ]);

        await tx.user.update({
          where: { id: user.id },
          data: { locale },
        });

        if (customer) {
          await tx.customer.update({
            where: { id: customer.id },
            data: { locale },
          });
          await tx.customerPreference.upsert({
            where: { customerId: customer.id },
            update: { locale },
            create: { customerId: customer.id, locale },
          });

          if (storedUser?.locale !== locale || customer.locale !== locale) {
            await writeAuditEvent(tx, {
              eventType: AUDIT_EVENT_TYPES.customerProfileUpdated,
              entityType: "Customer",
              entityId: customer.id,
              actor: customerAuditActor(user.id, "web"),
              reason: "Idioma de la cuenta actualizado",
              oldValues: { locale: customer.locale },
              newValues: { locale },
              customerVisible: false,
            });
          }
        } else if (storedUser?.locale !== locale) {
          await writeAuditEvent(tx, {
            eventType: AUDIT_EVENT_TYPES.settingsUpdated,
            entityType: "User",
            entityId: user.id,
            actor: {
              type: user.role === "customer" ? "customer" : "admin",
              userId: user.id,
              role: user.role,
              channel: "web",
            },
            oldValues: { locale: storedUser?.locale ?? null },
            newValues: { locale },
            customerVisible: false,
          });
        }
      });
    }
  } catch {
    return { status: "error" };
  }

  const cookieStore = await cookies();
  const requestHeaders = await headers();
  const isHttps = requestHeaders.get("x-forwarded-proto") === "https";
  cookieStore.set(LOCALE_COOKIE, locale, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    secure: isHttps,
  });

  revalidatePath("/", "layout");
  return { status: "success", locale };
}
