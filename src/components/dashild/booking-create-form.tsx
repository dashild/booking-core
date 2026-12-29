"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Plus, X } from "lucide-react";

import {
  createAdminBooking,
  createCustomerQuick,
} from "../../dashild/actions/calendar";
import { translateDomainMessage } from "../../i18n/translate-domain-error";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-input px-4 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

export interface BookingCustomerOption {
  id: string;
  firstName: string;
  lastName: string;
}

export interface BookingServiceOption {
  id: string;
  name: string;
  durationMinutes: number;
  variants?: Array<{ id: string; name: string }>;
}

export interface BookingStaffOption {
  id: string;
  firstName: string;
  lastName: string;
}

function fullName(customer: BookingCustomerOption): string {
  return `${customer.firstName} ${customer.lastName}`.trim();
}

function sortCustomers(list: BookingCustomerOption[]): BookingCustomerOption[] {
  return [...list].sort((left, right) =>
    fullName(left).localeCompare(fullName(right), "es"),
  );
}

export function BookingCreateForm({
  customers: initialCustomers,
  services,
  staff,
  defaultDate,
  defaultTime = "",
  selectedStaffId,
  labels,
}: {
  customers: BookingCustomerOption[];
  services: BookingServiceOption[];
  staff: BookingStaffOption[];
  defaultDate: string;
  defaultTime?: string;
  selectedStaffId: string;
  labels: {
    customer: string;
    service: string;
    booking: string;
    staffSingular: string;
    staffPlural: string;
  };
}) {
  const t = useTranslations("panel.bookingCreate");
  const locale = useLocale();
  const [customers, setCustomers] = useState(() => sortCustomers(initialCustomers));
  const [customerId, setCustomerId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);
  const [modalPending, setModalPending] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const modalFormRef = useRef<HTMLFormElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  if (services.length === 0 || staff.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("missingConfig", {
          service: labels.service.toLowerCase(),
          staff: labels.staffPlural.toLowerCase(),
        })}
      </p>
    );
  }

  function openModal() {
    previousFocusRef.current =
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setModalError(null);
    modalFormRef.current?.reset();
    dialogRef.current?.showModal();
    window.requestAnimationFrame(() => firstFieldRef.current?.focus());
  }

  function closeModal() {
    dialogRef.current?.close();
  }

  function handleModalClose() {
    setModalError(null);
    const target = previousFocusRef.current;
    previousFocusRef.current = null;
    if (target && target.isConnected) {
      window.requestAnimationFrame(() => target.focus());
    }
  }

  async function createCustomer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setModalPending(true);
    setModalError(null);
    try {
      const result = await createCustomerQuick({
        firstName: String(formData.get("firstName") ?? ""),
        lastName: String(formData.get("lastName") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        email: String(formData.get("email") ?? ""),
        internalNotes: String(formData.get("internalNotes") ?? ""),
      });
      if (!result.ok) {
        const message = result.message.trim();
        const looksEnglishZod =
          /^(Invalid|Expected|Too small|Too big|Unrecognized|Required|String must|Number must|Failed to fetch|NetworkError|Load failed|AbortError)/i.test(
            message,
          );
        setModalError(
          looksEnglishZod
            ? t("createError")
            : translateDomainMessage(locale, message),
        );
        return;
      }
      setCustomers((current) =>
        sortCustomers([
          ...current.filter((customer) => customer.id !== result.customer.id),
          result.customer,
        ]),
      );
      setCustomerId(result.customer.id);
      setCreatedNotice(
        t("createdNotice", {
          name: `${result.customer.firstName} ${result.customer.lastName}`,
        }),
      );
      closeModal();
    } catch {
      setModalError(t("createError"));
    } finally {
      setModalPending(false);
    }
  }

  return (
    <>
      <form action={createAdminBooking} className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="booking-customer" className="text-sm font-medium">
            {labels.customer}
          </label>
          <div className="flex items-center gap-2">
            <select
              id="booking-customer"
              name="customerId"
              required
              value={customerId}
              onChange={(event) => setCustomerId(event.target.value)}
              className={inputClass}
            >
              <option value="">{t("select")}</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {fullName(customer)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={openModal}
              aria-label={t("createCustomerAria", { customer: labels.customer.toLowerCase() })}
              title={t("createCustomerAria", { customer: labels.customer.toLowerCase() })}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-input bg-background text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-5" aria-hidden="true" />
            </button>
          </div>
          {createdNotice ? (
            <p role="status" className="text-xs font-normal text-emerald-700 dark:text-emerald-300">
              {createdNotice}
            </p>
          ) : null}
        </div>

        <label className={labelClass}>
          <span>{labels.service}</span>
          <select
            name="serviceId"
            required
            value={serviceId}
            onChange={(event) => setServiceId(event.target.value)}
            className={inputClass}
          >
            <option value="">{t("select")}</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name} ({service.durationMinutes} min)
              </option>
            ))}
          </select>
        </label>

        <label className={labelClass}>
          <span>{t("variant")}</span>
          <select
            key={serviceId}
            name="variantId"
            required={
              (services.find((service) => service.id === serviceId)?.variants
                ?.length ?? 0) > 0
            }
            defaultValue=""
            className={inputClass}
          >
            <option value="">{t("noVariant")}</option>
            {(services.find((service) => service.id === serviceId)?.variants ?? []).map(
              (variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.name}
                </option>
              ),
            )}
          </select>
        </label>

        <label className={labelClass}>
          <span>{labels.staffSingular}</span>
          <select
            name="staffId"
            required
            defaultValue={selectedStaffId}
            className={inputClass}
          >
            <option value="">{t("select")}</option>
            {staff.map((member) => (
              <option key={member.id} value={member.id}>
                {member.firstName} {member.lastName}
              </option>
            ))}
          </select>
        </label>

        <label className={labelClass}>
          <span>{t("origin")}</span>
          <select name="source" defaultValue="manual" className={inputClass}>
            <option value="manual">{t("sources.manual")}</option>
            <option value="phone">{t("sources.phone")}</option>
            <option value="whatsapp">{t("sources.whatsapp")}</option>
            <option value="walk_in">{t("sources.walk_in")}</option>
          </select>
        </label>

        <label className={labelClass}>
          <span>{t("date")}</span>
          <input
            key={`date-${defaultDate}`}
            type="date"
            name="date"
            defaultValue={defaultDate}
            required
            className={inputClass}
          />
        </label>

        <label className={labelClass}>
          <span>{t("time")}</span>
          <input
            key={`time-${defaultTime}`}
            type="time"
            name="time"
            defaultValue={defaultTime}
            required
            className={inputClass}
          />
        </label>

        <label className={`${labelClass} sm:col-span-2`}>
          <span>{t("customerNotes")}</span>
          <textarea
            name="customerNotes"
            rows={2}
            maxLength={2000}
            className={inputClass}
          />
        </label>

        <label className={`${labelClass} sm:col-span-2`}>
          <span>{t("internalNotes")}</span>
          <textarea
            name="internalNotes"
            rows={2}
            maxLength={2000}
            className={inputClass}
          />
        </label>

        <div className="sm:col-span-2">
          <button type="submit" className={buttonClass}>
            {t("submit", { booking: labels.booking.toLowerCase() })}
          </button>
        </div>
      </form>

      <dialog
        ref={dialogRef}
        aria-labelledby="quick-customer-title"
        aria-describedby="quick-customer-description"
        onClose={handleModalClose}
        onCancel={(event) => {
          if (modalPending) event.preventDefault();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !modalPending) closeModal();
        }}
        className="m-auto w-[min(92vw,30rem)] rounded-xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/60"
      >
        <form
          ref={modalFormRef}
          onSubmit={createCustomer}
          aria-describedby={modalError ? "quick-customer-error" : undefined}
          aria-busy={modalPending}
          className="flex flex-col gap-4 p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="quick-customer-title" className="text-lg font-semibold">
                {t("modalTitle", { customer: labels.customer.toLowerCase() })}
              </h2>
              <p id="quick-customer-description" className="text-sm text-muted-foreground">
                {t("modalDescription")}
              </p>
            </div>
            <button
              type="button"
              onClick={closeModal}
              disabled={modalPending}
              aria-label={t("close")}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-input text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>{t("firstName")}</span>
              <input
                ref={firstFieldRef}
                name="firstName"
                type="text"
                autoComplete="off"
                required
                maxLength={120}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              <span>{t("lastName")}</span>
              <input
                name="lastName"
                type="text"
                autoComplete="off"
                required
                maxLength={120}
                className={inputClass}
              />
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            <span>{t("phone")}</span>
            <input
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              required
              maxLength={32}
              placeholder="+34 600 000 000"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            <span>{t("emailOptional")}</span>
            <input
              name="email"
              type="email"
              autoComplete="off"
              maxLength={254}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            <span>{t("internalNotesOptional")}</span>
            <textarea
              name="internalNotes"
              rows={2}
              maxLength={4000}
              className={inputClass}
            />
          </label>

          {modalError ? (
            <p
              id="quick-customer-error"
              role="alert"
              className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
            >
              {modalError}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={closeModal}
              disabled={modalPending}
              className={secondaryButtonClass}
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              disabled={modalPending}
              className={buttonClass}
            >
              {modalPending ? t("creating") : t("create")}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
