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
    <div className="barber-page flex min-h-svh flex-col bg-[#0b0b0c] text-[#f4efe6]">
      <PublicHeader
        name={businessName}
        logoUrl={logo}
        onlineBooking={settings?.onlineBooking ?? false}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex min-h-[70svh] max-w-xl flex-col justify-center gap-4 px-4 py-12">
        <h1 className="barber-display text-5xl leading-none">{t("title")}</h1>
        {verified ? (
          <p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">
            {t("verified")}
          </p>
        ) : null}
        {error === "rate" ? (
          <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {t("errors.rate")}
          </p>
        ) : null}
        {error === "invalid" ? (
          <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {t("errors.invalid")}
          </p>
        ) : null}

        {!verified && token ? (
          <form action={verifyGuestEmailAction}>
            <input type="hidden" name="token" value={token} />
            <p className="mb-3 text-sm text-[#e7e1d6]/70">
              {t("tokenPrompt")}
            </p>
            <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c]">
              {t("verifyEmail")}
            </button>
          </form>
        ) : null}

        {!verified && !token && reference ? (
          <form action={verifyGuestEmailAction} className="flex flex-col gap-3">
            <input type="hidden" name="ref" value={reference} />
            <p className="text-sm text-[#e7e1d6]/70">
              {t("codePrompt", { reference })}
            </p>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-[#e7e1d6]">
              <span>{t("codeLabel")}</span>
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                required
                maxLength={6}
                className="min-h-11 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-base tracking-[0.3em] text-[#f4efe6] outline-none focus-visible:border-[#f59e0b]"
              />
            </label>
            <div>
              <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c]">
                {t("verifyCode")}
              </button>
            </div>
          </form>
        ) : null}

        {!verified && !token && !reference && error !== "rate" ? (
          <p role="alert" className="text-sm text-[#e7e1d6]/70">
            {t("errors.missing")}
          </p>
        ) : null}

        <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b]">
          {common("backHomeArrow")}
        </Link>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
