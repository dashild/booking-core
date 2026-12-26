import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AdminShell } from "@dashild/admin";
import { resolveLocalized, translate } from "@dashild/core";

import {
  CustomerPreferencesForm,
  ReminderRuleCreateForm,
  ReminderRuleRow,
  TemplateEditor,
  type PreferenceDTO,
  type ReminderRuleDTO,
  type ServiceOption,
  type TemplateDTO,
} from "../../../components/dashild/notification-management";
import { AppIconProvider } from "../../../dashild/icons";
import { loadPanelNavigation } from "../../../dashild/navigation";
import { panel } from "../../../dashild/panel";
import { loadPanelRequest } from "../../../dashild/panel-request";
import { policies } from "../../../dashild/policies";
import { AppRegistryProvider } from "../../../dashild/registry";
import { toggleTheme } from "../../../dashild/server";
import { listNotificationPreferences } from "../../../domain/notification-preferences";
import {
  ensureDefaultReminderRules,
  listNotificationReminderRules,
} from "../../../domain/notification-reminders";
import {
  ALLOWED_TEMPLATE_VARIABLES,
  ensureDefaultTemplates,
  listNotificationTemplates,
} from "../../../domain/notification-templates";
import {
  canUserManageNotifications,
  canUserViewNotifications,
  listOwnerNotificationsWithCount,
} from "../../../lib/notification-center";
import {
  formatNotificationDateTime,
  groupTemplatesByKey,
  parseEntityId,
  parseNotificationFilter,
  type NotificationFilter,
} from "../../../lib/notification-ui";
import { prisma } from "../../../lib/prisma";
import {
  dismissPanelNotificationAction,
  markAllPanelNotificationsReadAction,
  markPanelNotificationReadAction,
} from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("notifications.panel");
  return {
    title: t("title"),
    robots: { index: false, follow: false },
  };
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const FILTERS: ReadonlyArray<{
  value: NotificationFilter;
  key: "filters.all" | "filters.unread" | "filters.read";
}> = [
  { value: "all", key: "filters.all" },
  { value: "unread", key: "filters.unread" },
  { value: "read", key: "filters.read" },
];

const KIND_KEYS = {
  booking_created: "booking_created",
  booking_received: "booking_received",
  booking_confirmed: "booking_confirmed",
  booking_modified: "booking_modified",
  booking_cancelled: "booking_cancelled",
  booking_reminder: "booking_reminder",
  booking_interrupted: "booking_interrupted",
  waitlist_offer: "waitlist_offer",
  account_verification: "account_verification",
  security_alert: "security_alert",
  privacy_request: "privacy_request",
} as const;

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const secondaryButtonClassPanel =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-50";
const secondaryButtonClassSmall =
  "inline-flex min-h-9 items-center justify-center rounded-md border border-input px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-50";
const dangerButtonClassSmall =
  "inline-flex min-h-9 items-center justify-center rounded-md border border-destructive/40 px-3 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50";

