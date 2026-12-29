"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";

import { StepUpRequiredError } from "../../domain/auth-security";
import { localTimeToInstant } from "../../domain/availability";
import { BookingError } from "../../domain/booking-error";
import { currentUserCan } from "../../domain/rbac";
import {
  archiveResourceAdmin,
  createResourceBlock,
  deleteResourceBlockAdmin,
  deleteServiceResourceRequirementAdmin,
  saveResourceAdmin,
  saveResourceGroupAdmin,
  saveServiceResourceRequirement,
} from "../../domain/resources";
import { parseTimeInput } from "../../domain/settings";
import { assertPanelActionSecurity } from "../../lib/auth-security";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const PATH = "/dashboard/resources";

async function context() {
  const user = await getCurrentUser();
  if (!user) throw new Error("No autenticado.");
  if (!currentUserCan(user, "availability.manage") && !currentUserCan(user, "availability.view")) {
    throw new Error("Sin permiso.");
  }
  return user;
}

function back(error?: string): never {
  const query = new URLSearchParams();
  if (error) query.set("error", error);
  else query.set("saved", "1");
  redirect(`${PATH}?${query.toString()}`);
}

async function requireManage(): Promise<NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>> {
  const user = await context();
  if (!currentUserCan(user, "availability.manage")) back("Sin permiso para gestionar recursos.");
  try {
    await assertPanelActionSecurity(user);
  } catch (error) {
    if (error instanceof StepUpRequiredError) back(error.message);
    if (error instanceof Error && "code" in error && (error as { code?: unknown }).code === "MFA_ENROLLMENT_REQUIRED") {
      back(error.message);
    }
    console.error("No se pudo comprobar la seguridad de la sesión de recursos", {
      error: error instanceof Error ? error.message : String(error),
    });
    back("No se pudo verificar tu sesión. Confirma tu identidad para continuar.");
  }
  return user;
}

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function optionalField(formData: FormData, key: string): string | null {
  const value = field(formData, key);
  return value ? value : null;
}

function checkbox(formData: FormData, key: string): boolean {
  return formData.get(key) === "on" || formData.get(key) === "true";
}

function intField(formData: FormData, key: string, fallback: number, label: string): number {
  const raw = field(formData, key);
  if (raw === "") return fallback;
  if (!/^\d+$/.test(raw)) back(`${label}: debe ser un número entero.`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) back(`${label}: valor no válido.`);
  return parsed;
}

function failure(error: unknown, fallback: string): string {
  if (error instanceof BookingError) return error.message;
  console.error(fallback, { error: error instanceof Error ? error.message : String(error) });
  return fallback;
}

function revalidateResources() {
  revalidatePath(PATH);
  revalidatePath("/dashboard/availability");
  revalidatePath("/dashboard/calendar");
  revalidatePath("/reservar");
}

async function timezone() {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  return settings?.timezone ?? "Europe/Madrid";
}

function toInstant(date: string, time: string, tz: string, label: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back(`${label}: fecha no válida.`);
  try {
    Temporal.PlainDate.from(date);
  } catch {
    back(`${label}: fecha no válida.`);
  }
  const minute = parseTimeInput(time, false);
  if (minute === null) back(`${label}: hora no válida.`);
  return localTimeToInstant(date, minute, tz);
}

export async function saveResourceAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  try {
    await saveResourceAdmin({
      actorUserId: user.id,
      id: optionalField(formData, "id"),
      name: field(formData, "name"),
      slug: field(formData, "slug"),
      description: optionalField(formData, "description"),
      kind: field(formData, "kind") === "shared" ? "shared" : "exclusive",
      capacity: intField(formData, "capacity", 1, "Capacidad"),
      active: checkbox(formData, "active"),
      displayOrder: intField(formData, "displayOrder", 0, "Orden"),
      visibleToCustomer: checkbox(formData, "visibleToCustomer"),
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar el recurso."));
  }
  revalidateResources();
  back();
}

export async function archiveResourceAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const id = field(formData, "id");
  if (!id) back("Recurso no válido.");
  try {
    await archiveResourceAdmin({ actorUserId: user.id, id });
  } catch (error) {
    back(failure(error, "No se pudo archivar el recurso."));
  }
  revalidateResources();
  back();
}

export async function saveResourceGroupAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const memberIds = formData
    .getAll("memberIds")
    .map((value) => String(value).trim())
    .filter(Boolean);
  try {
    await saveResourceGroupAdmin({
      actorUserId: user.id,
      id: optionalField(formData, "id"),
      name: field(formData, "name"),
      slug: field(formData, "slug"),
      description: optionalField(formData, "description"),
      active: checkbox(formData, "active"),
      displayOrder: intField(formData, "displayOrder", 0, "Orden"),
      memberIds,
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar el grupo de recursos."));
  }
  revalidateResources();
  back();
}

export async function saveResourceRequirementAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const targetType = field(formData, "targetType") === "group" ? "group" : "resource";
  const targetId = field(formData, targetType === "group" ? "groupId" : "resourceId");
  try {
    await saveServiceResourceRequirement({
      actorUserId: user.id,
      serviceId: field(formData, "serviceId"),
      variantId: optionalField(formData, "variantId"),
      resourceId: targetType === "resource" ? targetId : null,
      groupId: targetType === "group" ? targetId : null,
      quantity: intField(formData, "quantity", 1, "Cantidad"),
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar el requisito de recurso."));
  }
  revalidateResources();
  back();
}

export async function deleteResourceRequirementAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const id = field(formData, "id");
  if (!id) back("Requisito no válido.");
  try {
    await deleteServiceResourceRequirementAdmin({ actorUserId: user.id, id });
  } catch (error) {
    back(failure(error, "No se pudo eliminar el requisito de recurso."));
  }
  revalidateResources();
  back();
}

export async function createResourceBlockAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const tz = await timezone();
  const startsAt = toInstant(
    field(formData, "startDate"),
    field(formData, "startTime"),
    tz,
    "Inicio",
  );
  const endsAt = toInstant(
    field(formData, "endDate"),
    field(formData, "endTime"),
    tz,
    "Fin",
  );
  if (startsAt >= endsAt) back("El fin del bloqueo debe ser posterior al inicio.");
  try {
    await createResourceBlock({
      actorUserId: user.id,
      resourceId: field(formData, "resourceId"),
      kind: field(formData, "kind") === "maintenance" ? "maintenance" : "block",
      startsAt,
      endsAt,
      reason: optionalField(formData, "reason"),
    });
  } catch (error) {
    back(failure(error, "No se pudo crear el bloqueo de recurso."));
  }
  revalidateResources();
  back();
}

export async function deleteResourceBlockAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const id = field(formData, "id");
  if (!id) back("Bloqueo no válido.");
  try {
    await deleteResourceBlockAdmin({ actorUserId: user.id, id });
  } catch (error) {
    back(failure(error, "No se pudo eliminar el bloqueo de recurso."));
  }
  revalidateResources();
  back();
}
