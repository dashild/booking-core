import { getTranslations } from "next-intl/server";

import { AccountNav } from "../../../components/account/account-nav";
import {
  PrivacyCenter,
  type CustomerConsentView,
  type OwnPrivacyRequestView,
} from "../../../components/account/privacy-center";
import { canTransitionPrivacyRequest, listOwnPrivacyRequests } from "../../../domain/privacy";
import { getCustomerAccount } from "../../../lib/account";
import { prisma } from "../../../lib/prisma";

export const dynamic = "force-dynamic";

export default async function CustomerPrivacyPage() {
  const { user, customer } = await getCustomerAccount("/cuenta/privacidad");
  const t = await getTranslations("privacy.customer");
  const [requests, consents] = await Promise.all([
    listOwnPrivacyRequests({ userId: user.id }),
    customer
      ? prisma.customerConsent.findMany({
          where: { customerId: customer.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            granted: true,
            version: true,
            acceptedAt: true,
            withdrawnAt: true,
            createdAt: true,
            definition: { select: { slug: true, purpose: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const requestViews: OwnPrivacyRequestView[] = requests.map((request) => ({
    id: request.id,
    type: request.type,
    status: request.status,
    reason: request.reason,
    resolution: request.resolution,
    createdAt: request.createdAt.toISOString(),
    requestedAt: request.requestedAt.toISOString(),
    executedAt: request.executedAt ? request.executedAt.toISOString() : null,
    canCancel: canTransitionPrivacyRequest(request.status, "cancelled"),
  }));

  const consentViews: CustomerConsentView[] = consents.map((consent) => ({
    id: consent.id,
    slug: consent.definition.slug,
    purpose: String(consent.definition.purpose),
    version: consent.version,
    granted: consent.granted,
    acceptedAt: consent.acceptedAt ? consent.acceptedAt.toISOString() : null,
    withdrawnAt: consent.withdrawnAt ? consent.withdrawnAt.toISOString() : null,
    createdAt: consent.createdAt.toISOString(),
  }));

  return (
    <>
      <AccountNav />
      <main
        id="contenido"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6"
      >
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {t("eyebrow")}
          </p>
          <h1 className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">
            {t("title")}
          </h1>
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
            {t("subtitle")}
          </p>
        </div>
        <PrivacyCenter
          requests={requestViews}
          consents={consentViews}
          hasCustomer={Boolean(customer)}
        />
      </main>
    </>
  );
}
