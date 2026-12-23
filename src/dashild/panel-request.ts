import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { DEFAULT_THEME_MODE, type ThemeMode } from "@dashild/admin";

import { readPanelAppearance } from "../domain/panel-appearance";
import { prisma } from "../lib/prisma";
import { panel } from "./panel";

export const PANEL_THEME_COOKIE = "dashild_theme";

/**
 * Shared request context for panel routes (dashboard catch-all and static
 * `/dashboard/cuenta`): session, theme cookie and the business timezone.
 */
export async function loadPanelRequest(nextPath = panel.path) {
  const user = await panel.auth.getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  if (user.role === "customer") notFound();

  const business = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true, appearance: true },
  });
  const panelAppearance = readPanelAppearance(business?.appearance);
  const store = await cookies();
  const cookieTheme = store.get(PANEL_THEME_COOKIE)?.value;
  const theme: ThemeMode =
    cookieTheme === "light" || cookieTheme === "dark" || cookieTheme === "system"
      ? cookieTheme
      : panelAppearance.mode ?? panel.theme?.defaultMode ?? DEFAULT_THEME_MODE;
  const timezone = business?.timezone?.trim() || panel.timezone || "Europe/Madrid";
  const locale = panel.locale ?? "es";

  return { user, theme, timezone, locale, panelAppearance };
}
