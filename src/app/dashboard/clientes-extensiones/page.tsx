import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AdminShell } from "@dashild/admin";
import { resolveLocalized, translate } from "@dashild/core";

import { CustomerExtensionsCenter } from "../../../components/dashild/customer-extensions-center";
import { AppIconProvider } from "../../../dashild/icons";
import { loadPanelNavigation } from "../../../dashild/navigation";
import { panel } from "../../../dashild/panel";
import { loadPanelRequest } from "../../../dashild/panel-request";
import { policies } from "../../../dashild/policies";
import { AppRegistryProvider } from "../../../dashild/registry";
import { toggleTheme } from "../../../dashild/server";
import {
  getCustomerCustomFieldValues,
  getCustomerPreferences,
  listConsentDefinitions,
  listCustomFieldDefinitions,
  listCustomerConsents,
} from "../../../domain/customer-extensions";
import { currentUserCan } from "../../../domain/rbac";
import {
  formatFieldOptionsInput,
  readFieldOptions,
  readLocalizedText,
} from "../../../lib/customer-extension-format";
import type {
  PanelConsentDefinitionDTO,
  PanelCustomerExtensionPermissions,
  PanelFieldDefinitionDTO,
  PanelSelectedCustomerDTO,
} from "../../../lib/customer-extension-ui-types";
import { prisma } from "../../../lib/prisma";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("panel.extensions");
  return {
    title: t("metaTitle"),
    robots: { index: false, follow: false },
  };
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function formValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  return JSON.stringify(value);
}

