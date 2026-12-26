import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { AccountNav } from "../../../components/account/account-nav";
import { AccountNotice } from "../../../components/account/account-ui";
import { MergeConfirmForm } from "../../../components/account/merge-confirm-form";
import { requireCustomerUser } from "../../../lib/account";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CustomerMergeConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireCustomerUser("/cuenta/confirmar-fusion");
  const t = await getTranslations("account.merge");
  const params = await searchParams;
  const verificationId = (first(params.verificationId) ?? "").trim().slice(0, 64);

  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
            {t("eyebrow")}
          </p>
          <h1 className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
            {t("title")}
          </h1>
          <p className="mt-3 text-sm text-[#e7e1d6]/65">
            {t("description")}
          </p>
        </div>
        <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
          {verificationId ? (
            <MergeConfirmForm verificationId={verificationId} />
          ) : (
            <AccountNotice tone="error">
              {t("invalidLink")}
            </AccountNotice>
          )}
        </section>
        <Link
          href="/cuenta"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b] underline underline-offset-4 hover:text-[#fbbf24]"
        >
          {t("back")}
        </Link>
      </main>
    </>
  );
}
