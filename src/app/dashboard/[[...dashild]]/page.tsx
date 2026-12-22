// dashild:generated 0.1.0-alpha.15
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { DEFAULT_THEME_MODE, type ThemeMode } from "@dashild/admin";

import { AdminPage } from "../../../dashild/admin-page";
import { AppIconProvider } from "../../../dashild/icons";
import { AppRegistryProvider } from "../../../dashild/registry";
import { panel } from "../../../dashild/panel";
import { policies } from "../../../dashild/policies";
import { createRuntime } from "../../../dashild/runtime";
import { prisma } from "../../../lib/prisma";
import {
  deleteResource,
  runRelationAction,
  runResourceAction,
  saveResource,
  toggleTheme,
} from "../../../dashild/server";

/**
 * Dashild mount route.
 *
 * Routing, policy and data loading live in @dashild/admin/server. This file
 * only wires the app's session and server actions.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Administración",
  robots: { index: false, follow: false },
};

type SearchParams = Record<string, string | string[] | undefined>;

const THEME_COOKIE = "dashild_theme";

export default async function DashildPage({
  params,
  searchParams,
}: {
  params: Promise<{ dashild?: string[] }>;
  searchParams: Promise<SearchParams>;
}) {
  const user = await panel.auth.getCurrentUser();
  if (!user) redirect("/login?next=%2Fdashboard");
  if (user.role === "customer") notFound();

  const store = await cookies();
  const cookieTheme = store.get(THEME_COOKIE)?.value;
  const theme: ThemeMode =
    cookieTheme === "light" || cookieTheme === "dark" || cookieTheme === "system"
      ? cookieTheme
      : panel.theme?.defaultMode ?? DEFAULT_THEME_MODE;
  const business = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  const timezone = business?.timezone?.trim() || panel.timezone || "Europe/Madrid";
  const runtime = createRuntime(timezone);

  return (
    <AppRegistryProvider>
      <AdminPage
        panel={{
          ...panel,
          timezone,
          auth: { ...panel.auth, getCurrentUser: async () => user },
        }}
        policies={policies}
        runtime={runtime}
        saveAction={saveResource}
        deleteAction={deleteResource}
        runAction={runResourceAction}
        relationAction={runRelationAction}
        IconProvider={AppIconProvider}
        params={params}
        searchParams={searchParams}
        theme={theme}
        themeToggle={panel.theme?.toggle ?? false}
        themeAction={toggleTheme}
      />
    </AppRegistryProvider>
  );
}
