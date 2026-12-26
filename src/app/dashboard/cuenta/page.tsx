import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { AdminShell } from "@dashild/admin";
import { resolveLocalized, translate } from "@dashild/core";

import { PanelAccountPage } from "../../../components/dashild/account-page";
import { AppIconProvider } from "../../../dashild/icons";
import { loadPanelNavigation } from "../../../dashild/navigation";
import { currentUserCan } from "../../../domain/rbac";
import { panel } from "../../../dashild/panel";
import { loadPanelRequest } from "../../../dashild/panel-request";
import { policies } from "../../../dashild/policies";
import { AppRegistryProvider } from "../../../dashild/registry";
import { toggleTheme } from "../../../dashild/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("panel.account");
  return {
    title: t("title"),
    robots: { index: false, follow: false },
  };
}

export default async function PanelAccountRoute() {
  const t = await getTranslations("panel.account");
  const { user, theme, timezone, locale, formatLocale, panelAppearance } =
    await loadPanelRequest(`${panel.path}/cuenta`);
  const { groups } = await loadPanelNavigation(panel, policies, user, locale);
  const canEditStaff = currentUserCan(user, "staff.manage");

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
          nextPath={`${panel.path}/cuenta`}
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
          <PanelAccountPage
            user={user}
            basePath={panel.path}
            canEditStaff={canEditStaff}
          />
        </AdminShell>
      </AppIconProvider>
    </AppRegistryProvider>
  );
}
