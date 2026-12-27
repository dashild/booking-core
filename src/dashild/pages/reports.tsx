import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { definePage } from "@dashild/core";

import {
  formatReportCellValue,
  getReportData,
  getReportFormOptions,
  listReportDefinitions,
  ReportError,
  reportColumnAlign,
  reportStatusLabel,
  resolveReportAccess,
  type ReportActor,
  type ReportDataResult,
  type ReportKey,
} from "../../domain/reports";
import { currentUserCan, PermissionDeniedError } from "../../domain/rbac";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring";
const linkButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function readOptionId(
  value: string,
  options: readonly { id: string }[],
): string {
  return options.some((option) => option.id === value) ? value : "";
}

export const reportsPage = definePage({
  slug: "reports",
  label: { es: "Informes", en: "Reports" },
  icon: "chart",
  group: { es: "Negocio", en: "Business" },
  order: 45,
  canView: ({ user }) => currentUserCan(user, "report.view"),

  async render({ user, locale, formatLocale, timezone, path, searchParams }) {
    const t = await getTranslations("reports");
    const reportLocale = locale === "en" ? "en" : "es";
    const appUser = user as typeof user & {
      permissions?: readonly string[];
      role?: string | null;
    };
    const actor: ReportActor = {
      id: user.id,
      permissions: appUser.permissions ?? [],
      role: appUser.role ?? user.roles?.[0] ?? null,
      locale: reportLocale,
    };
    const access = resolveReportAccess(actor);
    if (!access.canView) {
      return (
        <div className="flex min-w-0 flex-col gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("title")}
          </h1>
          <p
            role="alert"
            className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
          >
            {t("forbidden")}
          </p>
        </div>
      );
    }
    const options = await getReportFormOptions({ actor });
    const definitions = options.reports.length > 0
      ? options.reports
      : listReportDefinitions(actor);
    const requestedReport = first(searchParams.report).trim();
    const reportKey: ReportKey = definitions.some(
      (definition) => definition.key === requestedReport,
    )
      ? (requestedReport as ReportKey)
      : definitions[0]?.key ?? "overview";

    const rawStaff = first(searchParams.staffId).trim();
    const staffId =
      options.access.scope === "business"
        ? readOptionId(rawStaff, options.staff)
        : options.staff[0]?.id ?? "";
    const serviceId = readOptionId(first(searchParams.serviceId).trim(), options.services);
    const resourceId = readOptionId(
      first(searchParams.resourceId).trim(),
      options.resources,
    );
    const categoryId = readOptionId(
      first(searchParams.categoryId).trim(),
      options.categories,
    );
    const rawStatus = first(searchParams.status).trim();
    const status = (options.statuses as readonly string[]).includes(rawStatus)
      ? rawStatus
      : "";
    const compareRaw = first(searchParams.compare).trim().toLowerCase();
    const compare = ["1", "true", "on", "yes"].includes(compareRaw);
    const rawFrom = first(searchParams.from).trim();
    const rawTo = first(searchParams.to).trim();
    const baseFilters: Record<string, unknown> = {};
    if (rawFrom) baseFilters.from = rawFrom;
    if (rawTo) baseFilters.to = rawTo;
    if (staffId) baseFilters.staffId = staffId;
    if (serviceId) baseFilters.serviceId = serviceId;
    if (resourceId) baseFilters.resourceId = resourceId;
    if (categoryId) baseFilters.categoryId = categoryId;
    if (status) baseFilters.status = status;
    if (compare) baseFilters.compare = "true";

    let data: ReportDataResult | null = null;
    let filterError: string | null = null;
    try {
      data = await getReportData({
        reportKey,
        filters: baseFilters,
        actor,
        channel: "panel",
      });
    } catch (error) {
      if (error instanceof ReportError && error.code === "invalid_filters") {
        filterError = t("errors.invalidFilters");
        try {
          data = await getReportData({
            reportKey,
            filters: compare ? { compare: "true" } : {},
            actor,
            channel: "panel",
          });
        } catch {
          data = null;
        }
      } else if (error instanceof PermissionDeniedError) {
        filterError = t("forbidden");
      } else if (error instanceof ReportError) {
        filterError = t("errors.generic");
      } else {
        throw error;
      }
    }

    const selectedDefinition =
      definitions.find((definition) => definition.key === reportKey) ??
      data?.definition;
    const hasData = Boolean(
      data?.tables.some((table) => table.rows.length > 0),
    );
    const exportParams = new URLSearchParams();
    exportParams.set("report", reportKey);
    if (data) {
      exportParams.set("from", data.period.fromDate);
      exportParams.set("to", data.period.toDate);
      if (data.filters.staffId) exportParams.set("staffId", data.filters.staffId);
      if (data.filters.serviceId) exportParams.set("serviceId", data.filters.serviceId);
      if (data.filters.resourceId) exportParams.set("resourceId", data.filters.resourceId);
      if (data.filters.categoryId) exportParams.set("categoryId", data.filters.categoryId);
      if (data.filters.status) exportParams.set("status", data.filters.status);
      if (data.filters.compare) exportParams.set("compare", "1");
    }
    const csvHref = `/api/reports/export?${new URLSearchParams([
      ...exportParams.entries(),
      ["format", "csv"],
    ]).toString()}`;
    const pdfHref = `/api/reports/export?${new URLSearchParams([
      ...exportParams.entries(),
      ["format", "pdf"],
    ]).toString()}`;
    const showExport = Boolean(options.access.canExport && hasData);
    const selectedTitle = selectedDefinition
      ? t(`definitions.${selectedDefinition.key}.title` as never)
      : t("title");
    const selectedDescription = selectedDefinition
      ? t(`definitions.${selectedDefinition.key}.description` as never)
      : t("description");
    const fromDefault = rawFrom || data?.period.fromDate || "";
    const toDefault = rawTo || data?.period.toDate || "";
    const previousLabel =
      data?.period.previous
        ? `${data.period.previous.fromDate} — ${data.period.previous.toDate}`
        : "";

    return (
      <div className="flex min-w-0 max-w-6xl flex-col gap-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>

        <form
          method="get"
          action={`${path}/reports`}
          aria-label={t("filters.legend")}
          className="min-w-0 rounded-lg border p-4"
        >
          <fieldset className="flex min-w-0 flex-col gap-4">
            <legend className="mb-1 text-base font-medium">
              {t("filters.legend")}
            </legend>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className={labelClass}>
                <span>{t("filters.report")}</span>
                <select name="report" defaultValue={reportKey} className={inputClass}>
                  {definitions.map((definition) => (
                    <option key={definition.key} value={definition.key}>
                      {t(`definitions.${definition.key}.title` as never)}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                <span>{t("filters.from")}</span>
                <input
                  type="date"
                  name="from"
                  defaultValue={fromDefault}
                  className={inputClass}
                />
              </label>
              <label className={labelClass}>
                <span>{t("filters.to")}</span>
                <input
                  type="date"
                  name="to"
                  defaultValue={toDefault}
                  className={inputClass}
                />
              </label>
              {options.access.scope === "business" && options.staff.length > 0 ? (
                <label className={labelClass}>
                  <span>{t("filters.staff")}</span>
                  <select name="staffId" defaultValue={staffId} className={inputClass}>
                    <option value="">{t("filters.allStaff")}</option>
                    {options.staff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {options.services.length > 0 ? (
                <label className={labelClass}>
                  <span>{t("filters.service")}</span>
                  <select name="serviceId" defaultValue={serviceId} className={inputClass}>
                    <option value="">{t("filters.allServices")}</option>
                    {options.services.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {options.resources.length > 0 ? (
                <label className={labelClass}>
                  <span>{t("filters.resource")}</span>
                  <select name="resourceId" defaultValue={resourceId} className={inputClass}>
                    <option value="">{t("filters.allResources")}</option>
                    {options.resources.map((resource) => (
                      <option key={resource.id} value={resource.id}>
                        {resource.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {options.categories.length > 0 ? (
                <label className={labelClass}>
                  <span>{t("filters.category")}</span>
                  <select name="categoryId" defaultValue={categoryId} className={inputClass}>
                    <option value="">{t("filters.allCategories")}</option>
                    {options.categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className={labelClass}>
                <span>{t("filters.status")}</span>
                <select name="status" defaultValue={status} className={inputClass}>
                  <option value="">{t("filters.allStatuses")}</option>
                  {options.statuses.map((statusValue) => (
                    <option key={statusValue} value={statusValue}>
                      {reportStatusLabel(statusValue, reportLocale)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-h-11 items-center gap-3 self-end text-sm">
                <input
                  type="checkbox"
                  name="compare"
                  value="1"
                  defaultChecked={compare}
                  className="size-5 shrink-0 accent-primary"
                />
                <span>{t("filters.compare")}</span>
              </label>
              <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3">
                <button type="submit" className={buttonClass}>
                  {t("filters.apply")}
                </button>
                <Link
                  href={`${path}/reports`}
                  className={linkButtonClass}
                >
                  {t("filters.reset")}
                </Link>
              </div>
            </div>
            {options.access.scope === "staff" ? (
              <p className="text-xs text-muted-foreground">{t("scope.staffOnly")}</p>
            ) : null}
          </fieldset>
        </form>

        {filterError ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
          >
            {filterError}
          </p>
        ) : null}

        {data ? (
          <>
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-xl font-semibold tracking-tight">
                  {selectedTitle}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {selectedDescription}
                </p>
                {data.document.subtitle ? (
                  <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-foreground">
                    {(Array.isArray(data.document.subtitle)
                      ? data.document.subtitle
                      : [data.document.subtitle]
                    ).map((line, index) => (
                      <li key={`${index}-${line}`}>{line}</li>
                    ))}
                  </ul>
                ) : null}
                {data.period.previous ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("compare.note", { period: previousLabel })}
                  </p>
                ) : null}
              </div>
              {showExport ? (
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={csvHref}
                    download
                    aria-label={t("export.aria", { format: "CSV", report: selectedTitle })}
                    className={linkButtonClass}
                  >
                    {t("export.csv")}
                  </a>
                  <a
                    href={pdfHref}
                    download
                    aria-label={t("export.aria", { format: "PDF", report: selectedTitle })}
                    className={linkButtonClass}
                  >
                    {t("export.pdf")}
                  </a>
                </div>
              ) : null}
            </div>

            {!hasData ? (
              <p
                role="status"
                className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground"
              >
                {t("empty")}
              </p>
            ) : null}

            {data.tables.map((table) => (
              <section
                key={table.key}
                aria-labelledby={`report-table-${table.key}`}
                className="flex min-w-0 max-w-full flex-col gap-2"
              >
                <h3
                  id={`report-table-${table.key}`}
                  className="text-base font-semibold"
                >
                  {table.title ?? table.key}
                </h3>
                <div
                  role="region"
                  aria-label={t("tableRegion", { title: table.title ?? table.key })}
                  tabIndex={0}
                  className="min-w-0 max-w-full overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <table className="w-full min-w-max border-collapse text-sm">
                    <caption className="sr-only">
                      {table.title ?? table.key}
                    </caption>
                    <thead>
                      <tr className="border-b bg-muted/40">
                        {table.columns.map((column) => {
                          const align = reportColumnAlign(column);
                          return (
                            <th
                              key={column.key}
                              scope="col"
                              className={`whitespace-nowrap px-3 py-2 font-medium ${
                                align === "right"
                                  ? "text-right"
                                  : align === "center"
                                    ? "text-center"
                                    : "text-left"
                              }`}
                            >
                              {column.label}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={table.columns.length}
                            className="px-3 py-3 text-sm text-muted-foreground"
                          >
                            {t("emptyTable")}
                          </td>
                        </tr>
                      ) : (
                        table.rows.map((row, rowIndex) => (
                          <tr
                            key={`${table.key}-${rowIndex}`}
                            className="border-b last:border-b-0 odd:bg-background even:bg-muted/20"
                          >
                            {table.columns.map((column) => {
                              const align = reportColumnAlign(column);
                              return (
                                <td
                                  key={column.key}
                                  className={`whitespace-nowrap px-3 py-2 ${
                                    align === "right"
                                      ? "text-right tabular-nums"
                                      : align === "center"
                                        ? "text-center"
                                        : "text-left"
                                  }`}
                                >
                                  {formatReportCellValue(
                                    row[column.key] ?? null,
                                    column,
                                    {
                                      locale: reportLocale,
                                      formatLocale,
                                      timezone: data.document.timezone ?? timezone,
                                      currency: data.document.currency ?? "EUR",
                                    },
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}

            {data.canViewFinancial ? (
              <p className="text-xs text-muted-foreground">{t("financial.note")}</p>
            ) : null}
          </>
        ) : (
          <p
            role="status"
            className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground"
          >
            {t("empty")}
          </p>
        )}
      </div>
    );
  },
});
