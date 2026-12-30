import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { AccountNav } from "../../../components/account/account-nav";
import { getCustomerAccount } from "../../../lib/account";
import { listOwnerNotificationsWithCount } from "../../../lib/notification-center";
import {
  formatNotificationDateTime,
  parseNotificationFilter,
  type NotificationFilter,
} from "../../../lib/notification-ui";
import { prisma } from "../../../lib/prisma";
import {
  dismissNotificationAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account.notifications");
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

export default async function CustomerNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("account.notifications");
  const statusT = await getTranslations("notifications.statuses");
  const { user, customer } = await getCustomerAccount("/cuenta/notificaciones");
  const owner = { userId: user.id, customerId: customer?.id ?? null };
  const filter = parseNotificationFilter(first(params.filtro));

  const [{ notifications, unreadCount }, settings] = await Promise.all([
    listOwnerNotificationsWithCount(owner, filter, { limit: 100 }),
    prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true, locale: true },
    }),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const formatLocale = settings?.locale ?? "es-ES";

  return (
    <>
      <AccountNav notificationUnreadCount={unreadCount} />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
              {t("eyebrow")}
            </p>
            <h1 className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">
              {t("title")}
            </h1>
            <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
              {unreadCount === 0
                ? t("summaryNone")
                : unreadCount === 1
                  ? t("summaryUnreadOne", { count: unreadCount })
                  : t("summaryUnreadOther", { count: unreadCount })}
            </p>
          </div>
          {unreadCount > 0 ? (
            <form action={markAllNotificationsReadAction}>
              <button
                type="submit"
                className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)]"
              >
                {t("markAll")}
              </button>
            </form>
          ) : null}
        </div>

        <nav aria-label={t("filterLabel")} className="flex flex-wrap gap-2">
          {FILTERS.map((entry) => {
            const active = entry.value === filter;
            return (
              <Link
                key={entry.value}
                href={
                  entry.value === "all"
                    ? "/cuenta/notificaciones"
                    : `/cuenta/notificaciones?filtro=${entry.value}`
                }
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)] ${
                  active
                    ? "border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-accent)]"
                    : "border-[color:var(--tpl-control-border)] text-[color:var(--tpl-muted)] hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-text)]"
                }`}
              >
                {t(entry.key)}
              </Link>
            );
          })}
        </nav>

        {notifications.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-6 text-sm text-[color:var(--tpl-muted)]">
            {filter === "unread"
              ? t("emptyUnread")
              : filter === "read"
                ? t("emptyRead")
                : t("emptyAll")}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {notifications.map((notification) => {
              const unread = notification.readAt === null;
              return (
                <li
                  key={notification.id}
                  className={`rounded-2xl border p-5 ${
                    unread
                      ? "border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-card)]"
                      : "border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)]"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-[color:var(--tpl-text)]">
                          {notification.title}
                        </h2>
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                            unread
                              ? "border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-accent)]"
                              : "border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] text-[color:var(--tpl-muted)]"
                          }`}
                        >
                          {unread ? statusT("unread") : statusT("read")}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[color:var(--tpl-muted)]">
                        {formatNotificationDateTime(
                          notification.createdAt,
                          timezone,
                          formatLocale,
                        )}
                      </p>
                      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-[color:var(--tpl-muted)]">
                        {notification.body}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {notification.kind === "waitlist_offer" ? (
                      <Link
                        href="/cuenta/lista-espera"
                        className="inline-flex min-h-10 items-center rounded-full border border-[color:var(--tpl-primary-border)] px-4 text-sm font-semibold text-[color:var(--tpl-accent)] transition-colors hover:bg-[color:var(--tpl-primary-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)]"
                      >
                        {t("openWaitlist")}
                      </Link>
                    ) : null}
                    {unread ? (
                      <form action={markNotificationReadAction}>
                        <input type="hidden" name="id" value={notification.id} />
                        <button
                          type="submit"
                          className="inline-flex min-h-10 items-center rounded-full border border-[color:var(--tpl-primary-border)] px-4 text-sm font-semibold text-[color:var(--tpl-accent)] transition-colors hover:bg-[color:var(--tpl-primary-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)]"
                        >
                          {t("markRead")}
                        </button>
                      </form>
                    ) : null}
                    <form action={dismissNotificationAction}>
                      <input type="hidden" name="id" value={notification.id} />
                      <button
                        type="submit"
                        className="inline-flex min-h-10 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm font-semibold text-[color:var(--tpl-muted)] transition-colors hover:border-[color:var(--tpl-danger-border)] hover:text-[color:var(--tpl-danger)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-danger)]"
                      >
                        {t("dismiss")}
                      </button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <Link
          href="/cuenta"
          className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
        >
          {t("back")}
        </Link>
      </main>
    </>
  );
}
