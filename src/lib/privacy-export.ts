import { createHash, randomBytes } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  getPrimaryCustomerEmail,
  getPrimaryCustomerPhone,
} from "../domain/customer-contacts";
import { prisma } from "./prisma";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const PRIVACY_EXPORT_TOKEN_KIND = "privacy_export";
export const PRIVACY_EXPORT_DEFAULT_TTL_MINUTES = 15;
export const PRIVACY_EXPORT_MAX_TTL_MINUTES = 120;

export type PrivacyExportErrorCode =
  | "invalid"
  | "expired"
  | "consumed"
  | "revoked"
  | "not_found"
  | "conflict";

export class PrivacyExportError extends Error {
  constructor(
    message: string,
    readonly code: PrivacyExportErrorCode = "invalid",
  ) {
    super(message);
    this.name = "PrivacyExportError";
  }
}

export function hashPrivacyExportToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/**
 * TTL corto para enlaces de exportación. Por defecto 15 minutos; configurable
 * con `PRIVACY_EXPORT_TTL_MINUTES` o por llamada, acotado a un máximo seguro.
 */
export function resolvePrivacyExportTtlMinutes(options: {
  ttlMinutes?: number | null;
  env?: { readonly PRIVACY_EXPORT_TTL_MINUTES?: string };
} = {}): number {
  const fromCall =
    typeof options.ttlMinutes === "number" && Number.isFinite(options.ttlMinutes)
      ? Math.trunc(options.ttlMinutes)
      : null;
  if (fromCall !== null && fromCall > 0) {
    return Math.min(fromCall, PRIVACY_EXPORT_MAX_TTL_MINUTES);
  }
  const rawEnv = (options.env ?? process.env).PRIVACY_EXPORT_TTL_MINUTES;
  const parsed = rawEnv ? Number.parseInt(rawEnv, 10) : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.min(parsed, PRIVACY_EXPORT_MAX_TTL_MINUTES);
  }
  return PRIVACY_EXPORT_DEFAULT_TTL_MINUTES;
}

export function resolvePrivacyExportTtlMs(options: {
  ttlMinutes?: number | null;
  env?: { readonly PRIVACY_EXPORT_TTL_MINUTES?: string };
} = {}): number {
  return resolvePrivacyExportTtlMinutes(options) * 60_000;
}

export interface IssuedPrivacyExportToken {
  token: string;
  tokenId: string;
  tokenHash: string;
  expiresAt: Date;
  customerId: string;
  requestId: string | null;
}

/**
 * Crea un token de exportación de un solo uso. Solo se guarda el hash SHA-256;
 * el token en claro se devuelve una vez y nunca se persiste ni se audita.
 */
export async function issuePrivacyExportToken(
  db: DbClient,
  input: {
    customerId: string;
    actorUserId: string;
    requestId?: string | null;
    ttlMinutes?: number | null;
    now?: Date;
    mode?: "self_service" | "admin" | "privacy_request";
  },
): Promise<IssuedPrivacyExportToken> {
  const now = input.now ?? new Date();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashPrivacyExportToken(token);
  const expiresAt = new Date(
    now.getTime() +
      resolvePrivacyExportTtlMs({ ttlMinutes: input.ttlMinutes ?? null }),
  );
  const filters: Prisma.InputJsonObject = {
    customerId: input.customerId,
    requestId: input.requestId ?? null,
    mode: input.mode ?? "self_service",
    version: 1,
  };
  const created = await db.csvExportToken.create({
    data: {
      tokenHash,
      actorUserId: input.actorUserId,
      kind: PRIVACY_EXPORT_TOKEN_KIND,
      columns: ["json"],
      filters,
      expiresAt,
      createdAt: now,
    },
    select: { id: true },
  });
  return {
    token,
    tokenId: created.id,
    tokenHash,
    expiresAt,
    customerId: input.customerId,
    requestId: input.requestId ?? null,
  };
}

/**
 * Revoca cualquier exportación de privacidad activa emitida para un cliente o
 * por una cuenta concreta. Se usa al anonimizar.
 */
export async function revokePrivacyExportTokensForCustomer(
  db: DbClient,
  input: { customerId: string; userId?: string | null; now?: Date },
): Promise<number> {
  const now = input.now ?? new Date();
  const tokens = await db.csvExportToken.findMany({
    where: {
      kind: PRIVACY_EXPORT_TOKEN_KIND,
      revokedAt: null,
      consumedAt: null,
    },
    select: { id: true, filters: true, actorUserId: true },
  });
  const ids = tokens
    .filter((row) => {
      if (input.userId && row.actorUserId === input.userId) return true;
      const filters =
        row.filters && typeof row.filters === "object" && !Array.isArray(row.filters)
          ? (row.filters as Record<string, unknown>)
          : {};
      return filters.customerId === input.customerId;
    })
    .map((row) => row.id);
  if (ids.length === 0) return 0;
  const updated = await db.csvExportToken.updateMany({
    where: { id: { in: ids }, revokedAt: null },
    data: { revokedAt: now },
  });
  return updated.count;
}

