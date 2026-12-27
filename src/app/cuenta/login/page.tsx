import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { AccountNotice } from "../../../components/account/account-ui";
import { CustomerLoginForm } from "../../../components/account/customer-login-form";
import { getCurrentUser } from "../../../lib/session";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CustomerLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (user) redirect(user.role === "customer" ? "/cuenta" : "/dashboard");
  const params = await searchParams;
  const t = await getTranslations("auth.customer");
  const next = first(params.next);

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
          {t("areaEyebrow")}
        </p>
        <h1 id="login-heading" className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)]">
          {t("loginTitle")}
        </h1>
        <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
          {t("loginSubtitle")}
        </p>
      </div>
      {params.pendiente === "1" ? (
        <AccountNotice tone="error">
          {t("pendingNotice")}
        </AccountNotice>
      ) : null}
      {params.restablecida === "1" ? (
        <AccountNotice>
          {t("resetNotice")}
        </AccountNotice>
      ) : null}
      {params.activada === "1" ? (
        <AccountNotice>
          {t("activatedNotice")}
        </AccountNotice>
      ) : null}
      <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
        <CustomerLoginForm next={next} />
      </section>
      <p className="text-center text-xs text-[color:var(--tpl-muted)]">
        {t("staffPrompt")}{" "}
        <Link href="/login" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-[color:var(--tpl-primary)]">
          {t("panelAccess")}
        </Link>
      </p>
    </main>
  );
}
