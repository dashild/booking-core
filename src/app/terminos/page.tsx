import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

import { LegalPage, describeBusiness } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.legal.pages.terms");
  return {
    title: t("metaTitle"),
    description: t("description"),
  };
}

export const dynamic = "force-dynamic";

export default async function TermsPage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const t = await getTranslations("public.legal.pages.terms");
  const legal = await getTranslations("public.legal");
  const business = describeBusiness(settings, legal("business.pending"));
  const allowCancellation = settings?.allowCancellation ?? false;
  const allowRescheduling = settings?.allowRescheduling ?? false;
  const cancellationMinutes = settings?.cancellationMinutes ?? 1440;
  const reschedulingMinutes = settings?.reschedulingMinutes ?? 1440;

  const minutesLabel = (minutes: number): string => {
    if (minutes <= 0) return legal("units.none");
    if (minutes % 1440 === 0) {
      const days = minutes / 1440;
      return legal(days === 1 ? "units.day" : "units.days", { count: days });
    }
    if (minutes % 60 === 0) {
      const hours = minutes / 60;
      return legal(hours === 1 ? "units.hour" : "units.hours", { count: hours });
    }
    return legal("units.minutes", { count: minutes });
  };

  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
  const mailto = (chunks: ReactNode) => (
    <a href={`mailto:${business.email}`}>{chunks}</a>
  );
  const businessValues = {
    controller: business.controller,
    taxId: business.taxId,
    address: business.address,
    email: business.email,
    phone: business.phone,
  };

  return (
    <LegalPage
      title={t("title")}
      updated={t("updated")}
      settings={settings}
    >
      <h2>{t("sections.holder.heading")}</h2>
      <p>{t.rich("sections.holder.body", { mailto, ...businessValues })}</p>

      <h2>{t("sections.object.heading")}</h2>
      <p>{t("sections.object.body")}</p>

      <h2>{t("sections.bookings.heading")}</h2>
      <p>{t("sections.bookings.p1")}</p>
      <p>{t("sections.bookings.p2")}</p>

      <h2>{t("sections.changes.heading")}</h2>
      <p>{t("sections.changes.intro")}</p>
      <ul>
        <li>
          {allowCancellation
            ? t.rich("sections.changes.cancelAllowed", {
                strong,
                notice: minutesLabel(cancellationMinutes),
              })
            : t.rich("sections.changes.cancelManaged", { strong })}
        </li>
        <li>
          {allowRescheduling
            ? t.rich("sections.changes.rescheduleAllowed", {
                strong,
                notice: minutesLabel(reschedulingMinutes),
              })
            : t.rich("sections.changes.rescheduleManaged", { strong })}
        </li>
      </ul>
      <p>{t("sections.changes.after")}</p>

      <h2>{t("sections.obligations.heading")}</h2>
      <ul>
        <li>{t("sections.obligations.items.truthful")}</li>
        <li>{t("sections.obligations.items.noAbuse")}</li>
        <li>{t("sections.obligations.items.respect")}</li>
        <li>{t("sections.obligations.items.noAccess")}</li>
      </ul>

      <h2>{t("sections.liability.heading")}</h2>
      <p>{t("sections.liability.body")}</p>

      <h2>{t("sections.law.heading")}</h2>
      <p>{t("sections.law.body")}</p>
    </LegalPage>
  );
}
