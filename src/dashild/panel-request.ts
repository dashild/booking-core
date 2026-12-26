import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import {
  DEFAULT_THEME_MODE,
  type ThemeMode,
} from "@dashild/admin";
import { resolveFormatLocale } from "@dashild/core";

import { resolveUserLocale } from "../i18n/config";
import { readPanelAppearance } from "../domain/panel-appearance";
import { requiresMfaEnrollment } from "../domain/auth-security";
import { currentUserCan } from "../domain/rbac";
import { prisma } from "../lib/prisma";
import { panel } from "./panel";

export const PANEL_THEME_COOKIE = "dashild_theme";

/**
 * Shared request context for panel routes (dashboard catch-all and static
 * `/dashboard/cuenta`): session, theme cookie and the business timezone.
 */
export async function loadPanelRequest(
  nextPath = panel.path,
  options: { allowPendingMfa?: boolean } = {},
) {
  const user = await panel.auth.getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  if (!currentUserCan(user, "panel.access")) notFound();

  const [business, mfaUser] = await Promise.all([
    prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: {
        timezone: true,
        locale: true,
        appearance: true,
        requireMfa: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: user.id },
      select: { twoFactorEnabled: true },
    }),
  ]);
  const twoFactorEnabled = mfaUser?.twoFactorEnabled === true;
  if (
    !options.allowPendingMfa &&
    requiresMfaEnrollment(
      { role: user.roles?.[0] ?? "", twoFactorEnabled },
      business,
    )
  ) {
    redirect(`${panel.path}/seguridad?mfa=required`);
  }
  const panelAppearance = readPanelAppearance(business?.appearance);
  const store = await cookies();
  const cookieTheme = store.get(PANEL_THEME_COOKIE)?.value;
  const theme: ThemeMode =
    cookieTheme === "light" || cookieTheme === "dark" || cookieTheme === "system"
      ? cookieTheme
      : panelAppearance.mode ?? panel.theme?.defaultMode ?? DEFAULT_THEME_MODE;
  const timezone = business?.timezone?.trim() || panel.timezone || "Europe/Madrid";
  // Precedencia Dashild: preferencia del usuario → panel → inglés. El formato
  // regional (Intl) se mantiene independiente de la UI y del negocio.
  const userLocale =
    "locale" in user ? (user as { locale?: unknown }).locale : undefined;
  const locale = resolveUserLocale(userLocale, panel.locale);
  const formatLocale = resolveFormatLocale(
    locale,
    business?.locale?.trim() || panel.formatLocale,
  );

  return {
    user,
    theme,
    timezone,
    locale,
    formatLocale,
    panelAppearance,
    twoFactorEnabled,
  };
}