export default async function PanelCustomerExtensionsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("panel.extensions");
  const nav = await getTranslations("panel.navigation");
  const {
    user,
    theme,
    timezone,
    locale,
    formatLocale,
    panelAppearance,
  } = await loadPanelRequest(`${panel.path}/clientes-extensiones`);
  const { groups } = await loadPanelNavigation(panel, policies, user, locale);
  const permissions: PanelCustomerExtensionPermissions = {
    viewCustomer: currentUserCan(user, "customer.view"),
    viewContacts: currentUserCan(user, "customer.view_contact"),
    editCustomer: currentUserCan(user, "customer.edit"),
    editFieldValues: currentUserCan(user, "customer.edit_custom_fields"),
    manageFields: currentUserCan(user, "customer.manage_custom_fields"),
    manageConsents: currentUserCan(user, "settings.manage"),
    editContacts: currentUserCan(user, "customer.edit_contact"),
    manageThirdParty: currentUserCan(user, "booking.manage"),
  };
  if (
    !Object.values(permissions).some(Boolean) &&
    !currentUserCan(user, "customer.create")
  ) {
    notFound();
  }

  const [settings, rawDefinitions, rawConsentDefinitions] = await Promise.all([
    prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { publicBookingMode: true, allowThirdPartyBookings: true },
    }),
    listCustomFieldDefinitions({ includeInactive: true }),
    listConsentDefinitions({ ensureDefaults: true }),
  ]);

  const definitions: PanelFieldDefinitionDTO[] = rawDefinitions.map(
    (definition) => {
      const label = readLocalizedText(definition.label);
      const options = readFieldOptions(definition.options);
      return {
        id: definition.id,
        key: definition.key,
        labelEs: label.es,
        labelEn: label.en,
        type: definition.type,
        options,
        optionsText: formatFieldOptionsInput(definition.options),
        required: definition.required,
        visibleToCustomer: definition.visibleToCustomer,
        active: definition.active,
        displayOrder: definition.displayOrder,
      };
    },
  );
  const consentDefinitions: PanelConsentDefinitionDTO[] =
    rawConsentDefinitions.map((definition) => {
      const title = readLocalizedText(definition.title);
      const body = readLocalizedText(definition.body);
      return {
        id: definition.id,
        slug: definition.slug,
        purpose: definition.purpose,
        version: definition.version,
        titleEs: title.es,
        titleEn: title.en,
        bodyEs: body.es,
        bodyEn: body.en,
        required: definition.required,
        active: definition.active,
      };
    });

  const selectedCustomerId = first(params.cliente)?.trim() || undefined;
  let selectedCustomer: PanelSelectedCustomerDTO | null = null;
  let lookupError: string | null = null;

  if (selectedCustomerId) {
    if (!permissions.viewCustomer) {
      lookupError = t("lookupErrorPermission");
    } else {
      const customer = await prisma.customer.findUnique({
        where: { id: selectedCustomerId },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          active: true,
          mergedIntoId: true,
        },
      });
      if (!customer) {
        lookupError = t("lookupErrorNotFound");
      } else {
        const [values, consents, preferences, contacts] = await Promise.all([
          getCustomerCustomFieldValues({
            customerId: customer.id,
            viewer: "panel",
          }),
          listCustomerConsents({ customerId: customer.id }),
          getCustomerPreferences({ customerId: customer.id }).catch(() => null),
          permissions.viewContacts
            ? prisma.customerContact.findMany({
                where: { customerId: customer.id },
                orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
                select: {
                  id: true,
                  type: true,
                  value: true,
                  isPrimary: true,
                  verifiedAt: true,
                  verificationSource: true,
                },
              })
            : Promise.resolve(null),
        ]);
        const preferEnglish = locale === "en";
        selectedCustomer = {
          id: customer.id,
          firstName: customer.firstName,
          lastName: customer.lastName,
          active: customer.active,
          merged: Boolean(customer.mergedIntoId),
          values: values.map((field) => {
            const label = readLocalizedText(field.label);
            return {
              definitionId: field.definitionId,
              key: field.key,
              label: (preferEnglish ? label.en || label.es : label.es) || field.key,
              type: field.type,
              value: formValue(field.value),
              visibleToCustomer: field.visibleToCustomer,
            };
          }),
          consents: consents.map((consent) => {
            const title = readLocalizedText(consent.title);
            return {
              id: consent.id,
              slug: consent.slug,
              purpose: consent.purpose,
              title: (preferEnglish ? title.en || title.es : title.es) || consent.slug,
              version: consent.version,
              granted: consent.granted,
              source: consent.source,
              acceptedAt: consent.acceptedAt?.toISOString() ?? null,
              withdrawnAt: consent.withdrawnAt?.toISOString() ?? null,
              definitionActive: consent.definitionActive,
            };
          }),
          preferences: preferences
            ? {
                locale: preferences.locale,
                channelEmail: preferences.channelEmail,
                channelInApp: preferences.channelInApp,
                remindersEnabled: preferences.remindersEnabled,
                securityAlerts: preferences.securityAlerts,
              }
            : {
                locale: null,
                channelEmail: true,
                channelInApp: true,
                remindersEnabled: true,
                securityAlerts: true,
              },
          contacts: contacts
            ? contacts.map((contact) => ({
                id: contact.id,
                type: contact.type,
                value: contact.value,
                isPrimary: contact.isPrimary,
                verifiedAt: contact.verifiedAt?.toISOString() ?? null,
                verificationSource: contact.verificationSource,
              }))
            : null,
        };
      }
    }
  }

  const editFieldId = permissions.manageFields
    ? first(params.editarCampo)?.trim()
    : undefined;
  const editConsentId = permissions.manageConsents
    ? first(params.editarConsentimiento)?.trim()
    : undefined;
  const editField =
    definitions.find((definition) => definition.id === editFieldId) ?? null;
  const editConsent =
    consentDefinitions.find((definition) => definition.id === editConsentId) ??
    null;

  return (
    <AppRegistryProvider>
      <AppIconProvider>
        <AdminShell
          title={resolveLocalized(panel.title, locale)}
          path={panel.path}
          formatLocale={formatLocale}
          section={nav("customers")}
          theme={theme}
          primary={panelAppearance.primary}
          themeToggle={panel.theme?.toggle ?? false}
          nextPath={`${panel.path}/clientes-extensiones`}
          maxContentWidth={panel.maxContentWidth}
          sidebarCollapsible={panel.sidebar?.collapsible}
          groups={groups}
          user={{
            name: user.name ?? user.email ?? translate(locale, "shell.user"),
            email: user.email ?? "",
          }}
          signOut={panel.auth.signOut}
          themeAction={toggleTheme}
          locale={locale}
          timezone={timezone}
          accountHref={`${panel.path}/cuenta`}
          brand={{
            ...(panel.brand ?? {}),
            ...(panelAppearance.logoUrl ? { logo: panelAppearance.logoUrl } : {}),
          }}
        >
          <CustomerExtensionsCenter
            permissions={permissions}
            settings={{
              publicBookingMode: settings?.publicBookingMode ?? "both",
              allowThirdPartyBookings:
                settings?.allowThirdPartyBookings ?? false,
            }}
            definitions={definitions}
            consentDefinitions={consentDefinitions}
            selectedCustomer={selectedCustomer}
            selectedCustomerId={selectedCustomerId}
            lookupError={lookupError}
            editField={editField}
            editConsent={editConsent}
          />
        </AdminShell>
      </AppIconProvider>
    </AppRegistryProvider>
  );
}
