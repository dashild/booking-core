"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Temporal } from "@js-temporal/polyfill";

import { localTimeToInstant } from "../../domain/availability";
import { BookingError } from "../../domain/booking-error";
import {
  createScheduleException,
  createScheduleRule,
  createScheduleSeason,
  deleteScheduleException,
  deleteScheduleRule,
  deleteScheduleSeason,
  updateScheduleException,
  updateScheduleRule,
  updateScheduleSeason,
} from "../../domain/h3-schedules";
import { currentUserCan } from "../../domain/rbac";
import { StepUpRequiredError } from "../../domain/auth-security";
import { assertPanelActionSecurity } from "../../lib/auth-security";
import {
  addBusinessClosureWithAudit,
  addManualBlockWithAudit,
  addStaffAbsenceWithAudit,
  addStaffHourWithAudit,
  deleteBusinessClosureWithAudit,
  deleteManualBlockWithAudit,
  deleteStaffAbsenceWithAudit,
  deleteStaffHourWithAudit,
} from "../../domain/schedule-admin";
import { parseTimeInput } from "../../domain/settings";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const PATH = "/dashboard/availability";

async function context() {
  const user = await getCurrentUser();
  if (!user) throw new Error("No autenticado.");
  const isManager = currentUserCan(user, "availability.manage");
  const canView = isManager || currentUserCan(user, "availability.view");
  if (!canView) throw new Error("Sin permiso.");
  const ownStaff = !isManager
    ? await prisma.staff.findFirst({ where: { userId: user.id }, select: { id: true } })
    : null;
  if (!isManager && !ownStaff) throw new Error("Sin perfil de personal.");
  return { isManager, ownStaffId: ownStaff?.id ?? null, user };
}

function back(staffId: string | null | undefined, error?: string): never {
  const query = new URLSearchParams();
  if (staffId) query.set("staffId", staffId);
  if (error) query.set("error", error);
  else query.set("saved", "1");
  redirect(`${PATH}?${query.toString()}`);
}

async function assertActionSecurity(
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  staffId: string | null | undefined,
): Promise<void> {
  try {
    await assertPanelActionSecurity(user);
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      back(staffId, error.message);
    }
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: unknown }).code === "MFA_ENROLLMENT_REQUIRED"
    ) {
      back(staffId, error.message);
    }
    console.error("No se pudo comprobar la seguridad de la sesión del panel", {
      error: error instanceof Error ? error.message : String(error),
    });
    back(
      staffId,
      "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.",
    );
  }
}

const dateTimeFields = {
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
};

async function timezone() {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  return settings?.timezone ?? "Europe/Madrid";
}

function toInstant(date: string, time: string, tz: string, field: string): Date {
  try {
    Temporal.PlainDate.from(date);
  } catch {
    throw new Error(`${field}: fecha no válida.`);
  }
  const minute = parseTimeInput(time, false);
  if (minute === null) throw new Error(`${field}: hora no válida.`);
  return localTimeToInstant(date, minute, tz);
}

function revalidateAvailability() {
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
}

const staffIdSchema = z.object({ staffId: z.string().min(1).max(64) });

export async function addStaffHour(formData: FormData): Promise<void> {
  const { isManager, ownStaffId, user } = await context();
  const rawStaff = String(formData.get("staffId") ?? "");
  const staffId = isManager ? rawStaff : ownStaffId ?? "";
  await assertActionSecurity(user, staffId);
  const parsed = staffIdSchema.safeParse({ staffId });
  if (!parsed.success) back(staffId, "Profesional no válido.");
  const dayOfWeek = Number(formData.get("dayOfWeek"));
  const opensMinute = parseTimeInput(formData.get("opensMinute"), false);
  const closesMinute = parseTimeInput(formData.get("closesMinute"), true);
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6 || opensMinute === null || closesMinute === null || opensMinute >= closesMinute) {
    back(staffId, "La franja horaria no es válida.");
  }
  const staff = await prisma.staff.findUnique({ where: { id: staffId }, select: { id: true } });
  if (!staff) back(staffId, "El profesional no existe.");
  await addStaffHourWithAudit({
    staffId,
    dayOfWeek,
    opensMinute,
    closesMinute,
    actorUserId: user.id,
  });
  revalidateAvailability();
  back(staffId);
}