/**
 * Construye la exportación JSON completa de un cliente y su historial SIN
 * notas internas (`Customer.internalNotes`, `Booking.internalNotes`,
 * `Series.internalNotes`) ni PII de terceros (beneficiarios, participantes de
 * plazas, otras fichas o cuentas). No incluye secretos, sesiones, tokens ni
 * hashes de verificación.
 *
 * Formato v2 (modelo único): los contactos primarios se resuelven desde
 * `CustomerContact`; las reservas exportan `items` con sus snapshots,
 * `envelope`, `allocations` y `gaps` en lugar de columnas legacy eliminadas.
 */
export async function buildCustomerPrivacyExport(
  customerId: string,
  options: { db?: DbClient; now?: Date } = {},
) {
  const db = options.db ?? prisma;
  const now = options.now ?? new Date();
  const customer = await db.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      active: true,
      identityStatus: true,
      onlineBookingBlocked: true,
      onlineBookingBlockedUntil: true,
      onlineBookingBlockedAt: true,
      locale: true,
      createdAt: true,
      updatedAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          locale: true,
          createdAt: true,
        },
      },
      contacts: {
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        select: {
          id: true,
          type: true,
          value: true,
          isPrimary: true,
          verifiedAt: true,
          verificationSource: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      consents: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          version: true,
          granted: true,
          source: true,
          evidence: true,
          acceptedAt: true,
          withdrawnAt: true,
          createdAt: true,
          updatedAt: true,
          definition: {
            select: {
              slug: true,
              purpose: true,
              version: true,
              title: true,
            },
          },
        },
      },
      preference: {
        select: {
          locale: true,
          channelEmail: true,
          channelInApp: true,
          remindersEnabled: true,
          securityAlerts: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      customFieldValues: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          value: true,
          createdAt: true,
          updatedAt: true,
          definition: {
            select: {
              key: true,
              label: true,
              type: true,
              visibleToCustomer: true,
            },
          },
        },
      },
      bookings: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          reference: true,
          commercialStatus: true,
          fulfillmentStatus: true,
          source: true,
          priceCents: true,
          currency: true,
          policySnapshot: true,
          customerNotes: true,
          cancellationReason: true,
          cancelledAt: true,
          guestVerificationRequired: true,
          guestEmailVerifiedAt: true,
          guestVerificationExpiresAt: true,
          createdAt: true,
          updatedAt: true,
          items: {
            orderBy: [{ order: "asc" }],
            select: {
              id: true,
              order: true,
              serviceId: true,
              variantId: true,
              staffId: true,
              serviceNameSnapshot: true,
              staffNameSnapshot: true,
              startsAt: true,
              endsAt: true,
              originalStartsAt: true,
              originalEndsAt: true,
              actualStartedAt: true,
              actualEndedAt: true,
              interruptedAt: true,
              interruptionReason: true,
              durationMinutes: true,
              bufferBeforeMinutes: true,
              bufferAfterMinutes: true,
              gapMinutes: true,
              priceCents: true,
              currency: true,
              policySnapshot: true,
              fulfillment: true,
              cancelledAt: true,
              cancellationReason: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          envelope: {
            select: {
              staffId: true,
              envelopeFrom: true,
              envelopeUntil: true,
              gapMinutes: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          allocations: {
            orderBy: [{ occupiedFrom: "asc" }, { id: "asc" }],
            select: {
              id: true,
              bookingItemId: true,
              staffId: true,
              occupiedFrom: true,
              occupiedUntil: true,
              releasedAt: true,
              releaseReason: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          gaps: {
            orderBy: [{ startsAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              staffId: true,
              startsAt: true,
              endsAt: true,
              releasedAt: true,
              reason: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          events: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              type: true,
              actor: true,
              fromStartsAt: true,
              toStartsAt: true,
              reason: true,
              createdAt: true,
            },
          },
          notifications: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              kind: true,
              recipient: true,
              subject: true,
              text: true,
              html: true,
              status: true,
              attempts: true,
              sentAt: true,
              createdAt: true,
            },
          },
        },
      },
      series: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          customerNotes: true,
          frequency: true,
          intervalCount: true,
          startDate: true,
          endDate: true,
          count: true,
          timeOfDayMinute: true,
          durationMinutes: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          service: { select: { id: true, name: true } },
          staff: { select: { id: true, firstName: true, lastName: true } },
        },
      },
      groupSessionEnrollments: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          sessionId: true,
          status: true,
          seatsCount: true,
          totalPriceCents: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
          session: {
            select: {
              id: true,
              name: true,
              startsAt: true,
              endsAt: true,
              priceCents: true,
              currency: true,
            },
          },
          seats: {
            orderBy: [{ seatNumber: "asc" }],
            select: { seatNumber: true, status: true },
          },
        },
      },
      waitlistEntries: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          guestName: true,
          guestPhone: true,
          guestEmail: true,
          targetType: true,
          preferredDateFrom: true,
          preferredDateTo: true,
          preferredTimeFrom: true,
          preferredTimeTo: true,
          partySize: true,
          status: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!customer) {
    throw new PrivacyExportError("Cliente no encontrado.", "not_found");
  }

  const userId = customer.user?.id ?? null;
  const internalNotifications = await db.internalNotification.findMany({
    where: {
      OR: [
        { customerId: customer.id },
        ...(userId ? [{ userId }] : []),
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      kind: true,
      title: true,
      body: true,
      metadata: true,
      readAt: true,
      dismissedAt: true,
      createdAt: true,
    },
  });

  // Nota: se omiten deliberadamente `Customer.internalNotes`,
  // `Booking.internalNotes`, `Series.internalNotes`, `BookingBeneficiary`
  // (PII de terceros), `GroupSessionSeat.participantName`, `onlineBookingBlockReason`,
  // bloqueos internos y cualquier token/hash de verificación.
  const primaryPhone = getPrimaryCustomerPhone(customer.contacts);
  const primaryEmail = getPrimaryCustomerEmail(customer.contacts);

  return {
    format: "booking-core-customer-privacy-export",
    version: 2,
    generatedAt: now.toISOString(),
    customer: {
      id: customer.id,
      firstName: customer.firstName,
      lastName: customer.lastName,
      phone: primaryPhone,
      email: primaryEmail,
      active: customer.active,
      identityStatus: customer.identityStatus,
      onlineBookingBlocked: customer.onlineBookingBlocked,
      onlineBookingBlockedUntil: customer.onlineBookingBlockedUntil,
      onlineBookingBlockedAt: customer.onlineBookingBlockedAt,
      locale: customer.locale,
      createdAt: customer.createdAt,
      updatedAt: customer.updatedAt,
    },
    account: customer.user ?? null,
    contacts: customer.contacts,
    consents: customer.consents,
    preference: customer.preference,
    customFields: customer.customFieldValues,
    bookings: customer.bookings,
    series: customer.series,
    groupSessionEnrollments: customer.groupSessionEnrollments,
    waitlistEntries: customer.waitlistEntries,
    notifications: {
      booking: customer.bookings.flatMap((booking) => booking.notifications),
      internal: internalNotifications,
    },
  };
}

