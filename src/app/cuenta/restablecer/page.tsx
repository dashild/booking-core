import { getTranslations } from "next-intl/server";

import { CustomerResetForm } from "../../../components/account/customer-reset-form";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CustomerResetPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("auth.customer");
  const token = first(params.token) ?? "";
  const queryError = first(params.error);

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
          {t("areaEyebrow")}
        </p>
        <h1 id="reset-heading" className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)]">
          {t("resetTitle")}
        </h1>
        <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
          {t("resetSubtitle")}
        </p>
      </div>
      <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
        {queryError ? (
          <div className="flex flex-col gap-4">
            <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] px-3 py-2 text-sm text-[color:var(--tpl-danger)]">
              {t("resetInvalidLink")}
            </p>
            <a
              href="/cuenta/recuperar"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
            >
              {t("resetRequestNew")}
            </a>
          </div>
        ) : (
          <CustomerResetForm token={token} />
        )}
      </section>
    </main>
  );
}
