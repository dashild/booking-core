import type { Prisma, PrismaClient } from "@prisma/client";

import { matchLocale, type AppLocale } from "../i18n/config";
import { resolveRecipientLocale } from "../domain/notification-preferences";
import { prisma } from "./prisma";

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface TransactionalEmailLocaleInput {
  email?: string | null;
  userId?: string | null;
  customerId?: string | null;
  /** Override explícito (si es un locale soportado). */
  locale?: string | null;
  /** Locale regional del negocio, si ya se cargó. */
  businessLocale?: string | null;
  db?: DbClient;
}

/**
 * Resuelve el idioma de un email transaccional con la misma precedencia que
 * las notificaciones: destinatario (Customer.locale + preferencia + User.locale)
 * → locale del negocio → `es`. No usa el locale del panel/operador.
 */
export async function resolveTransactionalEmailLocale(
  input: TransactionalEmailLocaleInput,
): Promise<AppLocale> {
  const explicit = matchLocale(input.locale);
  if (explicit) return explicit;

  const db = input.db ?? prisma;
  let businessLocale = input.businessLocale;
  if (businessLocale === undefined) {
    const settings = await db.businessSettings.findUnique({
      where: { id: 1 },
      select: { locale: true },
    });
    businessLocale = settings?.locale ?? null;
  }

  let customer: {
    locale: string | null;
    preference?: { locale: string | null } | null;
    user?: { locale: string | null } | null;
  } | null = null;
  let user: { locale: string | null } | null = null;

  if (input.customerId) {
    customer = await db.customer.findUnique({
      where: { id: input.customerId },
      select: {
        locale: true,
        preference: { select: { locale: true } },
        user: { select: { locale: true } },
      },
    });
    if (customer?.user) user = customer.user;
  } else if (input.userId) {
    const row = await db.user.findUnique({
      where: { id: input.userId },
      select: {
        locale: true,
        customer: {
          select: {
            locale: true,
            preference: { select: { locale: true } },
          },
        },
      },
    });
    if (row) {
      user = { locale: row.locale };
      customer = row.customer;
    }
  } else if (input.email?.trim()) {
    const email = input.email.trim().toLowerCase();
    const userRow = await db.user.findUnique({
      where: { email },
      select: {
        locale: true,
        customer: {
          select: {
            locale: true,
            preference: { select: { locale: true } },
          },
        },
      },
    });
    if (userRow) {
      user = { locale: userRow.locale };
      customer = userRow.customer;
    }
    if (!customer) {
      const customerRow = await db.customer.findFirst({
        where: {
          contacts: {
            some: {
              type: "email",
              isPrimary: true,
              value: { equals: email, mode: "insensitive" },
            },
          },
        },
        orderBy: { createdAt: "asc" },
        select: {
          locale: true,
          preference: { select: { locale: true } },
          user: { select: { locale: true } },
        },
      });
      if (customerRow) {
        customer = {
          locale: customerRow.locale,
          preference: customerRow.preference,
        };
        if (!user && customerRow.user) user = customerRow.user;
      }
    }
  }

  return resolveRecipientLocale({
    customer,
    user,
    businessLocale,
    db,
  });
}