export default async function PanelNotificationsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("notifications.panel");
  const templatesT = await getTranslations("notifications.templates");
  const statusT = await getTranslations("notifications.statuses");
  const kindsT = await getTranslations("notifications.kinds");
  const { user, theme, timezone, locale, formatLocale, panelAppearance } =
    await loadPanelRequest(`${panel.path}/notificaciones`);
  if (!(await canUserViewNotifications(user))) notFound();
  const canManage = await canUserManageNotifications(user);
  const { groups } = await loadPanelNavigation(panel, policies, user, locale);

  const filter = parseNotificationFilter(first(params.filtro));
  const { notifications, unreadCount } = await listOwnerNotificationsWithCount(
    { userId: user.id },
    filter,
    { limit: 100 },
  );

  let templates: TemplateDTO[] = [];
  let reminderRules: ReminderRuleDTO[] = [];
  let services: Array<{ id: string; name: string }> = [];
  let preferences: { customerId: string; rows: PreferenceDTO[] } | null = null;
  let customerLookupError: string | null = null;

  if (canManage) {
    let templateRows = await listNotificationTemplates({
      actorUserId: user.id,
      includeVersions: true,
    });
    if (templateRows.length === 0) {
      await ensureDefaultTemplates();
      templateRows = await listNotificationTemplates({
        actorUserId: user.id,
        includeVersions: true,
      });
    }
    templates = groupTemplatesByKey(
      templateRows.map((row) => ({
        id: row.id,
        key: row.key,
        locale: row.locale === "en" ? ("en" as const) : ("es" as const),
        channel: row.channel === "in_app" ? ("in_app" as const) : ("email" as const),
        subject: row.subject,
        bodyText: row.bodyText,
        bodyHtml: row.bodyHtml ?? "",
        version: row.version,
        updatedAt: row.updatedAt.toISOString(),
        versions: (row.versions ?? []).map((version) => ({
          version: version.version,
          createdAt: version.createdAt.toISOString(),
        })),
      })),
    ).flatMap((group) => group.entries);

    let ruleRows = await listNotificationReminderRules({ actorUserId: user.id });
    if (ruleRows.length === 0) {
      await ensureDefaultReminderRules();
      ruleRows = await listNotificationReminderRules({ actorUserId: user.id });
    }
    reminderRules = ruleRows.map((rule) => ({
      id: rule.id,
      scope: rule.scope,
      serviceId: rule.serviceId,
      offsetMinutes: rule.offsetMinutes,
      enabled: rule.enabled,
      essential: rule.essential,
    }));

    services = await prisma.service.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });

    const rawCustomerId = first(params.cliente)?.trim();
    if (rawCustomerId) {
      const customerId = parseEntityId(rawCustomerId);
      if (!customerId) {
        customerLookupError = t("lookupInvalid");
      } else {
        const customer = await prisma.customer.findUnique({
          where: { id: customerId },
          select: { id: true },
        });
        if (!customer) {
          customerLookupError = t("lookupNotFound");
        } else {
          const rows = await listNotificationPreferences({ customerId: customer.id });
          preferences = {
            customerId: customer.id,
            rows: rows.map((row) => ({
              category: row.category,
              channel: row.channel,
              enabled: row.enabled,
            })),
          };
        }
      }
    }
  }

  const serviceOptions: ServiceOption[] = services;

  return (
    <AppRegistryProvider>
      <AppIconProvider>
        <AdminShell
          title={resolveLocalized(panel.title, locale)}
          path={panel.path}
          formatLocale={formatLocale}
          section={t("section")}
          theme={theme}
          primary={panelAppearance.primary}
          themeToggle={panel.theme?.toggle ?? false}
          nextPath={`${panel.path}/notificaciones`}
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
          <div className="flex max-w-5xl flex-col gap-8">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("subtitle")}
              </p>
            </div>

            <section className="rounded-xl border p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">{t("myNotifications")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {unreadCount === 0
                      ? t("unreadNone")
                      : unreadCount === 1
                        ? t("unreadCountOne", { count: unreadCount })
                        : t("unreadCountOther", { count: unreadCount })}
                  </p>
                </div>
                {unreadCount > 0 ? (
                  <form action={markAllPanelNotificationsReadAction}>
                    <button type="submit" className={secondaryButtonClassSmall}>
                      {t("markAllRead")}
                    </button>
                  </form>
                ) : null}
              </div>

              <nav aria-label={t("filterLabel")} className="mt-4 flex flex-wrap gap-2">
                {FILTERS.map((entry) => {
                  const active = entry.value === filter;
                  return (
                    <Link
                      key={entry.value}
                      href={
                        entry.value === "all"
                          ? "/dashboard/notificaciones"
                          : `/dashboard/notificaciones?filtro=${entry.value}`
                      }
                      aria-current={active ? "page" : undefined}
                      className={`inline-flex min-h-9 items-center rounded-md border px-3 text-sm ${
                        active
                          ? "border-primary/50 bg-primary/10 font-medium"
                          : "border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                      }`}
                    >
                      {t(entry.key)}
                    </Link>
                  );
                })}
              </nav>

              {notifications.length === 0 ? (
                <p className="mt-4 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  {filter === "unread"
                    ? t("emptyUnread")
                    : filter === "read"
                      ? t("emptyRead")
                      : t("emptyAll")}
                </p>
              ) : (
                <ul className="mt-4 flex flex-col gap-3">
                  {notifications.map((notification) => {
                    const unread = notification.readAt === null;
                    return (
                      <li
                        key={notification.id}
                        className={`rounded-lg border p-4 ${
                          unread ? "border-primary/40 bg-primary/5" : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-medium">{notification.title}</h3>
                              <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                                {unread ? statusT("unread") : statusT("read")}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {formatNotificationDateTime(
                                notification.createdAt,
                                timezone,
                                formatLocale,
                              )}{" "}
                              ·{" "}
                              {KIND_KEYS[notification.kind as keyof typeof KIND_KEYS]
                                ? kindsT(KIND_KEYS[notification.kind as keyof typeof KIND_KEYS])
                                : notification.kind}
                            </p>
                            <p className="mt-2 whitespace-pre-line text-sm">
                              {notification.body}
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {unread ? (
                            <form action={markPanelNotificationReadAction}>
                              <input type="hidden" name="id" value={notification.id} />
                              <button type="submit" className={secondaryButtonClassSmall}>
                                {t("markRead")}
                              </button>
                            </form>
                          ) : null}
                          <form action={dismissPanelNotificationAction}>
                            <input type="hidden" name="id" value={notification.id} />
                            <button type="submit" className={dangerButtonClassSmall}>
                              {t("dismiss")}
                            </button>
                          </form>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {canManage ? (
              <>
                <section id="plantillas" className="flex flex-col gap-4">
                  <div>
                    <h2 className="text-lg font-semibold">{templatesT("title")}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t("templatesDescription")}
                    </p>
                  </div>
                  {templates.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                      {t("templatesEmpty")}
                    </p>
                  ) : (
                    <div className="grid gap-4">
                      {templates.map((template) => (
                        <TemplateEditor
                          key={`${template.id}:${template.version}`}
                          template={template}
                          variables={ALLOWED_TEMPLATE_VARIABLES}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <section id="recordatorios" className="flex flex-col gap-4">
                  <div>
                    <h2 className="text-lg font-semibold">{t("reminderRulesTitle")}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t("reminderRulesDescription")}
                    </p>
                  </div>
                  <ReminderRuleCreateForm services={serviceOptions} />
                  {reminderRules.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                      {t("reminderRulesEmpty")}
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-3">
                      {reminderRules.map((rule) => (
                        <ReminderRuleRow
                          key={rule.id}
                          rule={rule}
                          services={serviceOptions}
                        />
                      ))}
                    </ul>
                  )}
                </section>

                <section id="preferencias" className="flex flex-col gap-4">
                  <div>
                    <h2 className="text-lg font-semibold">{t("customerPreferencesTitle")}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t("customerPreferencesDescription")}
                    </p>
                  </div>
                  <form
                    method="get"
                    action={`${panel.path}/notificaciones#preferencias`}
                    className="flex flex-wrap items-end gap-3 rounded-xl border p-5"
                  >
                    <label className={`${labelClass} min-w-64 flex-1`}>
                      <span>{t("customerIdLabel")}</span>
                      <input
                        name="cliente"
                        type="text"
                        required
                        maxLength={64}
                        defaultValue={preferences?.customerId ?? first(params.cliente) ?? ""}
                        className={inputClass}
                      />
                    </label>
                    <button type="submit" className={secondaryButtonClassPanel}>
                      {t("lookupPreferences")}
                    </button>
                  </form>
                  {customerLookupError ? (
                    <p
                      role="alert"
                      className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                      {customerLookupError}
                    </p>
                  ) : null}
                  {preferences ? (
                    <CustomerPreferencesForm
                      customerId={preferences.customerId}
                      preferences={preferences.rows}
                    />
                  ) : (
                    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                      {t("lookupPrompt")}
                    </p>
                  )}
                </section>
              </>
            ) : (
              <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                {t("readOnlyNotice")}
              </p>
            )}
          </div>
        </AdminShell>
      </AppIconProvider>
    </AppRegistryProvider>
  );
}
