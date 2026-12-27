import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { CustomerForgotForm } from "../../../components/account/customer-forgot-form";

export const dynamic = "force-dynamic";

export default async function CustomerForgotPage() {
  const t = await getTranslations("auth.customer");
  return (
    <main id="contenido" className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
          {t("areaEyebrow")}
        </p>
        <h1 id="forgot-heading" className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)]">
          {t("forgotTitle")}
        </h1>
        <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
          {t("forgotSubtitle")}
        </p>
      </div>
      <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
        <CustomerForgotForm />
      </section>
      <p className="text-center text-xs text-[color:var(--tpl-muted)]">
        <Link href="/cuenta/login" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-[color:var(--tpl-primary)]">
          {t("forgotBackToLogin")}
        </Link>
      </p>
    </main>
  );
}
