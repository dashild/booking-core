import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";

import { DashboardWidgets, ResourceDetail, ResourceForm, ResourceTable } from "@dashild/admin";
import type { DashboardWidget } from "@dashild/admin";
import type { AdminPageProps } from "@dashild/admin/server";

import { PanelAccountPage } from "../components/dashild/account-page";
import { PanelShell } from "../components/dashild/panel-shell";
import {
  assertUniquePanelSlugs,
  isBuiltInAction,
  resolveFormActions,
  resolveTableActions,
  translate,
} from "@dashild/core";
import type {
  ActionDefinition,
  CurrentUser,
  PageDefinition,
  PoliciesDefinition,
  ResourceDefinition,
  WidgetDefinition,
} from "@dashild/core";
import {
  canPerform,
  canRunAction,
  PolicyDeniedError,
  resolvePolicy,
  type RelationManagerData,
} from "@dashild/core/server";

const GROUP_ORDER = ["Panel", "Operaciones", "Negocio"];
const ITEM_ORDER = [
  "dashboard",
  "calendar",
  "customers",
  "bookings",
  "staff",
  "services",
  "notifications",
  "availability",
  "settings",
];

const FILTER_LABELS: Record<string, Record<string, string>> = {
  status: {
    pending: "Pendiente",
    confirmed: "Confirmada",
    in_progress: "En curso",
    completed: "Completada",
    cancelled: "Cancelada",
    no_show: "No presentada",
    sent: "Enviado",
    failed: "Fallido",
  },
  source: {
    online: "Online",
    manual: "Panel",
    phone: "Teléfono",
    whatsapp: "WhatsApp",
    walk_in: "Presencial",
  },
  kind: {
    booking_created: "Reserva creada",
    booking_confirmed: "Reserva confirmada",
    booking_modified: "Reserva modificada",
    booking_cancelled: "Reserva cancelada",
    booking_reminder: "Recordatorio",
  },
};

function orderIndex(label: string): number {
  const index = GROUP_ORDER.indexOf(label);
  return index === -1 ? GROUP_ORDER.length : index;
}

function itemIndex(url: string): number {
  const slug = url.split("/").pop() ?? "";
  const index = ITEM_ORDER.indexOf(slug);
  return index === -1 ? ITEM_ORDER.length : index;
}

function translateFilterOptions(options: Record<string, Array<{ value: string; label: string }>>) {
  const next: Record<string, Array<{ value: string; label: string }>> = {};
  for (const [field, list] of Object.entries(options)) {
    const labels = FILTER_LABELS[field];
    next[field] = labels
      ? list.map((option) => (labels[option.value] ? { ...option, label: labels[option.value] } : option))
      : list;
  }
  return next;
}

async function loadDashboardWidgets<TUser extends CurrentUser>(
  definitions: readonly WidgetDefinition[],
  runtime: AdminPageProps<TUser>["runtime"],
  user: TUser,
  locale: NonNullable<AdminPageProps<TUser>["panel"]["locale"]>,
): Promise<DashboardWidget[]> {
  if (definitions.length === 0) return [];
  const ordered = [...definitions].sort((left, right) => (left.sort ?? 0) - (right.sort ?? 0));
  const db = runtime.client(user);
  const now = new Date();
  const widgets: DashboardWidget[] = [];

  for (const [index, definition] of ordered.entries()) {
    const base = {
      id: `${definition.type}-${index}`,
      title: definition.title,
      description: definition.description,
      width: definition.width ?? (definition.type === "chart" ? "half" : "full"),
      sort: definition.sort ?? 0,
    };
    try {
      if (definition.canView && !(await definition.canView({ user, locale }))) continue;
      if (definition.type === "stats") {
        const items = await definition.data({ user, db, locale, now });
        widgets.push({ ...base, type: "stats", items });
        continue;
      }
      if (definition.type === "chart") {
        const data = await definition.data({ user, db, locale, now });
        widgets.push({ ...base, type: "chart", chart: definition.chart, data });
        continue;
      }
      if (definition.type === "custom") {
        if (definition.render) {
          const content = await definition.render({ user, db, locale, now });
          widgets.push({ ...base, type: "custom", content });
          continue;
        }
        if (definition.component) {
          const data = definition.data
            ? await definition.data({ user, db, locale, now })
            : {};
          widgets.push({ ...base, type: "custom", component: definition.component, data });
          continue;
        }
        throw new Error("Custom widget needs a server render() or a component + data.");
      }
      const rows = await definition.data({ user, db, locale, now });
      widgets.push({
        ...base,
        type: "table",
        columns: definition.columns,
        rows,
        ...(definition.empty ? { empty: definition.empty } : {}),
        ...(definition.mobileCards !== undefined ? { mobileCards: definition.mobileCards } : {}),
      });
    } catch (error) {
      console.error(`[dashild] widget "${definition.title ?? index}" failed to load`, error);
      widgets.push({ ...base, type: "error" });
    }
  }
  return widgets;
}

