import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { PrivacyRequestStatus } from "@prisma/client";

import { AdminShell } from "@dashild/admin";
import { resolveLocalized, translate } from "@dashild/core";

import {
  PrivacyCenter,
  type PanelPrivacyRequestView,
  type RetentionPolicyView,
  type RetentionRunView,
} from "../../../components/dashild/privacy-center";
import { AppIconProvider } from "../../../dashild/icons";
import { loadPanelNavigation } from "../../../dashild/navigation";
import { panel } from "../../../dashild/panel";
import { loadPanelRequest } from "../../../dashild/panel-request";
import { policies } from "../../../dashild/policies";
import { AppRegistryProvider } from "../../../dashild/registry";
import { toggleTheme } from "../../../dashild/server";
import {
  listPrivacyRequests,
  listRetentionPolicies,
  listRetentionRuns,
} from "../../../domain/privacy";
import { currentUserCan } from "../../../domain/rbac";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("privacy.panel");
  return {
    title: t("title"),
    robots: { index: false, follow: false },
  };
}

const STATUS_VALUES: readonly PrivacyRequestStatus[] = [
  "pending",
  "review",
  "approved",
  "rejected",
  "executing",
  "completed",
  "cancelled",
];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function numericCounts(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number",
  );
  return Object.fromEntries(entries);
}

export default async function PanelPrivacyRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("privacy.panel");
  const {
    user,
    theme,
    timezone,
    locale,
    formatLocale,
    panelAppearance,
  } = await loadPanelRequest(`${panel.path}/privacidad`);
  const { groups } = await loadPanelNavigation(panel, policies, user, locale);

  const canView = currentUserCan(user, "privacy.view");
  const canReview = currentUserCan(user, "privacy.review");
  const canExecute = currentUserCan(user, "privacy.execute");
  const canRetention = currentUserCan(user, "privacy.retention");
  const canRedactAudit = currentUserCan(user, "audit.redact");

  const rawStatus = (first(params.status) ?? "").trim();
  const filterStatus = (STATUS_VALUES as readonly string[]).includes(rawStatus)
    ? rawStatus
    : "";
  const filterCustomerId = (first(params.customerId) ?? "").trim().slice(0, 128);

  const [requests, retentionPolicies, runs] = await Promise.all([
    canView
      ? listPrivacyRequests({
          actorUserId: user.id,
          status: filterStatus ? (filterStatus as PrivacyRequestStatus) : null,
          customerId: filterCustomerId || null,
          limit: 100,
        })
      : Promise.resolve([]),
    canRetention
      ? listRetentionPolicies({ actorUserId: user.id })
      : Promise.resolve([]),
    canRetention || canView
      ? listRetentionRuns({ actorUserId: user.id, limit: 25 })
      : Promise.resolve([]),
  ]);

  const requestViews: PanelPrivacyRequestView[] = requests.map((request) => ({
    id: request.id,
    type: request.type,
    status: request.status,
    customerId: request.customerId,
    requesterUserId: request.requesterUserId,
    reason: request.reason,
    legalBasis: request.legalBasis,
    legalHold: request.legalHold,
    legalHoldReason: request.legalHoldReason,
    reviewNote: request.reviewNote,
    resolution: request.resolution,
    createdAt: request.createdAt.toISOString(),
    requestedAt: request.requestedAt.toISOString(),
    reviewedAt: request.reviewedAt ? request.reviewedAt.toISOString() : null,
    approvedAt: request.approvedAt ? request.approvedAt.toISOString() : null,
    executedAt: request.executedAt ? request.executedAt.toISOString() : null,
  }));

  const policyViews: RetentionPolicyView[] = retentionPolicies.map((policy) => ({
    id: policy.id,
    name: policy.name,
    scope: policy.scope,
    retentionDays: policy.retentionDays,
    action: policy.action,
    enabled: policy.enabled,
    legalHoldAware: policy.legalHoldAware,
    createdAt: policy.createdAt.toISOString(),
  }));

  const runViews: RetentionRunView[] = runs.map((run) => ({
    id: run.id,
    policyId: run.policyId,
    mode: run.mode,
    cutoff: run.cutoff ? run.cutoff.toISOString() : null,
    counts: numericCounts(run.counts),
    createdAt: run.createdAt.toISOString(),
  }));

  return (
    <AppRegistryProvider>
      <AppIconProvider>
        <AdminShell
          title={resolveLocalized(panel.title, locale)}
          path={panel.path}
          formatLocale={formatLocale}
          section={t("section")}
          theme={theme}
          primary={panelAppearance.primary}
          themeToggle={panel.theme?.toggle ?? false}
          nextPath={`${panel.path}/privacidad`}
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
          <PrivacyCenter
            timeZone={timezone}
            requests={requestViews}
            filterStatus={filterStatus}
            filterCustomerId={filterCustomerId}
            canView={canView}
            canReview={canReview}
            canExecute={canExecute}
            canRetention={canRetention}
            canRedactAudit={canRedactAudit}
            retentionPolicies={policyViews}
            retentionRuns={runViews}
          />
        </AdminShell>
      </AppIconProvider>
    </AppRegistryProvider>
  );
}