export async function deleteStaffHour(formData: FormData): Promise<void> {
  const { isManager, ownStaffId, user } = await context();
  await assertActionSecurity(user, null);
  const id = String(formData.get("id") ?? "");
  if (!id) back(null, "Franja no válida.");
  const existing = await prisma.staffHour.findUnique({ where: { id }, select: { id: true, staffId: true } });
  if (!existing || (!isManager && existing.staffId !== ownStaffId)) back(null, "Franja no encontrada.");
  await deleteStaffHourWithAudit({ id: existing.id, actorUserId: user.id });
  revalidateAvailability();
  back(existing.staffId);
}

const absenceSchema = z.object({
  staffId: z.string().min(1).max(64),
  kind: z.enum(["vacation", "absence"]),
  notes: z.string().trim().max(1000).optional(),
  ...dateTimeFields,
});

export async function addStaffAbsence(formData: FormData): Promise<void> {
  const { isManager, ownStaffId, user } = await context();
  const raw = Object.fromEntries(formData);
  const rawStaff = String(raw.staffId ?? "");
  const staffId = isManager ? rawStaff : ownStaffId ?? "";
  await assertActionSecurity(user, staffId);
  const parsed = absenceSchema.safeParse({ ...raw, staffId });
  if (!parsed.success) back(staffId, "Revisa las fechas y datos de la ausencia.");
  const tz = await timezone();
  let startsAt: Date;
  let endsAt: Date;
  try {
    startsAt = toInstant(parsed.data.startDate, parsed.data.startTime, tz, "Inicio");
    endsAt = toInstant(parsed.data.endDate, parsed.data.endTime, tz, "Fin");
  } catch (error) {
    back(staffId, error instanceof Error ? error.message : "Fecha no válida.");
  }
  if (startsAt >= endsAt) back(staffId, "El fin debe ser posterior al inicio.");
  const staff = await prisma.staff.findUnique({ where: { id: staffId }, select: { id: true } });
  if (!staff) back(staffId, "El profesional no existe.");
  await addStaffAbsenceWithAudit({
    staffId,
    kind: parsed.data.kind,
    startsAt,
    endsAt,
    notes: parsed.data.notes || null,
    actorUserId: user.id,
  });
  revalidateAvailability();
  back(staffId);
}

export async function deleteStaffAbsence(formData: FormData): Promise<void> {
  const { isManager, ownStaffId, user } = await context();
  await assertActionSecurity(user, null);
  const id = String(formData.get("id") ?? "");
  if (!id) back(null, "Ausencia no válida.");
  const existing = await prisma.staffAbsence.findUnique({ where: { id }, select: { id: true, staffId: true } });
  if (!existing || (!isManager && existing.staffId !== ownStaffId)) back(null, "Ausencia no encontrada.");
  await deleteStaffAbsenceWithAudit({ id: existing.id, actorUserId: user.id });
  revalidateAvailability();
  back(existing.staffId);
}

const blockSchema = z.object({
  staffId: z.string().max(64).optional(),
  reason: z.string().trim().max(1000).optional(),
  ...dateTimeFields,
});

export async function addManualBlock(formData: FormData): Promise<void> {
  const { isManager, ownStaffId, user } = await context();
  const raw = Object.fromEntries(formData);
  const requestedStaff = String(raw.staffId ?? "");
  const staffId = isManager ? (requestedStaff || null) : ownStaffId;
  if (!isManager && !staffId) back(null, "Sin perfil de personal.");
  await assertActionSecurity(user, staffId);
  const parsed = blockSchema.safeParse({ ...raw, staffId: staffId ?? "" });
  if (!parsed.success) back(staffId, "Revisa las fechas del bloqueo.");
  const tz = await timezone();
  let startsAt: Date;
  let endsAt: Date;
  try {
    startsAt = toInstant(parsed.data.startDate, parsed.data.startTime, tz, "Inicio");
    endsAt = toInstant(parsed.data.endDate, parsed.data.endTime, tz, "Fin");
  } catch (error) {
    back(staffId, error instanceof Error ? error.message : "Fecha no válida.");
  }
  if (startsAt >= endsAt) back(staffId, "El fin debe ser posterior al inicio.");
  await addManualBlockWithAudit({
    staffId,
    startsAt,
    endsAt,
    reason: parsed.data.reason || null,
    actorUserId: user.id,
  });
  revalidateAvailability();
  back(staffId);
}