async function resourceCapabilities<TUser extends CurrentUser>(
  resource: ResourceDefinition,
  policies: PoliciesDefinition<TUser>,
  locale: NonNullable<AdminPageProps<TUser>["panel"]["locale"]>,
  user: TUser,
) {
  const resolved = await resolvePolicy(resource, policies, user);
  if (!resolved.ok) {
    return { ok: false as const, canCreate: false, canView: false, canUpdate: false, canDelete: false, allowedActions: [] };
  }
  const candidate = resolved.policy.context.organizationId
    ? {
        organization: resolved.policy.context.organizationId,
        organizationId: resolved.policy.context.organizationId,
      }
    : undefined;
  const [canCreate, canView, canUpdate, canDelete] = await Promise.all([
    canPerform(resolved.policy, "create", candidate),
    canPerform(resolved.policy, "view"),
    canPerform(resolved.policy, "update"),
    canPerform(resolved.policy, "delete"),
  ]);
  const custom: ActionDefinition[] = [
    ...resolveTableActions(resource, locale),
    ...resolveFormActions(resource, locale),
  ].filter((action) => !isBuiltInAction(action.name));
  const allowedActions = (
    await Promise.all(
      custom.map(async (action) => ((await canRunAction(resolved.policy, action)) ? action.name : null)),
    )
  ).filter((name): name is string => name !== null);
  return {
    ok: true as const,
    canCreate,
    canView,
    canUpdate,
    canDelete,
    allowedActions: [...new Set(allowedActions)],
  };
}

async function ResourceContent<TUser extends CurrentUser>({
  runtime,
  resource,
  raw,
  locale,
  user,
  policies,
  deleteAction,
  runAction,
  exportAction,
  importAction,
  basePath,
}: {
  runtime: AdminPageProps<TUser>["runtime"];
  resource: ResourceDefinition;
  raw: Record<string, string | string[] | undefined>;
  locale: NonNullable<AdminPageProps<TUser>["panel"]["locale"]>;
  user: TUser;
  policies: PoliciesDefinition<TUser>;
  deleteAction: AdminPageProps<TUser>["deleteAction"];
  runAction: AdminPageProps<TUser>["runAction"];
  exportAction?: AdminPageProps<TUser>["exportAction"];
  importAction?: AdminPageProps<TUser>["importAction"];
  basePath: string;
}) {
  let data;
  try {
    data = await runtime.list(resource, raw, user);
  } catch (error) {
    if (error instanceof PolicyDeniedError) notFound();
    throw error;
  }
  const capabilities = await resourceCapabilities(resource, policies, locale, user);
  const filterOptions = resource.table.filters?.length
    ? translateFilterOptions((await runtime.filterOptions(resource, user)) as Record<string, Array<{ value: string; label: string }>>)
    : {};
  return (
    <ResourceTable
      resource={resource}
      rows={data.rows}
      total={data.total}
      params={data.params}
      locale={locale}
      canCreate={capabilities.canCreate}
      canView={capabilities.canView}
      canUpdate={capabilities.canUpdate}
      canDelete={capabilities.canDelete}
      allowedActions={capabilities.allowedActions}
      filterOptions={filterOptions}
      exportAction={exportAction}
      importAction={importAction}
      deleteAction={deleteAction}
      runAction={runAction}
      basePath={`${basePath}/${resource.navigation.slug}`}
    />
  );
}

async function ResourceFormPage<TUser extends CurrentUser>({
  runtime,
  resource,
  id,
  locale,
  user,
  policies,
  saveAction,
  runAction,
  basePath,
  mode,
}: {
  runtime: AdminPageProps<TUser>["runtime"];
  resource: ResourceDefinition;
  id?: string;
  locale: NonNullable<AdminPageProps<TUser>["panel"]["locale"]>;
  user: TUser;
  policies: PoliciesDefinition<TUser>;
  saveAction: AdminPageProps<TUser>["saveAction"];
  runAction: AdminPageProps<TUser>["runAction"];
  basePath: string;
  mode: "create" | "edit";
}) {
  const capabilities = await resourceCapabilities(resource, policies, locale, user);
  if (mode === "create" ? !capabilities.canCreate : !capabilities.canUpdate) notFound();
  let options;
  let values = null;
  try {
    options = await runtime.formOptions(resource, user, id);
    values = id ? await runtime.record(resource, id, user) : null;
  } catch (error) {
    if (error instanceof PolicyDeniedError) notFound();
    throw error;
  }
  if (id && !values) notFound();
  const title =
    mode === "create"
      ? translate(locale, "shell.createTitle", { label: resource.navigation.label })
      : translate(locale, "shell.editTitle", { label: resource.navigation.label });
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{translate(locale, "shell.formHint")}</p>
      </div>
      <ResourceForm
        slug={resource.navigation.slug}
        path={basePath}
        resource={resource}
        id={id}
        values={values}
        options={options}
        actions={resolveFormActions(resource, locale)}
        saveAction={saveAction}
        runAction={runAction}
        locale={locale}
        allowedActions={capabilities.allowedActions}
      />
    </div>
  );
}

