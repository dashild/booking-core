import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { AcceptInvitationForm } from "../../../components/account/accept-invitation-form";
import { AccountNotice } from "../../../components/account/account-ui";
import { getPendingInvitation } from "../../../domain/customer-invitations";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AcceptCustomerInvitationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("auth.customer");
  const token = first(params.token) ?? "";
  const invitation = await getPendingInvitation(token);
  const isTeam = Boolean(invitation && invitation.user.role !== "customer");
  const loginHref = isTeam ? "/login" : "/cuenta/login";
  const activeLoginHref = isTeam ? "/login?activada=1" : "/cuenta/login?activada=1";

  return (
    <main id="contenido" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-12 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
          {isTeam ? t("acceptTeamEyebrow") : t("acceptCustomerEyebrow")}
        </p>
        <h1 id="accept-heading" className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">
          {isTeam ? t("acceptTeamTitle") : t("acceptCustomerTitle")}
        </h1>
        <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
          {isTeam ? t("acceptTeamSubtitle") : t("acceptCustomerSubtitle")}
        </p>
      </div>
      <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
        {!invitation ? (
          <div className="flex flex-col gap-4">
            <AccountNotice tone="error">
              {t("acceptInvalidInvitation")}
            </AccountNotice>
            <Link
              href={loginHref}
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
            >
              {t("acceptGoLogin")}
            </Link>
          </div>
        ) : invitation.user.emailVerified ? (
          <div className="flex flex-col gap-4">
            <AccountNotice>{t("acceptAlreadyActive")}</AccountNotice>
            <Link
              href={activeLoginHref}
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
            >
              {t("acceptLogin")}
            </Link>
          </div>
        ) : (
          <AcceptInvitationForm
            token={token}
            email={invitation.user.email}
            name={invitation.user.name}
          />
        )}
      </section>
      <p className="text-xs leading-relaxed text-[color:var(--tpl-muted)]">
        {t.rich("acceptPrivacy", {
          privacy: (chunks) => (
            <Link href="/privacidad" className="text-[color:var(--tpl-primary)] underline underline-offset-4">
              {chunks}
            </Link>
          ),
          terms: (chunks) => (
            <Link href="/terminos" className="text-[color:var(--tpl-primary)] underline underline-offset-4">
              {chunks}
            </Link>
          ),
        })}
      </p>
    </main>
  );
}
