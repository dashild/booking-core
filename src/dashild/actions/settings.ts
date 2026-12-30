"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import {
  isPanelFontId,
  isPanelLogoUrl,
  isPanelPrimary,
  isPanelThemeMode,
  mergePanelAppearance,
} from "../../domain/panel-appearance";
import {
  bookingSettingsError,
  bookingSettingsSchema,
  checkboxValue,
  generalSettingsSchema,
  labelsSchema,
  parseTimeInput,
} from "../../domain/settings";
import { currentUserCan } from "../../domain/rbac";
import { StepUpRequiredError } from "../../domain/auth-security";
import {
  addBusinessHourWithAudit,
  deleteBusinessHourWithAudit,
  saveBusinessSettingsWithAudit,
} from "../../domain/settings-admin";
import { assertPanelActionSecurity } from "../../lib/auth-security";
import { assertDemoDatabaseIsolation, isDemoMode } from "../../lib/demo";
import { prisma } from "../../lib/prisma";
import {
  DEMO_PANEL_WRITE_BUDGET,
  isDemoRateLimited,
} from "../../lib/rate-limit";
import { getCurrentUser } from "../../lib/session";
import { PANEL_THEME_COOKIE } from "../panel-request";

const SETTINGS_PATH = "/dashboard/settings";

async function requireOwner() {
  const user = await getCurrentUser();
  if (!user) throw new Error("No autenticado.");
  if (!currentUserCan(user, "settings.manage")) throw new Error("Sin permiso.");
  return user;
}

function back(tab: string, error?: string): never {
  const query = new URLSearchParams({ tab });
  if (error) query.set("error", error);
  else query.set("saved", "1");
  redirect(`${SETTINGS_PATH}?${query.toString()}`);
}

async function guardDemoWrite(tab: string): Promise<void> {
  if (!isDemoMode()) return;
  assertDemoDatabaseIsolation();
  const limited = await isDemoRateLimited(
    DEMO_PANEL_WRITE_BUDGET.scope,
    DEMO_PANEL_WRITE_BUDGET.limit,
    DEMO_PANEL_WRITE_BUDGET.windowMs,
  );
  if (limited) {
    back(tab, "La demo pública limita los cambios por IP. Inténtalo de nuevo en unos minutos.");
  }
}

async function assertActionSecurity(
  user: Awaited<ReturnType<typeof getCurrentUser>>,
  tab: string,
): Promise<void> {
  try {
    await assertPanelActionSecurity(user);
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      back(tab, error.message);
    }
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: unknown }).code === "MFA_ENROLLMENT_REQUIRED"
    ) {
      back(tab, error.message);
    }
    console.error("No se pudo comprobar la seguridad de la sesión del panel", {
      error: error instanceof Error ? error.message : String(error),
    });
    back(
      tab,
      "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.",
    );
  }
}

async function saveSettings(
  data: Prisma.BusinessSettingsUncheckedUpdateInput,
  user: { id: string; role: string },
  reason: string,
) {
  await saveBusinessSettingsWithAudit({
    data,
    actorUserId: user.id,
    actorRole: user.role,
    reason,
  });
  revalidatePath(SETTINGS_PATH);
  revalidatePath("/");
}

export async function updateGeneralSettings(formData: FormData): Promise<void> {
  const user = await requireOwner();
  await assertActionSecurity(user, "general");
  await guardDemoWrite("general");
  const parsed = generalSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    back("general", parsed.error.issues[0]?.message ?? "Revisa los datos generales.");
  }
  await saveSettings(parsed.data, user, "Información general actualizada");
  back("general");
}

export async function updateLabels(formData: FormData): Promise<void> {
  const user = await requireOwner();
  await assertActionSecurity(user, "labels");
  await guardDemoWrite("labels");
  const parsed = labelsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    back("labels", parsed.error.issues[0]?.message ?? "Revisa las etiquetas.");
  }
  await saveSettings({ labels: parsed.data }, user, "Terminología actualizada");
  back("labels");
}

