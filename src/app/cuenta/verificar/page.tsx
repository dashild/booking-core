import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { AccountNotice } from "../../../components/account/account-ui";
import { linkCustomerForVerifiedUser } from "../../../domain/customer-accounts";
import { getCurrentUser } from "../../../lib/session";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function errorMessage(
  code: string | undefined,
  messages: { expired: string; invalid: string; fallback: string },
): string {
  if (code === "TOKEN_EXPIRED") return messages.expired;
  if (code === "INVALID_TOKEN" || code === "USER_NOT_FOUND") return messages.invalid;
  return messages.fallback;
}

export default async function CustomerVerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("auth.customer");
  const error = first(params.error);
  const user = await getCurrentUser();
  if (user?.role === "customer" && user.emailVerified) {
    await linkCustomerForVerifiedUser(user.id).catch(() => null);
  }
  const verified = Boolean(user?.role === "customer" && user.emailVerified);

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
          {t("areaEyebrow")}
        </p>
        <h1 className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)]">
          {t("verifyTitle")}
        </h1>
      </div>
      <section className="flex flex-col gap-4 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
        {error ? (
          <>
            <AccountNotice tone="error">
              {errorMessage(error, {
                expired: t("verifyErrorExpired"),
                invalid: t("verifyErrorInvalid"),
                fallback: t("verifyErrorDefault"),
              })}
            </AccountNotice>
            <Link
              href="/cuenta/login"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
            >
              {t("verifyGoLogin")}
            </Link>
          </>
        ) : verified ? (
          <>
            <AccountNotice>
              {t("verifyVerified")}
            </AccountNotice>
            <Link
              href="/cuenta"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
            >
              {t("verifyEnterAccount")}
            </Link>
          </>
        ) : (
          <>
            <AccountNotice tone="info">
              {t("verifyPendingNotice")}
            </AccountNotice>
            <Link
              href="/cuenta/login"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
            >
              {t("verifyGoLogin")}
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
