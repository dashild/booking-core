import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { PublicFooter } from "../../../components/public/public-footer";
import { PublicHeader } from "../../../components/public/public-header";
import { safeImageUrl } from "../../../lib/media-url";
import { prisma } from "../../../lib/prisma";
import { verifyGuestEmailAction } from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.verify");
  return {
    title: t("metaTitle"),
    robots: { index: false, follow: false },
  };
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function VerifyGuestBookingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const token = first(query.token)?.trim();
  const reference = first(query.ref)?.trim();
  const verified = query.verificado === "1";
  const error = first(query.error);
  const t = await getTranslations("public.verify");
  const common = await getTranslations("common.actions");
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const businessName = settings?.name ?? "Booking Core";
  const logo = safeImageUrl(settings?.logoUrl);

  return (
    <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
      <PublicHeader
        name={businessName}
        logoUrl={logo}
        onlineBooking={settings?.onlineBooking ?? false}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex min-h-[70svh] max-w-xl flex-col justify-center gap-4 px-4 py-12">
        <h1 className="tpl-display text-5xl leading-none">{t("title")}</h1>
        {verified ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("verified")}
          </p>
        ) : null}
        {error === "rate" ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {t("errors.rate")}
          </p>
        ) : null}
        {error === "invalid" ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {t("errors.invalid")}
          </p>
        ) : null}

        {!verified && token ? (
          <form action={verifyGuestEmailAction}>
            <input type="hidden" name="token" value={token} />
            <p className="mb-3 text-sm text-[color:var(--tpl-muted)]">
              {t("tokenPrompt")}
            </p>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)]">
              {t("verifyEmail")}
            </button>
          </form>
        ) : null}

        {!verified && !token && reference ? (
          <form action={verifyGuestEmailAction} className="flex flex-col gap-3">
            <input type="hidden" name="ref" value={reference} />
            <p className="text-sm text-[color:var(--tpl-muted)]">
              {t("codePrompt", { reference })}
            </p>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]">
              <span>{t("codeLabel")}</span>
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                required
                maxLength={6}
                className="min-h-11 w-full rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base tracking-[0.3em] text-[color:var(--tpl-text)] focus-visible:border-[color:var(--tpl-primary)]"
              />
            </label>
            <div>
              <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)]">
                {t("verifyCode")}
              </button>
            </div>
          </form>
        ) : null}

        {!verified && !token && !reference && error !== "rate" ? (
          <p role="alert" className="text-sm text-[color:var(--tpl-muted)]">
            {t("errors.missing")}
          </p>
        ) : null}

        <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)]">
          {common("backHomeArrow")}
        </Link>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
