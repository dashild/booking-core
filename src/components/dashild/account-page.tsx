import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CalendarDays, Pencil, ShieldCheck, UserRound } from "lucide-react";

import type { CurrentUser } from "@dashild/core";

import { panelRoleLabel } from "../../domain/roles";
import { prisma } from "../../lib/prisma";

const ROLE_TONES: Record<string, string> = {
  owner:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200",
  receptionist:
    "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-sky-200",
  staff:
    "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-400/10 dark:text-indigo-200",
};

export async function PanelAccountPage({
  user,
  basePath,
  canEditStaff,
}: {
  user: CurrentUser;
  basePath: string;
  canEditStaff: boolean;
}) {
  const t = await getTranslations("panel.account");
  const role = user.roles?.[0] ?? "staff";
  const staff = await prisma.staff.findUnique({
    where: { userId: user.id },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      photoUrl: true,
      specialty: true,
      email: true,
      active: true,
    },
  });
  const name = user.name?.trim() || user.email || t("title");

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("subtitle")}
        </p>
      </div>

      <section className="rounded-xl border p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
              {staff?.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={staff.photoUrl}
                  alt=""
                  className="size-full object-cover"
                />
              ) : (
                <UserRound className="size-5 text-muted-foreground" />
              )}
            </div>
            <div>
              <h2 className="text-base font-semibold">{name}</h2>
              <p className="text-sm text-muted-foreground">{user.email}</p>
            </div>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${ROLE_TONES[role] ?? "border-border bg-muted text-muted-foreground"}`}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            {panelRoleLabel(role)}
          </span>
        </div>
        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{t("accessEmailLabel")}</dt>
            <dd className="mt-0.5 break-all font-medium">{user.email ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("panelRoleLabel")}</dt>
            <dd className="mt-0.5 font-medium">{panelRoleLabel(role)}</dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-muted-foreground">
          {t.rich("roleAndEmailHelp", {
            security: (chunks) => (
              <Link
                href={`${basePath}/seguridad`}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {chunks}
              </Link>
            ),
            notifications: (chunks) => (
              <Link
                href={`${basePath}/notificaciones`}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {chunks}
              </Link>
            ),
            privacy: (chunks) => (
              <Link
                href={`${basePath}/privacidad`}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {chunks}
              </Link>
            ),
            extensions: (chunks) => (
              <Link
                href={`${basePath}/clientes-extensiones`}
                className="font-medium text-foreground underline underline-offset-4"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      </section>

      {staff ? (
        <section className="rounded-xl border p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">{t("staffCardTitle")}</h2>
              <p className="text-sm text-muted-foreground">
                {staff.firstName} {staff.lastName}
                {staff.specialty ? ` · ${staff.specialty}` : ""}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {staff.active ? t("active") : t("inactive")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href={`${basePath}/calendar`}
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-input px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
              >
                <CalendarDays className="size-4" aria-hidden="true" />
                {t("myCalendar")}
              </Link>
              {canEditStaff ? (
                <Link
                  href={`${basePath}/staff/${staff.id}/edit`}
                  className="inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <Pencil className="size-4" aria-hidden="true" />
                  {t("editStaff")}
                </Link>
              ) : null}
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
          {t("noStaff")}
        </section>
      )}
    </div>
  );
}
