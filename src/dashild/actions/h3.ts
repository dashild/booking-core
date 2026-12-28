import { z } from "zod";

import type { ActionHandler, CurrentUser } from "@dashild/core";

import { auditRoleFromUser, resolveAuditActor } from "../../domain/audit";
import { BookingError } from "../../domain/booking-error";
import { changeBookingTerms } from "../../domain/booking-quote";
import {
  createVariantAdmin,
  saveCatalogStaffService,
  saveStaffServiceVariantAdmin,
} from "../../domain/catalog-admin";
import { createGroupSession } from "../../domain/group-sessions";
import {
  analyzeScheduleImpact,
  createScheduleException,
  createScheduleRule,
  createScheduleSeason,
} from "../../domain/h3-schedules";
import {
  cancelBookingItem,
  releaseInternalHole,
} from "../../domain/partial-booking";
import { localTimeToInstant } from "../../domain/time";
import { createSeries, previewSeries } from "../../domain/series";
import { parseTimeInput } from "../../domain/settings";
import {
  createResourceAdmin,
  saveServiceResourceRequirement,
} from "../../domain/resources";
import { createWaitlistEntry } from "../../domain/waitlist";
import { currentUserCan } from "../../domain/rbac";
import { prisma } from "../../lib/prisma";
import { StepUpRequiredError } from "../../domain/auth-security";
import { assertPanelActionSecurity } from "../../lib/auth-security";

async function stepUpError(
  user: CurrentUser,
): Promise<{ ok: false; message: string } | null> {
  try {
    await assertPanelActionSecurity(user);
    return null;
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof Error && "code" in error && error.code === "MFA_ENROLLMENT_REQUIRED") {
      return { ok: false, message: error.message };
    }
    console.error("No se pudo comprobar la reautenticación en acción de agenda/servicio", {
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      message:
        "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.",
    };
  }
}

function errorResponse(error: unknown, fallback: string): {
  ok: false;
  message: string;
} {
  if (error instanceof BookingError) {
    return { ok: false, message: error.message };
  }
  console.error(fallback, {
    error: error instanceof Error ? error.message : String(error),
  });
  return { ok: false, message: fallback };
}

function parseDateValue(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    throw new BookingError(`${label} no es válida.`, "invalid");
  }
  return value.trim();
}

function parseMinuteValue(value: unknown, label: string): number {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value !== "string") {
    throw new BookingError(`${label} no es válida.`, "invalid");
  }
  const parsed = parseTimeInput(value.trim());
  if (parsed === null) {
    throw new BookingError(`${label} debe tener formato HH:MM.`, "invalid");
  }
  return parsed;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function nullableInt(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) return null;
  return parsed;
}

async function timezoneOf(): Promise<string> {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  return settings?.timezone ?? "Europe/Madrid";
}