export async function deleteManualBlock(formData: FormData): Promise<void> {
  const { isManager, ownStaffId, user } = await context();
  await assertActionSecurity(user, null);
  const id = String(formData.get("id") ?? "");
  if (!id) back(null, "Bloqueo no válido.");
  const existing = await prisma.manualBlock.findUnique({ where: { id }, select: { id: true, staffId: true } });
  if (!existing || (!isManager && existing.staffId !== ownStaffId)) back(null, "Bloqueo no encontrado.");
  await deleteManualBlockWithAudit({ id: existing.id, actorUserId: user.id });
  revalidateAvailability();
  back(existing.staffId);
}

const closureSchema = z.object({
  reason: z.string().trim().min(1).max(500),
  ...dateTimeFields,
});

export async function addBusinessClosure(formData: FormData): Promise<void> {
  const { isManager, user } = await context();
  if (!isManager) throw new Error("Sin permiso para cerrar el negocio.");
  await assertActionSecurity(user, null);
  const parsed = closureSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(null, "Revisa las fechas y el motivo del cierre.");
  const tz = await timezone();
  let startsAt: Date;
  let endsAt: Date;
  try {
    startsAt = toInstant(parsed.data.startDate, parsed.data.startTime, tz, "Inicio");
    endsAt = toInstant(parsed.data.endDate, parsed.data.endTime, tz, "Fin");
  } catch (error) {
    back(null, error instanceof Error ? error.message : "Fecha no válida.");
  }
  if (startsAt >= endsAt) back(null, "El fin debe ser posterior al inicio.");
  await addBusinessClosureWithAudit({
    startsAt,
    endsAt,
    reason: parsed.data.reason,
    actorUserId: user.id,
  });
  revalidateAvailability();
  back(null);
}

export async function deleteBusinessClosure(formData: FormData): Promise<void> {
  const { isManager, user } = await context();
  if (!isManager) throw new Error("Sin permiso para editar cierres.");
  await assertActionSecurity(user, null);
  const id = String(formData.get("id") ?? "");
  if (!id) back(null, "Cierre no válido.");
  await deleteBusinessClosureWithAudit({ id, actorUserId: user.id });
  revalidateAvailability();
  back(null);
}

function returnStaffId(formData: FormData): string | null {
  const value = String(formData.get("returnStaffId") ?? "").trim();
  return value || null;
}

function scheduleActionFailure(formData: FormData, error: unknown, fallback: string): never {
  const staffId = returnStaffId(formData);
  if (error instanceof BookingError) {
    back(staffId, error.message);
  }
  console.error(fallback, {
    error: error instanceof Error ? error.message : String(error),
  });
  back(staffId, fallback);
}

function readScope(formData: FormData): {
  scopeType: "BUSINESS" | "STAFF" | "RESOURCE";
  staffId: string | null;
  resourceId: string | null;
} {
  const raw = String(formData.get("scopeType") ?? "BUSINESS");
  const scopeType = raw === "STAFF" || raw === "RESOURCE" ? raw : "BUSINESS";
  const staffId = String(formData.get("staffId") ?? "").trim() || null;
  const resourceId = String(formData.get("resourceId") ?? "").trim() || null;
  if (scopeType === "STAFF" && !staffId) {
    throw new BookingError("Selecciona un profesional para el ámbito indicado.", "invalid");
  }
  if (scopeType === "RESOURCE" && !resourceId) {
    throw new BookingError("Selecciona un recurso para el ámbito indicado.", "invalid");
  }
  return {
    scopeType,
    staffId: scopeType === "STAFF" ? staffId : null,
    resourceId: scopeType === "RESOURCE" ? resourceId : null,
  };
}

