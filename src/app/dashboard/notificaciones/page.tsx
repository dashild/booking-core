import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AdminShell } from "@dashild/admin";
import { resolveLocalized, translate } from "@dashild/core";

import { AppIconProvider } from "../../../dashild/icons";
import { loadPanelNavigation } from "../../../dashild/navigation";
import { panel } from "../../../dashild/panel";
import { loadPanelRequest } from "../../../dashild/panel-request";
import { policies } from "../../../dashild/policies";
import { AppRegistryProvider } from "../../../dashild/registry";
import { toggleTheme } from "../../../dashild/server";
import {
  canUserViewNotifications,
  listOwnerNotificationsWithCount,
} from "../../../lib/notification-center";
import {
  formatNotificationDateTime,
  parseNotificationFilter,
  type NotificationFilter,
} from "../../../lib/notification-ui";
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
  const statusT = await getTranslations("notifications.statuses");
  const kindsT = await getTranslations("notifications.kinds");
  const { user, theme, timezone, locale, formatLocale, panelAppearance } =
    await loadPanelRequest(`${panel.path}/notificaciones`);
  if (!(await canUserViewNotifications(user))) notFound();
  const { groups } = await loadPanelNavigation(panel, policies, user, locale);

  const filter = parseNotificationFilter(first(params.filtro));
  const { notifications, unreadCount } = await listOwnerNotificationsWithCount(
    { userId: user.id },
    filter,
    { limit: 100 },
  );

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
                          {notification.kind === "waitlist_offer" ? (
                            <Link href="/dashboard/advanced-bookings#waitlist" className={secondaryButtonClassSmall}>
                              {t("openWaitlist")}
                            </Link>
                          ) : null}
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

          </div>
        </AdminShell>
      </AppIconProvider>
    </AppRegistryProvider>
  );
}