export const h3BookingActions: Record<string, ActionHandler<CurrentUser>> = {
  downloadIcs: async ({ id }) => {
    if (!id) return { ok: false, message: "Reserva no válida." };
    return { ok: true, message: "Descargando calendario.", href: `/api/ics/booking/${id}` };
  },
  changeBookingTerms: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Reserva no válida." };
    const parsed = z
      .object({
        staffId: z.string().trim().optional(),
        serviceId: z.string().trim().optional(),
        variantId: z.string().trim().optional(),
        packId: z.string().trim().optional(),
        date: z.string().optional(),
        time: z.string().optional(),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa los datos." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const hasDate = Boolean(parsed.data.date);
      const hasTime = Boolean(parsed.data.time);
      if (hasDate !== hasTime) {
        return { ok: false, message: "Indica fecha y hora juntas para mover la reserva." };
      }
      let startsAt: Date | null = null;
      if (hasDate && hasTime) {
        const date = parseDateValue(parsed.data.date, "La fecha");
        const minute = parseMinuteValue(parsed.data.time, "La hora");
        startsAt = localTimeToInstant(date, minute, await timezoneOf());
      }
      const variantId = optionalString(parsed.data.variantId);
      const serviceId = optionalString(parsed.data.serviceId);
      const updated = await changeBookingTerms({
        bookingId: id,
        actor: await resolveAuditActor(prisma, {
          actorUserId: user.id,
          actorRole: auditRoleFromUser(user),
          channel: "panel",
        }),
        staffId: optionalString(parsed.data.staffId),
        ...(serviceId
          ? { items: [{ serviceId, variantId, quantity: 1 }] }
          : variantId
            ? { variantId }
            : {}),
        packId: optionalString(parsed.data.packId),
        startsAt,
      });
      return {
        ok: true,
        message: `Condiciones actualizadas: ${updated.startsAt.toLocaleString("es-ES")}, ${updated.durationMinutes} min, ${(updated.priceCents / 100).toFixed(2)} €.`,
      };
    } catch (error) {
      return errorResponse(error, "No se pudieron cambiar las condiciones de la reserva.");
    }
  },
  cancelBookingItem: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Reserva no válida." };
    const parsed = z
      .object({
        itemId: z.string().trim().optional(),
        order: z.coerce.number().int().min(1).optional(),
        reason: z.string().trim().min(1, "Indica el motivo de la cancelación.").max(1000),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa los datos.",
      };
    }
    try {
      const result = await cancelBookingItem({
        bookingId: id,
        itemId: parsed.data.itemId || null,
        order: parsed.data.order ?? null,
        actorUserId: user.id,
        actorRole: auditRoleFromUser(user),
        reason: parsed.data.reason,
      });
      return {
        ok: true,
        message:
          result.remainingItems === 0
            ? "Último item cancelado: la reserva queda cancelada."
            : `Item cancelado. Quedan ${result.remainingItems} items.${
                result.gap ? " Se creó un hueco interno." : ""
              }`,
      };
    } catch (error) {
      return errorResponse(error, "No se pudo cancelar el item.");
    }
  },
  releaseInternalHole: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Reserva no válida." };
    const parsed = z
      .object({
        gapId: z.string().trim().min(1, "Indica el hueco a liberar."),
        reason: z.string().trim().min(1, "Indica el motivo de la liberación.").max(1000),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa los datos.",
      };
    }
    try {
      await releaseInternalHole({
        bookingId: id,
        gapId: parsed.data.gapId,
        actorUserId: user.id,
        actorRole: auditRoleFromUser(user),
        reason: parsed.data.reason,
        confirm: true,
      });
      return { ok: true, message: "Hueco interno liberado y auditado." };
    } catch (error) {
      return errorResponse(error, "No se pudo liberar el hueco interno.");
    }
  },
};

