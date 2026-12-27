import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function NotFound() {
  const t = await getTranslations("errors.pages");
  return (
    <div className="tpl-page flex min-h-svh items-center justify-center bg-[color:var(--tpl-background)] p-6 text-[color:var(--tpl-text)]">
      <main className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-6">
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
          {t("notFoundEyebrow")}
        </p>
        <h1 className="tpl-display text-6xl leading-none text-[color:var(--tpl-text)]">
          {t("notFoundTitle")}
        </h1>
        <p className="text-sm leading-relaxed text-[color:var(--tpl-muted)]">
          {t("notFoundBody")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/"
            className="inline-flex min-h-12 items-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)]"
          >
            {t("backHome")}
          </Link>
          <Link
            href="/cuenta"
            className="inline-flex min-h-12 items-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)]"
          >
            {t("myAccount")}
          </Link>
        </div>
      </main>
    </div>
  );
}