function parseTimeValue(value: FormDataEntryValue | null, label: string, allowEndOfDay = false): number {
  const minute = parseTimeInput(value, allowEndOfDay);
  if (minute === null) throw new BookingError(`${label} no es válida.`, "invalid");
  return minute;
}

function parseDateValue(value: FormDataEntryValue | null, label: string): string {
  const date = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new BookingError(`${label} no es válida.`, "invalid");
  }
  return date;
}

function parseSeasonWeekly(formData: FormData): Array<{ dayOfWeek: number; opensMinute: number; closesMinute: number }> {
  const weekly: Array<{ dayOfWeek: number; opensMinute: number; closesMinute: number }> = [];
  for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek += 1) {
    for (let slot = 0; slot < 2; slot += 1) {
      const opensRaw = String(formData.get(`day-${dayOfWeek}-open-${slot}`) ?? "").trim();
      const closesRaw = String(formData.get(`day-${dayOfWeek}-close-${slot}`) ?? "").trim();
      if (!opensRaw && !closesRaw) continue;
      if (!opensRaw || !closesRaw) {
        throw new BookingError(
          `Completa apertura y cierre de la franja ${slot + 1} del día ${dayOfWeek} (0 domingo … 6 sábado).`,
          "invalid",
        );
      }
      const opensMinute = parseTimeValue(opensRaw, "La hora de apertura", false);
      const closesMinute = parseTimeValue(closesRaw, "La hora de cierre", true);
      if (opensMinute >= closesMinute) {
        throw new BookingError("La franja de la temporada no es válida.", "invalid");
      }
      weekly.push({ dayOfWeek, opensMinute, closesMinute });
    }
  }
  if (weekly.length === 0) {
    throw new BookingError("Añade al menos una franja semanal a la temporada.", "invalid");
  }
  return weekly;
}

export async function saveScheduleRule(formData: FormData): Promise<void> {
  const { isManager, user } = await context();
  const staffId = returnStaffId(formData);
  if (!isManager) back(staffId, "Sin permiso para editar horarios.");
  await assertActionSecurity(user, staffId);
  try {
    const id = String(formData.get("id") ?? "").trim() || null;
    const scope = readScope(formData);
    const dayOfWeek = Number(formData.get("dayOfWeek"));
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      throw new BookingError("El día de la regla no es válido.", "invalid");
    }
    const opensMinute = parseTimeValue(formData.get("opensMinute"), "La hora de apertura", false);
    const closesMinute = parseTimeValue(formData.get("closesMinute"), "La hora de cierre", true);
    if (opensMinute >= closesMinute) {
      throw new BookingError("La franja de la regla no es válida.", "invalid");
    }
    if (id) {
      await updateScheduleRule({
        id,
        ...scope,
        dayOfWeek,
        opensMinute,
        closesMinute,
        active: formData.get("active") === "on",
        actorUserId: user.id,
      });
    } else {
      await createScheduleRule({
        ...scope,
        dayOfWeek,
        opensMinute,
        closesMinute,
        actorUserId: user.id,
      });
    }
    revalidateAvailability();
    back(staffId);
  } catch (error) {
    scheduleActionFailure(formData, error, "No se pudo guardar la regla semanal.");
  }
}

export async function deleteScheduleRuleAction(formData: FormData): Promise<void> {
  const { isManager, user } = await context();
  const staffId = returnStaffId(formData);
  if (!isManager) back(staffId, "Sin permiso para editar horarios.");
  await assertActionSecurity(user, staffId);
  const id = String(formData.get("id") ?? "").trim();
  if (!id) back(staffId, "Regla semanal no válida.");
  try {
    await deleteScheduleRule({ id, actorUserId: user.id });
    revalidateAvailability();
    back(staffId);
  } catch (error) {
    scheduleActionFailure(formData, error, "No se pudo eliminar la regla semanal.");
  }
}

