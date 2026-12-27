// dashild:generated 0.1.0-alpha.15
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { AdminPage } from "@dashild/admin/server";

import { AppIconProvider } from "../../../dashild/icons";
import { loadPanelNavigation } from "../../../dashild/navigation";
import { panel } from "../../../dashild/panel";
import { loadPanelRequest } from "../../../dashild/panel-request";
import { policies } from "../../../dashild/policies";
import { AppRegistryProvider } from "../../../dashild/registry";
import { resourcesForUser } from "../../../dashild/resource-access";
import { createRuntime } from "../../../dashild/runtime";
import {
  deleteResource,
  runRelationAction,
  runResourceAction,
  saveResource,
  saveWidgetPreferencesAction,
  toggleTheme,
} from "../../../dashild/server";

/**
 * Dashild mount route.
 *
 * Routing, policy and data loading live in @dashild/admin/server. This file
 * only wires the app's session, policies, visible navigation and server actions.
 */

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("panel.meta");
  return {
    title: t("title"),
    robots: { index: false, follow: false },
  };
}

type SearchParams = Record<string, string | string[] | undefined>;

export default async function DashildPage({
  params,
  searchParams,
}: {
  params: Promise<{ dashild?: string[] }>;
  searchParams: Promise<SearchParams>;
}) {
  const { user, theme, timezone, locale, formatLocale, panelAppearance } =
    await loadPanelRequest();
  const runtime = createRuntime(timezone, locale, formatLocale);
  const { visibleResources } = await loadPanelNavigation(panel, policies, user, locale);
  const scopedResources = resourcesForUser(visibleResources, user);

  return (
    <AppRegistryProvider>
      <AdminPage
        panel={{
          ...panel,
          resources: scopedResources,
          timezone,
          theme: {
            ...panel.theme,
            defaultMode: panelAppearance.mode,
            primary: panelAppearance.primary,
          },
          brand: {
            ...(panel.brand ?? {}),
            ...(panelAppearance.logoUrl ? { logo: panelAppearance.logoUrl } : {}),
          },
          auth: { ...panel.auth, getCurrentUser: async () => user },
        }}
        policies={policies}
        runtime={runtime}
        saveAction={saveResource}
        deleteAction={deleteResource}
        runAction={runResourceAction}
        relationAction={runRelationAction}
        widgetPreferencesAction={saveWidgetPreferencesAction}
        IconProvider={AppIconProvider}
        params={params}
        searchParams={searchParams}
        theme={theme}
        locale={locale}
        formatLocale={formatLocale}
        themeToggle={panel.theme?.toggle ?? false}
        themeAction={toggleTheme}
        accountHref={`${panel.path}/cuenta`}
      />
    </AppRegistryProvider>
  );
}
