import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { AccountNav } from "../../../components/account/account-nav";
import { ClaimHistoryForm } from "../../../components/account/claim-history-form";
import { ClaimLegacyForm } from "../../../components/account/claim-legacy-form";
import { requireCustomerUser } from "../../../lib/account";

export const dynamic = "force-dynamic";

export default async function CustomerClaimPage() {
  await requireCustomerUser("/cuenta/reclamar");
  const t = await getTranslations("account.claim");
  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {t("eyebrow")}
          </p>
          <h1 id="claim-heading" className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">
            {t("title")}
          </h1>
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
            {t("intro")}
          </p>
        </div>
        <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
          <h2 className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]">
            {t("legacyTitle")}
          </h2>
          <p className="mb-4 mt-2 text-sm text-[color:var(--tpl-muted)]">
            {t("legacyDescription")}
          </p>
          <ClaimLegacyForm />
        </section>
        <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
          <h2 className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]">
            {t("historyTitle")}
          </h2>
          <p className="mb-4 mt-2 text-sm text-[color:var(--tpl-muted)]">
            {t("historyDescription")}
          </p>
          <ClaimHistoryForm />
        </section>
        <Link
          href="/cuenta"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
        >
          {t("back")}
        </Link>
      </main>
    </>
  );
}