export type CustomerPrivacyExport = Awaited<
  ReturnType<typeof buildCustomerPrivacyExport>
>;

export interface ConsumedPrivacyExport {
  tokenId: string;
  customerId: string;
  actorUserId: string;
  requestId: string | null;
  expiresAt: Date;
  consumedAt: Date;
  exportData: CustomerPrivacyExport;
}

/**
 * Consume un token de exportación de forma atómica y de un solo uso. El
 * `UPDATE ... WHERE consumedAt IS NULL` condicional garantiza que dos
 * peticiones concurrentes no puedan descargar el mismo enlace.
 */
export async function consumePrivacyExportToken(
  rawToken: string,
  options: { now?: Date } = {},
): Promise<ConsumedPrivacyExport> {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (token.length < 20 || token.length > 256) {
    throw new PrivacyExportError("Enlace no válido o caducado.", "invalid");
  }
  const now = options.now ?? new Date();
  const tokenHash = hashPrivacyExportToken(token);
  return prisma.$transaction(async (tx) => {
    const row = await tx.csvExportToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        kind: true,
        actorUserId: true,
        filters: true,
        expiresAt: true,
        revokedAt: true,
        consumedAt: true,
      },
    });
    if (!row || row.kind !== PRIVACY_EXPORT_TOKEN_KIND) {
      throw new PrivacyExportError("Enlace no válido o caducado.", "invalid");
    }
    if (row.revokedAt) {
      throw new PrivacyExportError("Enlace no válido o caducado.", "revoked");
    }
    if (row.consumedAt) {
      throw new PrivacyExportError("Enlace no válido o caducado.", "consumed");
    }
    if (row.expiresAt.getTime() <= now.getTime()) {
      throw new PrivacyExportError("Enlace no válido o caducado.", "expired");
    }
    const claimed = await tx.csvExportToken.updateMany({
      where: {
        id: row.id,
        kind: PRIVACY_EXPORT_TOKEN_KIND,
        consumedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });
    if (claimed.count !== 1) {
      throw new PrivacyExportError("Enlace no válido o caducado.", "consumed");
    }
    const filters =
      row.filters && typeof row.filters === "object" && !Array.isArray(row.filters)
        ? (row.filters as Record<string, unknown>)
        : {};
    const customerId =
      typeof filters.customerId === "string" ? filters.customerId : null;
    if (!customerId) {
      throw new PrivacyExportError("Enlace no válido o caducado.", "invalid");
    }
    const requestId =
      typeof filters.requestId === "string" ? filters.requestId : null;
    const exportData = await buildCustomerPrivacyExport(customerId, {
      db: tx,
      now,
    });
    return {
      tokenId: row.id,
      customerId,
      actorUserId: row.actorUserId,
      requestId,
      expiresAt: row.expiresAt,
      consumedAt: now,
      exportData,
    };
  });
}

export function privacyExportResponse(payload: unknown, filename: string) {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Cache-Control": "no-store, max-age=0",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export function privacyExportErrorResponse() {
  return new Response(
    JSON.stringify({
      ok: false,
      error: "Enlace no válido o caducado.",
    }),
    {
      status: 404,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}