export const h3ServiceActions: Record<string, ActionHandler<CurrentUser>> = {
  createGroupSession: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Servicio no válido." };
    const parsed = z
      .object({
        name: z.string().trim().min(1, "El nombre de la sesión es obligatorio.").max(160),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida."),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora de inicio no válida."),
        endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora de fin no válida."),
        capacityMax: z.coerce.number().int().min(1).max(500),
        capacityMin: z.coerce.number().int().min(1).max(500).optional().or(z.literal("").transform(() => undefined)),
        priceMode: z.enum(["per_place", "fixed"]).default("per_place"),
        priceCents: z.coerce.number().int().min(0),
        visibility: z.enum(["open", "private"]).default("open"),
        staffId: z.string().trim().optional(),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa los datos de la sesión.",
      };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const timezone = await timezoneOf();
      const startMinute = parseTimeInput(parsed.data.startTime);
      const endMinute = parseTimeInput(parsed.data.endTime);
      if (startMinute === null || endMinute === null || endMinute <= startMinute) {
        return { ok: false, message: "El horario de la sesión no es válido." };
      }
      const startsAt = localTimeToInstant(parsed.data.date, startMinute, timezone);
      const endsAt = localTimeToInstant(parsed.data.date, endMinute, timezone);
      const row = await createGroupSession({
        name: parsed.data.name,
        serviceId: id,
        staffId: parsed.data.staffId || null,
        startsAt,
        endsAt,
        capacityMin: parsed.data.capacityMin ?? null,
        capacityMax: parsed.data.capacityMax,
        priceMode: parsed.data.priceMode,
        priceCents: parsed.data.priceCents,
        visibility: parsed.data.visibility,
        actorUserId: user.id,
      });
      return { ok: true, message: `Sesión creada (${row.id}).` };
    } catch (error) {
      return errorResponse(error, "No se pudo crear la sesión grupal.");
    }
  },
  createScheduleRule: async ({ values, user }) => {
    const parsed = z
      .object({
        scopeType: z.enum(["BUSINESS", "STAFF", "RESOURCE"]).default("BUSINESS"),
        staffId: z.string().trim().optional(),
        resourceId: z.string().trim().optional(),
        dayOfWeek: z.coerce.number().int().min(0).max(6),
        openTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora de apertura no válida."),
        closeTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora de cierre no válida."),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la regla." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const opensMinute = parseTimeInput(parsed.data.openTime);
      const closesMinute = parseTimeInput(parsed.data.closeTime);
      if (opensMinute === null || closesMinute === null || opensMinute >= closesMinute) {
        return { ok: false, message: "La franja de la regla no es válida." };
      }
      if (
        parsed.data.scopeType === "STAFF" &&
        !parsed.data.staffId
      ) {
        return { ok: false, message: "La regla STAFF necesita staffId." };
      }
      if (
        parsed.data.scopeType === "RESOURCE" &&
        !parsed.data.resourceId
      ) {
        return { ok: false, message: "La regla RESOURCE necesita resourceId." };
      }
      const row = await createScheduleRule({
        scopeType: parsed.data.scopeType,
        staffId: parsed.data.staffId || null,
        resourceId: parsed.data.resourceId || null,
        dayOfWeek: parsed.data.dayOfWeek,
        opensMinute,
        closesMinute,
        actorUserId: user.id,
      });
      return { ok: true, message: `Regla semanal creada (${row.id}).` };
    } catch (error) {
      return errorResponse(error, "No se pudo crear la regla semanal.");
    }
  },
  createScheduleException: async ({ values, user }) => {
    const parsed = z
      .object({
        scopeType: z.enum(["BUSINESS", "STAFF", "RESOURCE"]).default("BUSINESS"),
        staffId: z.string().trim().optional(),
        resourceId: z.string().trim().optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida."),
        kind: z.enum(["closed", "open"]).default("closed"),
        openTime: z.string().optional(),
        closeTime: z.string().optional(),
        reason: z.string().trim().min(1, "El motivo es obligatorio.").max(500),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la excepción." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      let opensMinute: number | null = null;
      let closesMinute: number | null = null;
      if (parsed.data.kind === "open") {
        opensMinute = parseMinuteValue(parsed.data.openTime, "Hora de apertura");
        closesMinute = parseMinuteValue(parsed.data.closeTime, "Hora de cierre");
        if (opensMinute >= closesMinute) {
          return { ok: false, message: "La franja excepcional no es válida." };
        }
      }
      if (parsed.data.scopeType === "STAFF" && !parsed.data.staffId) {
        return { ok: false, message: "La excepción STAFF necesita staffId." };
      }
      if (parsed.data.scopeType === "RESOURCE" && !parsed.data.resourceId) {
        return { ok: false, message: "La excepción RESOURCE necesita resourceId." };
      }
      const row = await createScheduleException({
        scopeType: parsed.data.scopeType,
        staffId: parsed.data.staffId || null,
        resourceId: parsed.data.resourceId || null,
        date: parseDateValue(parsed.data.date, "La fecha"),
        kind: parsed.data.kind,
        opensMinute,
        closesMinute,
        reason: parsed.data.reason,
        actorUserId: user.id,
      });
      return { ok: true, message: `Excepción de fecha creada (${row.id}).` };
    } catch (error) {
      return errorResponse(error, "No se pudo crear la excepción.");
    }
  },
  createScheduleSeason: async ({ values, user }) => {
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(160),
        scopeType: z.enum(["BUSINESS", "STAFF", "RESOURCE"]).default("BUSINESS"),
        staffId: z.string().trim().optional(),
        resourceId: z.string().trim().optional(),
        startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        dayOfWeek: z.coerce.number().int().min(0).max(6),
        openTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        closeTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la temporada." };
    }
    try {
      const opensMinute = parseTimeInput(parsed.data.openTime);
      const closesMinute = parseTimeInput(parsed.data.closeTime);
      if (opensMinute === null || closesMinute === null || opensMinute >= closesMinute) {
        return { ok: false, message: "La franja de la temporada no es válida." };
      }
      const row = await createScheduleSeason({
        name: parsed.data.name,
        scopeType: parsed.data.scopeType,
        staffId: parsed.data.staffId || null,
        resourceId: parsed.data.resourceId || null,
        startsOn: parsed.data.startsOn,
        endsOn: parsed.data.endsOn,
        weekly: [
          {
            dayOfWeek: parsed.data.dayOfWeek,
            opensMinute,
            closesMinute,
          },
        ],
        actorUserId: user.id,
      });
      return { ok: true, message: `Temporada creada (${row.id}).` };
    } catch (error) {
      return errorResponse(error, "No se pudo crear la temporada.");
    }
  },
  scheduleImpact: async ({ values }) => {
    const parsed = z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        staffId: z.string().trim().optional(),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Indica la fecha." };
    }
    try {
      const timezone = await timezoneOf();
      const result = await analyzeScheduleImpact({
        date: parsed.data.date,
        timezone,
        staffId: parsed.data.staffId || null,
      });
      return {
        ok: true,
        message: `Reservas afectadas por el cambio de horario: ${result.impacted.length}. No se han modificado reservas.`,
      };
    } catch (error) {
      return errorResponse(error, "No se pudo analizar el impacto del horario.");
    }
  },
  previewSeries: async ({ id, values }) => {
    if (!id) return { ok: false, message: "Servicio no válido." };
    const parsed = z
      .object({
        customerId: z.string().trim().min(1),
        staffId: z.string().trim().optional(),
        resourceId: z.string().trim().optional(),
        packId: z.string().trim().optional(),
        frequency: z.enum(["daily", "weekly", "biweekly", "monthly"]),
        intervalCount: z.coerce.number().int().min(1).max(12).default(1),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().optional(),
        count: z.coerce.number().int().min(1).max(60).optional().or(z.literal("").transform(() => undefined)),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        monthMissingPolicy: z.enum(["omit", "adjust"]).default("omit"),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la serie." };
    }
    try {
      const timeOfDayMinute = parseTimeInput(parsed.data.time);
      if (timeOfDayMinute === null) {
        return { ok: false, message: "La hora de la serie no es válida." };
      }
      const result = await previewSeries({
        customerId: parsed.data.customerId,
        serviceId: id,
        staffId: parsed.data.staffId || null,
        resourceId: parsed.data.resourceId || null,
        packId: parsed.data.packId || null,
        frequency: parsed.data.frequency,
        intervalCount: parsed.data.intervalCount,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate || null,
        count: parsed.data.count ?? null,
        monthMissingPolicy: parsed.data.monthMissingPolicy,
        timeOfDayMinute,
      });
      return {
        ok: true,
        message: `Previsualización: ${result.available} disponibles, ${result.conflicts} conflictos de ${result.occurrences.length} ocurrencias.`,
      };
    } catch (error) {
      return errorResponse(error, "No se pudo previsualizar la serie.");
    }
  },
  createSeries: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Servicio no válido." };
    const parsed = z
      .object({
        customerId: z.string().trim().min(1),
        staffId: z.string().trim().optional(),
        resourceId: z.string().trim().optional(),
        packId: z.string().trim().optional(),
        variantId: z.string().trim().optional(),
        frequency: z.enum(["daily", "weekly", "biweekly", "monthly"]),
        intervalCount: z.coerce.number().int().min(1).max(12).default(1),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().optional(),
        count: z.coerce.number().int().min(1).max(60).optional().or(z.literal("").transform(() => undefined)),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        monthMissingPolicy: z.enum(["omit", "adjust"]).default("omit"),
        skipDates: z.string().optional(),
        customerNotes: z.string().max(2000).optional(),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la serie." };
    }
    if (
      parsed.data.customerNotes?.trim() &&
      !currentUserCan(user, "booking.edit_notes")
    ) {
      return {
        ok: false,
        message: "No tienes permiso para editar las notas de la reserva.",
      };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const timeOfDayMinute = parseTimeInput(parsed.data.time);
      if (timeOfDayMinute === null) {
        return { ok: false, message: "La hora de la serie no es válida." };
      }
      const skipDates = (parsed.data.skipDates ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const result = await createSeries({
        customerId: parsed.data.customerId,
        serviceId: id,
        variantId: parsed.data.variantId || null,
        staffId: parsed.data.staffId || null,
        resourceId: parsed.data.resourceId || null,
        packId: parsed.data.packId || null,
        frequency: parsed.data.frequency,
        intervalCount: parsed.data.intervalCount,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate || null,
        count: parsed.data.count ?? null,
        monthMissingPolicy: parsed.data.monthMissingPolicy,
        timeOfDayMinute,
        skipDates,
        customerNotes: parsed.data.customerNotes || null,
        actorUserId: user.id,
        actorRole: auditRoleFromUser(user),
      });
      return {
        ok: true,
        message:
          result.sessionIds.length > 0
            ? `Serie de sesiones creada con ${result.sessionIds.length} sesiones.`
            : `Serie creada con ${result.bookingIds.length} ocurrencias.`,
      };
    } catch (error) {
      return errorResponse(error, "No se pudo crear la serie.");
    }
  },
  createServiceVariant: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Servicio no válido." };
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(160),
        slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug no válido."),
        groupKey: z.string().trim().max(64).optional(),
        priceCents: z.string().optional(),
        durationMinutes: z.string().optional(),
        bufferBeforeMinutes: z.string().optional(),
        bufferAfterMinutes: z.string().optional(),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la variante." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const row = await createVariantAdmin({
        actorUserId: user.id,
        serviceId: id,
        name: parsed.data.name,
        slug: parsed.data.slug,
        groupKey: parsed.data.groupKey || "default",
        priceCents: nullableInt(parsed.data.priceCents),
        durationMinutes: nullableInt(parsed.data.durationMinutes),
        bufferBeforeMinutes: nullableInt(parsed.data.bufferBeforeMinutes),
        bufferAfterMinutes: nullableInt(parsed.data.bufferAfterMinutes),
      });
      return { ok: true, message: `Variante creada (${row.id}).` };
    } catch (error) {
      return errorResponse(error, "No se pudo crear la variante.");
    }
  },
  createResource: async ({ values, user }) => {
    const parsed = z
      .object({
        name: z.string().trim().min(1, "El nombre es obligatorio.").max(160),
        slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug no válido."),
        kind: z.enum(["exclusive", "shared"]).default("exclusive"),
        capacity: z.coerce.number().int().min(1).max(100000).default(1),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa el recurso." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const row = await createResourceAdmin({
        actorUserId: user.id,
        name: parsed.data.name,
        slug: parsed.data.slug,
        kind: parsed.data.kind,
        capacity: parsed.data.capacity,
      });
      return { ok: true, message: `Recurso creado (${row.id}).` };
    } catch (error) {
      return errorResponse(error, "No se pudo crear el recurso.");
    }
  },
  addResourceRequirement: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Servicio no válido." };
    const parsed = z
      .object({
        resourceId: z.string().trim().optional(),
        groupId: z.string().trim().optional(),
        variantId: z.string().trim().optional(),
        quantity: z.coerce.number().int().min(1).max(100).default(1),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa el requisito." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const row = await saveServiceResourceRequirement({
        actorUserId: user.id,
        serviceId: id,
        resourceId: parsed.data.resourceId || null,
        groupId: parsed.data.groupId || null,
        variantId: parsed.data.variantId || null,
        quantity: parsed.data.quantity,
      });
      return { ok: true, message: `Requisito de recurso creado (${row.id}).` };
    } catch (error) {
      return errorResponse(error, "No se pudo crear el requisito de recurso.");
    }
  },
  createSessionSeries: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Servicio no válido." };
    const parsed = z
      .object({
        customerId: z.string().trim().min(1),
        frequency: z.enum(["daily", "weekly", "biweekly", "monthly"]),
        intervalCount: z.coerce.number().int().min(1).max(12).default(1),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().optional(),
        count: z.coerce.number().int().min(1).max(60).optional().or(z.literal("").transform(() => undefined)),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        skipDates: z.string().optional(),
        sessionName: z.string().trim().min(1).max(160),
        capacityMax: z.coerce.number().int().min(1).max(500),
        capacityMin: z.coerce.number().int().min(1).max(500).optional().or(z.literal("").transform(() => undefined)),
        priceMode: z.enum(["per_place", "fixed"]).default("per_place"),
        priceCents: z.coerce.number().int().min(0),
        durationMinutes: z.coerce.number().int().min(1).max(1440),
        visibility: z.enum(["open", "private"]).default("open"),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la serie de sesiones." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const timeOfDayMinute = parseTimeInput(parsed.data.time);
      if (timeOfDayMinute === null) {
        return { ok: false, message: "La hora de la serie no es válida." };
      }
      const skipDates = (parsed.data.skipDates ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const result = await createSeries({
        customerId: parsed.data.customerId,
        serviceId: id,
        frequency: parsed.data.frequency,
        intervalCount: parsed.data.intervalCount,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate || null,
        count: parsed.data.count ?? null,
        timeOfDayMinute,
        skipDates,
        session: {
          name: parsed.data.sessionName,
          capacityMax: parsed.data.capacityMax,
          capacityMin: parsed.data.capacityMin ?? null,
          priceMode: parsed.data.priceMode,
          priceCents: parsed.data.priceCents,
          durationMinutes: parsed.data.durationMinutes,
          visibility: parsed.data.visibility,
        },
        actorUserId: user.id,
        actorRole: auditRoleFromUser(user),
      });
      return {
        ok: true,
        message: `Serie de sesiones creada con ${result.sessionIds.length} sesiones.`,
      };
    } catch (error) {
      return errorResponse(error, "No se pudo crear la serie de sesiones.");
    }
  },
  createWaitlistEntry: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Servicio no válido." };
    const parsed = z
      .object({
        customerId: z.string().trim().optional(),
        guestName: z.string().trim().optional(),
        guestPhone: z.string().trim().optional(),
        guestEmail: z.string().trim().optional(),
        staffId: z.string().trim().optional(),
        partySize: z.coerce.number().int().min(1).max(100).default(1),
        preferredDateFrom: z.string().optional(),
        preferredDateTo: z.string().optional(),
        notes: z.string().max(1000).optional(),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la lista de espera." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const row = await createWaitlistEntry({
        customerId: parsed.data.customerId || null,
        guestName: parsed.data.guestName || null,
        guestPhone: parsed.data.guestPhone || null,
        guestEmail: parsed.data.guestEmail || null,
        staffId: parsed.data.staffId || null,
        targetType: "service",
        serviceId: id,
        partySize: parsed.data.partySize,
        preferredDateFrom: parsed.data.preferredDateFrom || null,
        preferredDateTo: parsed.data.preferredDateTo || null,
        notes: parsed.data.notes || null,
        actorUserId: user.id,
      });
      return { ok: true, message: `Entrada en lista de espera creada (${row.id}).` };
    } catch (error) {
      return errorResponse(error, "No se pudo crear la entrada en lista de espera.");
    }
  },
};

