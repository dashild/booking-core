import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";

import { AdminShell } from "@dashild/admin";
import { resolveLocalized, translate } from "@dashild/core";

import { SecurityCenter } from "../../../components/dashild/security-center";
import { AppIconProvider } from "../../../dashild/icons";
import { loadPanelNavigation } from "../../../dashild/navigation";
import { panel } from "../../../dashild/panel";
import { loadPanelRequest } from "../../../dashild/panel-request";
import { policies } from "../../../dashild/policies";
import { AppRegistryProvider } from "../../../dashild/registry";
import { toggleTheme } from "../../../dashild/server";
import {
  listOwnSessions,
  requiresMfaEnrollment,
} from "../../../domain/auth-security";
import { currentUserCan } from "../../../domain/rbac";
import { getCurrentAuthSession } from "../../../lib/auth-security";
import { listUserPasskeys } from "../../../lib/passkey-security";
import { prisma } from "../../../lib/prisma";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("security");
  return {
    title: t("title"),
    robots: { index: false, follow: false },
  };
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function PanelSecurityRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("security");
  const {
    user,
    theme,
    timezone,
    locale,
    formatLocale,
    panelAppearance,
    twoFactorEnabled,
  } = await loadPanelRequest(`${panel.path}/seguridad`, {
    allowPendingMfa: true,
  });
  const { groups } = await loadPanelNavigation(panel, policies, user, locale);
  const requestHeaders = new Headers(await headers());
  const authSession = await getCurrentAuthSession(requestHeaders);
  const currentSessionId = authSession?.session?.id ?? null;
  const [sessions, settings, passkeys] = await Promise.all([
    listOwnSessions(user.id, currentSessionId),
    prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: {
        requireMfa: true,
        stepUpMinutes: true,
        maxConcurrentSessions: true,
        sessionMaxAgeDays: true,
      },
    }),
    listUserPasskeys(user.id),
  ]);
  const policy = {
    requireMfa: settings?.requireMfa ?? false,
    stepUpMinutes: settings?.stepUpMinutes ?? 15,
    maxConcurrentSessions: settings?.maxConcurrentSessions ?? 10,
    sessionMaxAgeDays: settings?.sessionMaxAgeDays ?? 7,
  };
  const mfaRequired = requiresMfaEnrollment(
    { role: user.roles?.[0] ?? "", twoFactorEnabled },
    policy,
  );
  const canManagePolicy = currentUserCan(user, "settings.manage");

  const mfaFlash = first(params.mfa);
  const notice =
    mfaFlash === "activada"
      ? t("notices.mfaEnabled")
      : mfaFlash === "desactivada"
        ? t("notices.mfaDisabled")
        : first(params.password) === "changed"
          ? t("notices.passwordChanged")
          : first(params.sesion) === "revocada"
            ? t("notices.sessionRevoked")
            : first(params.sesiones) === "revocadas"
              ? t("notices.otherSessionsRevoked")
              : first(params.politica) === "guardada"
                ? t("policy.saved")
                : null;
  const warning =
    mfaRequired || mfaFlash === "required"
      ? t("mfa.panelRequiredWarning")
      : first(params.sesion) === "error"
        ? t("sessions.revokeError")
        : null;

  return (
    <AppRegistryProvider>
      <AppIconProvider>
        <AdminShell
          title={resolveLocalized(panel.title, locale)}
          path={panel.path}
          formatLocale={formatLocale}
          section={t("title")}
          theme={theme}
          primary={panelAppearance.primary}
          themeToggle={panel.theme?.toggle ?? false}
          nextPath={`${panel.path}/seguridad`}
          maxContentWidth={panel.maxContentWidth}
          sidebarCollapsible={panel.sidebar?.collapsible}
          groups={groups}
          user={{
            name: user.name ?? user.email ?? translate(locale, "shell.user"),
            email: user.email ?? "",
          }}
          signOut={panel.auth.signOut}
          themeAction={toggleTheme}
          locale={locale}
          timezone={timezone}
          accountHref={`${panel.path}/cuenta`}
          brand={{
            ...(panel.brand ?? {}),
            ...(panelAppearance.logoUrl ? { logo: panelAppearance.logoUrl } : {}),
          }}
        >
          <SecurityCenter
            sessions={sessions}
            passkeys={passkeys}
            mfaEnabled={twoFactorEnabled}
            mfaRequired={mfaRequired}
            canManagePolicy={canManagePolicy}
            policy={policy}
            timezone={timezone}
            notice={notice}
            warning={warning}
          />
        </AdminShell>
      </AppIconProvider>
    </AppRegistryProvider>
  );
}
