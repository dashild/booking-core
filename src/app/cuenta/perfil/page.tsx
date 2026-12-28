import { getTranslations } from "next-intl/server";

import { AccountNav } from "../../../components/account/account-nav";
import {
  CustomerPreferencesPanel,
  type AccountConsentDefinition,
  type AccountConsentRecord,
  type AccountVisibleField,
} from "../../../components/account/customer-preferences-panel";
import { ProfileForm } from "../../../components/account/profile-form";
import { getPrimaryCustomerPhone } from "../../../domain/customer-contacts";
import {
  getCustomerCustomFieldValues,
  getCustomerPreferences,
  listConsentDefinitions,
  listCustomerConsents,
} from "../../../domain/customer-extensions";
import { getCustomerAccount } from "../../../lib/account";
import { prisma } from "../../../lib/prisma";
import {
  isEnglishLocale,
  readLocalizedText,
  readFieldOptions,
  resolveFieldOptionLabel,
} from "../../../lib/customer-extension-format";

export const dynamic = "force-dynamic";

function formatFieldValue(
  value: unknown,
  type: string,
  options: ReturnType<typeof readFieldOptions>,
  yesLabel: string,
  noLabel: string,
  locale: string | null | undefined,
): string {
  if (value === null || value === undefined) return "—";
  if (type === "boolean") return value === true ? yesLabel : noLabel;
  if (type === "select" && typeof value === "string") {
    return resolveFieldOptionLabel(value, options, locale);
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  return JSON.stringify(value);
}

export default async function CustomerProfilePage() {
  const { user, customer } = await getCustomerAccount("/cuenta/perfil");
  const t = await getTranslations("account.profile");
  const common = await getTranslations("common.actions");

  let consentDefinitions: AccountConsentDefinition[] = [];
  let consents: AccountConsentRecord[] = [];
  let preferences = {
    locale: null as string | null,
    channelEmail: true,
    channelInApp: true,
    remindersEnabled: true,
    securityAlerts: true,
  };
  let visibleFields: AccountVisibleField[] = [];
  let primaryPhone = "";

  if (customer) {
    const [definitions, customerConsents, customerPreferences, values, contacts] =
      await Promise.all([
        listConsentDefinitions({ ensureDefaults: true, activeOnly: true }),
        listCustomerConsents({ customerId: customer.id }),
        getCustomerPreferences({ customerId: customer.id }),
        getCustomerCustomFieldValues({
          customerId: customer.id,
          viewer: "customer",
        }),
        prisma.customerContact.findMany({
          where: { customerId: customer.id, isPrimary: true },
          select: { type: true, value: true, isPrimary: true },
        }),
      ]);
    primaryPhone = getPrimaryCustomerPhone(contacts) ?? "";
    const preferEnglish = isEnglishLocale(user.locale);
    consentDefinitions = definitions.map((definition) => {
      const title = readLocalizedText(definition.title);
      const body = readLocalizedText(definition.body);
      return {
        id: definition.id,
        slug: definition.slug,
        purpose: definition.purpose,
        version: definition.version,
        title: (preferEnglish ? title.en || title.es : title.es) || definition.slug,
        body: (preferEnglish ? body.en || body.es : body.es) || "",
        required: definition.required,
      };
    });
    consents = customerConsents.map((consent) => ({
      id: consent.id,
      slug: consent.slug,
      version: consent.version,
      granted: consent.granted,
      acceptedAt: consent.acceptedAt?.toISOString() ?? null,
      withdrawnAt: consent.withdrawnAt?.toISOString() ?? null,
      source: consent.source,
    }));
    preferences = {
      locale: customerPreferences.locale,
      channelEmail: customerPreferences.channelEmail,
      channelInApp: customerPreferences.channelInApp,
      remindersEnabled: customerPreferences.remindersEnabled,
      securityAlerts: customerPreferences.securityAlerts,
    };
    visibleFields = values.map((field) => {
      const label = readLocalizedText(field.label);
      const options = readFieldOptions(field.options);
      return {
        key: field.key,
        label: (preferEnglish ? label.en || label.es : label.es) || field.key,
        type: field.type,
        value: formatFieldValue(
          field.value,
          field.type,
          options,
          common("yes"),
          common("no"),
          user.locale,
        ),
      };
    });
  }

  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {t("eyebrow")}
          </p>
          <h1 id="profile-heading" className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">
            {t("title")}
          </h1>
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
            {t("subtitle")}
          </p>
        </div>
        {!customer ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-4 text-sm text-[color:var(--tpl-muted)]">
            {t("noCustomer")}
          </p>
        ) : null}
        <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
          <ProfileForm
            firstName={customer?.firstName ?? ""}
            lastName={customer?.lastName ?? ""}
            phone={primaryPhone}
            email={user.email}
            completeProfile={!customer}
          />
        </section>
        {customer ? (
          <CustomerPreferencesPanel
            preferences={preferences}
            consentDefinitions={consentDefinitions}
            consents={consents}
            visibleFields={visibleFields}
          />
        ) : null}
      </main>
    </>
  );
}
