"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Prisma } from "@prisma/client";

import {
  bookingSettingsError,
  bookingSettingsSchema,
  checkboxValue,
  generalSettingsSchema,
  labelsSchema,
  parseTimeInput,
} from "../../domain/settings";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const SETTINGS_PATH = "/dashboard/settings";

async function requireOwner() {
  const user = await getCurrentUser();
  if (!user) throw new Error("No autenticado.");
  if (!user.roles.includes("owner")) throw new Error("Sin permiso.");
  return user;
}

function back(tab: string, error?: string): never {
  const query = new URLSearchParams({ tab });
  if (error) query.set("error", error);
  else query.set("saved", "1");
  redirect(`${SETTINGS_PATH}?${query.toString()}`);
}

async function saveSettings(data: Prisma.BusinessSettingsUncheckedUpdateInput) {
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: data,
    create: {
      id: 1,
      name: "Mi negocio",
      ...data,
    } as Prisma.BusinessSettingsUncheckedCreateInput,
  });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/");
}

export async function updateGeneralSettings(formData: FormData): Promise<void> {
  await requireOwner();
  const parsed = generalSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    back("general", parsed.error.issues[0]?.message ?? "Revisa los datos generales.");
  }
  await saveSettings(parsed.data);
  back("general");
}

export async function updateLabels(formData: FormData): Promise<void> {
  await requireOwner();
  const parsed = labelsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    back("labels", parsed.error.issues[0]?.message ?? "Revisa las etiquetas.");
  }
  await saveSettings({ labels: parsed.data });
  back("labels");
}

export async function updateBookingSettings(formData: FormData): Promise<void> {
  await requireOwner();
  const parsed = bookingSettingsSchema.safeParse({
    onlineBooking: checkboxValue(formData, "onlineBooking"),
    allowGuests: checkboxValue(formData, "allowGuests"),
    publicRegistration: checkboxValue(formData, "publicRegistration"),
    autoConfirm: checkboxValue(formData, "autoConfirm"),
    allowStaffSelection: checkboxValue(formData, "allowStaffSelection"),
    allowStaffAssignment: checkboxValue(formData, "allowStaffAssignment"),
    allowCancellation: checkboxValue(formData, "allowCancellation"),
    allowRescheduling: checkboxValue(formData, "allowRescheduling"),
    cancellationMinutes: formData.get("cancellationMinutes"),
    reschedulingMinutes: formData.get("reschedulingMinutes"),
    slotMinutes: formData.get("slotMinutes"),
    minLeadMinutes: formData.get("minLeadMinutes"),
    maxLeadDays: formData.get("maxLeadDays"),
    gapMinutes: formData.get("gapMinutes"),
    confirmationMessage: formData.get("confirmationMessage") ?? "",
  });
  if (!parsed.success) {
    back("booking", parsed.error.issues[0]?.message ?? "Revisa la configuración de reservas.");
  }
  const openingHours = await prisma.businessHour.count();
  const incoherence = bookingSettingsError(parsed.data, openingHours > 0);
  if (incoherence) back("booking", incoherence);
  await saveSettings(parsed.data);
  back("booking");
}

export async function addBusinessHour(formData: FormData): Promise<void> {
  await requireOwner();
  const dayOfWeek = Number(formData.get("dayOfWeek"));
  const opensMinute = parseTimeInput(formData.get("opensMinute"), false);
  const closesMinute = parseTimeInput(formData.get("closesMinute"), true);
  if (
    !Number.isInteger(dayOfWeek) ||
    dayOfWeek < 0 ||
    dayOfWeek > 6 ||
    opensMinute === null ||
    closesMinute === null ||
    opensMinute >= closesMinute
  ) {
    back("hours", "La franja debe tener un día válido y una hora de cierre posterior a la apertura.");
  }
  await prisma.businessHour.create({ data: { dayOfWeek, opensMinute, closesMinute } });
  revalidatePath(SETTINGS_PATH);
  back("hours");
}

export async function deleteBusinessHour(formData: FormData): Promise<void> {
  await requireOwner();
  const id = formData.get("id");
  if (typeof id !== "string" || !id) back("hours", "Franja no válida.");
  await prisma.businessHour.deleteMany({ where: { id } });
  revalidatePath(SETTINGS_PATH);
  back("hours");
}