async function ResourceViewPage<TUser extends CurrentUser>({
  runtime,
  resource,
  id,
  locale,
  user,
  policies,
  relationAction,
  basePath,
}: {
  runtime: AdminPageProps<TUser>["runtime"];
  resource: ResourceDefinition;
  id: string;
  locale: NonNullable<AdminPageProps<TUser>["panel"]["locale"]>;
  user: TUser;
  policies: PoliciesDefinition<TUser>;
  relationAction?: AdminPageProps<TUser>["relationAction"];
  basePath: string;
}) {
  let row;
  try {
    row = await runtime.record(resource, id, user);
  } catch (error) {
    if (error instanceof PolicyDeniedError) notFound();
    throw error;
  }
  if (!row) notFound();
  const capabilities = await resourceCapabilities(resource, policies, locale, user);
  let relations: RelationManagerData[] = [];
  if (relationAction) {
    try {
      relations = await runtime.relationManagers(resource, id, user);
    } catch (error) {
      if (!(error instanceof PolicyDeniedError)) throw error;
    }
  }
  return (
    <ResourceDetail
      resource={resource}
      path={basePath}
      row={row}
      locale={locale}
      canUpdate={capabilities.canUpdate}
      relations={relations}
      relationAction={relationAction}
    />
  );
}