export async function updateBookingSettings(formData: FormData): Promise<void> {
  const user = await requireOwner();
  await assertActionSecurity(user, "booking");
  await guardDemoWrite("booking");
  const parsed = bookingSettingsSchema.safeParse({
    onlineBooking: checkboxValue(formData, "onlineBooking"),
    allowResourceOnlyPublicBooking: checkboxValue(formData, "allowResourceOnlyPublicBooking"),
    allowGuests: checkboxValue(formData, "allowGuests"),
    publicRegistration: checkboxValue(formData, "publicRegistration"),
    publicBookingMode: formData.get("publicBookingMode") ?? "both",
    allowThirdPartyBookings: checkboxValue(formData, "allowThirdPartyBookings"),
    allowPublicSeries: checkboxValue(formData, "allowPublicSeries"),
    autoConfirm: checkboxValue(formData, "autoConfirm"),
    requireGuestVerification: checkboxValue(formData, "requireGuestVerification"),
    guestVerificationMethod: formData.get("guestVerificationMethod") ?? "link",
    allowStaffSelection: checkboxValue(formData, "allowStaffSelection"),
    allowStaffAssignment: checkboxValue(formData, "allowStaffAssignment"),
    allowStaffOtherAgendas: checkboxValue(formData, "allowStaffOtherAgendas"),
    allowCancellation: checkboxValue(formData, "allowCancellation"),
    allowRescheduling: checkboxValue(formData, "allowRescheduling"),
    cancellationMinutes: formData.get("cancellationMinutes"),
    reschedulingMinutes: formData.get("reschedulingMinutes"),
    slotMinutes: formData.get("slotMinutes"),
    minLeadMinutes: formData.get("minLeadMinutes"),
    maxLeadDays: formData.get("maxLeadDays"),
    gapMinutes: formData.get("gapMinutes"),
    noShowToleranceMinutes: formData.get("noShowToleranceMinutes") ?? "15",
    pendingExpiryMinutes: formData.get("pendingExpiryMinutes") ?? "30",
    confirmationMessage: formData.get("confirmationMessage") ?? "",
  });
  if (!parsed.success) {
    back("booking", parsed.error.issues[0]?.message ?? "Revisa la configuración de reservas.");
  }
  const openingHours = await prisma.businessHour.count();
  const incoherence = bookingSettingsError(parsed.data, openingHours > 0);
  if (incoherence) back("booking", incoherence);
  await saveSettings(parsed.data, user, "Configuración de reservas actualizada");
  back("booking");
}

export async function addBusinessHour(formData: FormData): Promise<void> {
  const user = await requireOwner();
  await assertActionSecurity(user, "hours");
  await guardDemoWrite("hours");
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
  await addBusinessHourWithAudit({
    dayOfWeek,
    opensMinute,
    closesMinute,
    actorUserId: user.id,
  });
  revalidatePath(SETTINGS_PATH);
  back("hours");
}

export async function deleteBusinessHour(formData: FormData): Promise<void> {
  const user = await requireOwner();
  await assertActionSecurity(user, "hours");
  await guardDemoWrite("hours");
  const id = formData.get("id");
  if (typeof id !== "string" || !id) back("hours", "Franja no válida.");
  await deleteBusinessHourWithAudit({ id, actorUserId: user.id });
  revalidatePath(SETTINGS_PATH);
  back("hours");
}

const panelAppearanceInputSchema = z.object({
  themeMode: z.string().trim(),
  themePrimary: z.string().trim(),
  panelFont: z.string().trim(),
  logoUrl: z.string().trim().max(2048),
});

export async function updatePanelSettings(formData: FormData): Promise<void> {
  const user = await requireOwner();
  await assertActionSecurity(user, "panel");
  await guardDemoWrite("panel");
  const parsed = panelAppearanceInputSchema.safeParse({
    themeMode: formData.get("themeMode") ?? "",
    themePrimary: formData.get("themePrimary") ?? "",
    panelFont: formData.get("panelFont") ?? "",
    logoUrl: formData.get("logoUrl") ?? "",
  });
  if (!parsed.success) {
    back("panel", parsed.error.issues[0]?.message ?? "Revisa la apariencia del panel.");
  }
  const { themeMode, themePrimary, panelFont, logoUrl } = parsed.data;
  if (!isPanelThemeMode(themeMode)) back("panel", "El modo del tema no es válido.");
  if (!isPanelPrimary(themePrimary)) back("panel", "El color del tema no es válido.");
  if (!isPanelFontId(panelFont)) back("panel", "La tipografía elegida no es válida.");
  if (logoUrl !== "" && !isPanelLogoUrl(logoUrl)) {
    back("panel", "La URL del logo no es válida.");
  }

  const current = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { appearance: true },
  });
  const appearance = mergePanelAppearance(current?.appearance, {
    mode: themeMode,
    primary: themePrimary,
    font: panelFont,
    logoUrl: logoUrl || null,
  });
  await saveSettings(
    { appearance: appearance as Prisma.InputJsonValue },
    user,
    "Apariencia del panel actualizada",
  );

  const store = await cookies();
  store.set(PANEL_THEME_COOKIE, themeMode, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/cuenta");
  back("panel");
}