export async function saveScheduleException(formData: FormData): Promise<void> {
  const { isManager, user } = await context();
  const staffId = returnStaffId(formData);
  if (!isManager) back(staffId, "Sin permiso para editar horarios.");
  await assertActionSecurity(user, staffId);
  try {
    const id = String(formData.get("id") ?? "").trim() || null;
    const scope = readScope(formData);
    const date = parseDateValue(formData.get("date"), "La fecha de la excepción");
    const kind = formData.get("kind") === "open" ? "open" : "closed";
    const reason = String(formData.get("reason") ?? "").trim();
    if (!reason) throw new BookingError("El motivo de la excepción es obligatorio.", "invalid");
    let opensMinute: number | null = null;
    let closesMinute: number | null = null;
    if (kind === "open") {
      opensMinute = parseTimeValue(formData.get("opensMinute"), "La hora de apertura", false);
      closesMinute = parseTimeValue(formData.get("closesMinute"), "La hora de cierre", true);
      if (opensMinute >= closesMinute) {
        throw new BookingError("La franja excepcional no es válida.", "invalid");
      }
    }
    if (id) {
      await updateScheduleException({
        id,
        ...scope,
        date,
        kind,
        opensMinute,
        closesMinute,
        reason,
        active: formData.get("active") === "on",
        actorUserId: user.id,
      });
    } else {
      await createScheduleException({
        ...scope,
        date,
        kind,
        opensMinute,
        closesMinute,
        reason,
        actorUserId: user.id,
      });
    }
    revalidateAvailability();
    back(staffId);
  } catch (error) {
    scheduleActionFailure(formData, error, "No se pudo guardar la excepción de fecha.");
  }
}

export async function deleteScheduleExceptionAction(formData: FormData): Promise<void> {
  const { isManager, user } = await context();
  const staffId = returnStaffId(formData);
  if (!isManager) back(staffId, "Sin permiso para editar horarios.");
  await assertActionSecurity(user, staffId);
  const id = String(formData.get("id") ?? "").trim();
  if (!id) back(staffId, "Excepción de fecha no válida.");
  try {
    await deleteScheduleException({ id, actorUserId: user.id });
    revalidateAvailability();
    back(staffId);
  } catch (error) {
    scheduleActionFailure(formData, error, "No se pudo eliminar la excepción de fecha.");
  }
}

export async function saveScheduleSeason(formData: FormData): Promise<void> {
  const { isManager, user } = await context();
  const staffId = returnStaffId(formData);
  if (!isManager) back(staffId, "Sin permiso para editar horarios.");
  await assertActionSecurity(user, staffId);
  try {
    const id = String(formData.get("id") ?? "").trim() || null;
    const scope = readScope(formData);
    const name = String(formData.get("name") ?? "").trim();
    if (!name) throw new BookingError("El nombre de la temporada es obligatorio.", "invalid");
    const startsOn = parseDateValue(formData.get("startsOn"), "La fecha de inicio");
    const endsOn = parseDateValue(formData.get("endsOn"), "La fecha de fin");
    if (startsOn > endsOn) {
      throw new BookingError("La temporada no puede terminar antes de empezar.", "invalid");
    }
    const weekly = parseSeasonWeekly(formData);
    if (id) {
      await updateScheduleSeason({
        id,
        name,
        ...scope,
        startsOn,
        endsOn,
        weekly,
        active: formData.get("active") === "on",
        actorUserId: user.id,
      });
    } else {
      await createScheduleSeason({
        name,
        ...scope,
        startsOn,
        endsOn,
        weekly,
        actorUserId: user.id,
      });
    }
    revalidateAvailability();
    back(staffId);
  } catch (error) {
    scheduleActionFailure(formData, error, "No se pudo guardar la temporada.");
  }
}

export async function deleteScheduleSeasonAction(formData: FormData): Promise<void> {
  const { isManager, user } = await context();
  const staffId = returnStaffId(formData);
  if (!isManager) back(staffId, "Sin permiso para editar horarios.");
  await assertActionSecurity(user, staffId);
  const id = String(formData.get("id") ?? "").trim();
  if (!id) back(staffId, "Temporada no válida.");
  try {
    await deleteScheduleSeason({ id, actorUserId: user.id });
    revalidateAvailability();
    back(staffId);
  } catch (error) {
    scheduleActionFailure(formData, error, "No se pudo eliminar la temporada.");
  }
}