export async function AdminPage<TUser extends CurrentUser>({
  panel,
  policies,
  runtime,
  saveAction,
  deleteAction,
  runAction,
  exportAction,
  importAction,
  relationAction,
  IconProvider,
  params,
  searchParams,
  theme,
  themeToggle = false,
  themeAction,
  accountHref,
  loginPath = "/login",
}: AdminPageProps<TUser>) {
  const user = await panel.auth.getCurrentUser();
  if (!user) redirect(`${loginPath}?next=${encodeURIComponent(panel.path)}`);

  const { dashild = [] } = await params;
  const raw = await searchParams;
  const [slug, second, third] = dashild;
  assertUniquePanelSlugs(panel);

  const resource = slug ? panel.resources.find((entry) => entry.navigation.slug === slug) : undefined;
  const locale = panel.locale ?? "en";
  const pageEntries: Array<{ definition: PageDefinition; visible: boolean }> = [];
  for (const definition of panel.pages ?? []) {
    const visible = definition.canView ? Boolean(await definition.canView({ user, locale })) : true;
    pageEntries.push({ definition, visible });
  }
  const page = slug
    ? pageEntries.find((entry) => entry.definition.slug === slug && entry.visible)?.definition
    : undefined;
  if (page && second) notFound();
  const isAccountPage = !resource && !page && slug === "cuenta";
  if (slug && !resource && !page && !isAccountPage) notFound();
  if (isAccountPage && second) notFound();

  const widgets =
    !resource && !page && !isAccountPage
      ? await loadDashboardWidgets(panel.widgets ?? [], runtime, user, locale)
      : [];

  const section = isAccountPage
    ? "Mi cuenta"
    : page
      ? page.label
      : !resource
        ? translate(locale, "shell.dashboard")
        : second === "create"
        ? translate(locale, "shell.createTitle", { label: resource.navigation.label })
        : third === "edit"
          ? translate(locale, "shell.editTitle", { label: resource.navigation.label })
          : resource.navigation.label;

  const nextPath = isAccountPage
    ? `${panel.path}/cuenta`
    : page
      ? `${panel.path}/${page.slug}`
      : resource
        ? `${panel.path}/${resource.navigation.slug}`
        : panel.path;

  const resourceEntries = await Promise.all(
    panel.resources.map(async (entry) => {
      const capabilities = await resourceCapabilities(entry, policies, locale, user);
      return { entry, visible: capabilities.ok && capabilities.canView };
    }),
  );
  const visibleResources =
    !resource && !page && !isAccountPage
      ? resourceEntries
          .filter((item) => item.visible)
          .map((item) => item.entry)
      : [];

  const groupsMap = new Map<
    string,
    { label: string; resources: Array<{ label: string; url: string; icon?: string; kind?: string }> }
  >();
  const dashboardGroup: { label: string; resources: Array<{ label: string; url: string; icon?: string; kind?: string }> } =
    groupsMap.get("Panel") ?? { label: "Panel", resources: [] };
  dashboardGroup.resources.push({
    label: translate(locale, "shell.dashboard"),
    url: panel.path,
    icon: "layout-dashboard",
    kind: "page",
  });
  groupsMap.set("Panel", dashboardGroup);

  for (const { entry, visible } of resourceEntries) {
    if (!visible) continue;
    const label = entry.navigation.group ?? "General";
    const group = groupsMap.get(label) ?? { label, resources: [] };
    group.resources.push({
      label: entry.navigation.label,
      url: `${panel.path}/${entry.navigation.slug}`,
      icon: entry.navigation.icon,
    });
    groupsMap.set(label, group);
  }
  for (const entry of pageEntries) {
    if (!entry.visible) continue;
    const label = entry.definition.group ?? "General";
    const group = groupsMap.get(label) ?? { label, resources: [] };
    group.resources.push({
      label: entry.definition.label,
      url: `${panel.path}/${entry.definition.slug}`,
      icon: entry.definition.icon,
      kind: "page",
    });
    groupsMap.set(label, group);
  }
  const groups = [...groupsMap.values()]
    .map((group) => ({
      ...group,
      resources: [...group.resources].sort((left, right) => itemIndex(left.url) - itemIndex(right.url)),
    }))
    .sort((left, right) => orderIndex(left.label) - orderIndex(right.label));

  const pageContent = page
    ? ((await page.render({ user, locale, path: panel.path, searchParams: raw })) as ReactNode)
    : null;

  const canEditStaff = Boolean(user.roles?.includes("owner"));
  const accountContent = isAccountPage ? (
    <PanelAccountPage user={user} basePath={panel.path} canEditStaff={canEditStaff} />
  ) : null;

  const dashboardContent = (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {translate(locale, "shell.dashboard")}
        </h1>
      </div>
      <DashboardWidgets widgets={widgets} locale={locale} />
      {visibleResources.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Recursos</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleResources.map((entry) => (
              <div
                key={entry.navigation.slug}
                className="flex items-center justify-between gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-xs"
              >
                <h3 className="min-w-0 truncate text-sm font-medium">
                  {entry.navigation.label}
                </h3>
                <Link
                  href={`${panel.path}/${entry.navigation.slug}`}
                  className="inline-flex min-h-9 shrink-0 items-center rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Abrir
                </Link>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );

  return (
    <IconProvider>
      <PanelShell
        title={panel.title}
        path={panel.path}
        section={section}
        theme={theme}
        primary={panel.theme?.primary}
        themeToggle={themeToggle}
        nextPath={nextPath}
        maxContentWidth={panel.maxContentWidth}
        sidebarCollapsible={panel.sidebar?.collapsible}
        groups={groups}
        user={{
          name: user.name ?? user.email ?? translate(locale, "shell.user"),
          email: user.email ?? "",
        }}
        signOut={panel.auth.signOut}
        themeAction={themeAction}
        locale={locale}
        timezone={panel.timezone ?? "Europe/Madrid"}
        accountHref={accountHref ?? `${panel.path}/cuenta`}
        brand={panel.brand}
      >
        {isAccountPage
          ? accountContent
          : page
            ? pageContent
            : !resource
              ? dashboardContent
              : second === "create"
                ? (
                    <ResourceFormPage
                      runtime={runtime}
                      resource={resource}
                      locale={locale}
                      user={user}
                      policies={policies}
                      saveAction={saveAction}
                      runAction={runAction}
                      basePath={panel.path}
                      mode="create"
                    />
                  )
                : second && third === "edit"
                  ? (
                      <ResourceFormPage
                        runtime={runtime}
                        resource={resource}
                        id={second}
                        locale={locale}
                        user={user}
                        policies={policies}
                        saveAction={saveAction}
                        runAction={runAction}
                        basePath={panel.path}
                        mode="edit"
                      />
                    )
                  : second
                    ? (
                        <ResourceViewPage
                          runtime={runtime}
                          resource={resource}
                          id={second}
                          locale={locale}
                          user={user}
                          policies={policies}
                          {...(relationAction ? { relationAction } : {})}
                          basePath={panel.path}
                        />
                      )
                    : (
                        <ResourceContent
                          runtime={runtime}
                          resource={resource}
                          raw={raw}
                          locale={locale}
                          user={user}
                          policies={policies}
                          deleteAction={deleteAction}
                          runAction={runAction}
                          exportAction={exportAction}
                          importAction={importAction}
                          basePath={panel.path}
                        />
                      )}
      </PanelShell>
    </IconProvider>
  );
}