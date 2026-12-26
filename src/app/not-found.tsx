import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function NotFound() {
  const t = await getTranslations("errors.pages");
  return (
    <div className="barber-page flex min-h-svh items-center justify-center bg-[#0b0b0c] p-6 text-[#f4efe6]">
      <main className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-white/10 bg-[#171717] p-6">
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          {t("notFoundEyebrow")}
        </p>
        <h1 className="barber-display text-6xl leading-none text-[#f8f3ea]">
          {t("notFoundTitle")}
        </h1>
        <p className="text-sm leading-relaxed text-[#e7e1d6]/70">
          {t("notFoundBody")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/"
            className="inline-flex min-h-12 items-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c]"
          >
            {t("backHome")}
          </Link>
          <Link
            href="/cuenta"
            className="inline-flex min-h-12 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6]"
          >
            {t("myAccount")}
          </Link>
        </div>
      </main>
    </div>
  );
}