export { optionalString };

export const h3StaffActions: Record<string, ActionHandler<CurrentUser>> = {
  saveStaffService: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Profesional no válido." };
    const parsed = z
      .object({
        serviceId: z.string().trim().min(1, "Indica el servicio."),
        variantId: z.string().trim().optional(),
        enabled: z.boolean().default(true),
        priceCents: z.string().optional(),
        durationMinutes: z.string().optional(),
        bufferBeforeMinutes: z.string().optional(),
        bufferAfterMinutes: z.string().optional(),
        bookableOnline: z.string().optional(),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa el servicio del profesional." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      await saveCatalogStaffService({
        actorUserId: user.id,
        staffId: id,
        serviceId: parsed.data.serviceId,
        variantId: parsed.data.variantId || null,
        enabled: parsed.data.enabled,
        priceCents: nullableInt(parsed.data.priceCents),
        durationMinutes: nullableInt(parsed.data.durationMinutes),
        bufferBeforeMinutes: nullableInt(parsed.data.bufferBeforeMinutes),
        bufferAfterMinutes: nullableInt(parsed.data.bufferAfterMinutes),
        bookableOnline:
          parsed.data.bookableOnline === undefined || parsed.data.bookableOnline === ""
            ? null
            : parsed.data.bookableOnline === "true",
      });
      return { ok: true, message: "Servicio del profesional guardado." };
    } catch (error) {
      return errorResponse(error, "No se pudo guardar el servicio del profesional.");
    }
  },
  saveStaffServiceVariant: async ({ values, user }) => {
    const parsed = z
      .object({
        staffServiceId: z.string().trim().min(1),
        variantId: z.string().trim().min(1),
        enabled: z.boolean().default(true),
        priceCents: z.string().optional(),
        durationMinutes: z.string().optional(),
        bufferBeforeMinutes: z.string().optional(),
        bufferAfterMinutes: z.string().optional(),
      })
      .safeParse(values ?? {});
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisa la variante del profesional." };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      await saveStaffServiceVariantAdmin({
        actorUserId: user.id,
        staffServiceId: parsed.data.staffServiceId,
        variantId: parsed.data.variantId,
        enabled: parsed.data.enabled,
        priceCents: nullableInt(parsed.data.priceCents),
        durationMinutes: nullableInt(parsed.data.durationMinutes),
        bufferBeforeMinutes: nullableInt(parsed.data.bufferBeforeMinutes),
        bufferAfterMinutes: nullableInt(parsed.data.bufferAfterMinutes),
      });
      return { ok: true, message: "Variante del profesional guardada." };
    } catch (error) {
      return errorResponse(error, "No se pudo guardar la variante del profesional.");
    }
  },
};
