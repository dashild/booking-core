import Link from "next/link";

import { PageForm } from "@dashild/admin";
import { definePage } from "@dashild/core";

import {
  addBusinessHour,
  deleteBusinessHour,
  updateBookingSettings,
  updateGeneralSettings,
  updateLabels,
} from "../actions/settings";
import { DAY_NAMES, formatMinute, readLabels } from "../../domain/settings";
import { prisma } from "../../lib/prisma";

const tabs = [
  { id: "general", label: "Información general" },
  { id: "labels", label: "Terminología" },
  { id: "booking", label: "Reservas" },
  { id: "hours", label: "Horarios" },
] as const;

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className={labelClass}>
      <span>{label}</span>
      {children}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function Toggle({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="size-5 shrink-0 accent-primary"
      />
      <span>{label}</span>
    </label>
  );
}

export const settingsPage = definePage({
  slug: "settings",
  label: "Configuración",
  icon: "settings",
  group: "Negocio",
  canView: ({ user }) => user.roles?.includes("owner") ?? false,
  async render({ path, searchParams }) {
    const requestedTab = Array.isArray(searchParams.tab) ? searchParams.tab[0] : searchParams.tab;
    const tab = tabs.some((item) => item.id === requestedTab) ? requestedTab! : "general";
    const error = Array.isArray(searchParams.error) ? searchParams.error[0] : searchParams.error;
    const saved = searchParams.saved === "1";

    const [settings, hours] = await Promise.all([
      prisma.businessSettings.findUnique({ where: { id: 1 } }),
      prisma.businessHour.findMany({
        orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
      }),
    ]);
    const labels = readLabels(settings?.labels);

    return (
      <div className="flex min-w-0 max-w-4xl flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Configuración del negocio</h1>
          <p className="text-sm text-muted-foreground">
            Una única configuración general para esta instalación.
          </p>
        </div>

        <nav aria-label="Secciones de configuración" className="flex flex-wrap gap-2 border-b pb-3">
          {tabs.map((item) => (
            <Link
              key={item.id}
              href={`${path}/settings?tab=${item.id}`}
              aria-current={tab === item.id ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm ${
                tab === item.id
                  ? "bg-primary font-medium text-primary-foreground"
                  : "border hover:bg-muted"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {saved ? (
          <p role="status" className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
            Cambios guardados.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {String(error)}
          </p>
        ) : null}

        {tab === "general" ? (
          <form action={updateGeneralSettings} className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre comercial">
                <input name="name" defaultValue={settings?.name ?? ""} required maxLength={120} className={inputClass} />
              </Field>
              <Field label="Razón social">
                <input name="legalName" defaultValue={settings?.legalName ?? ""} maxLength={160} className={inputClass} />
              </Field>
              <Field label="NIF/CIF">
                <input name="taxId" defaultValue={settings?.taxId ?? ""} maxLength={40} className={inputClass} />
              </Field>
              <Field label="Tipo de negocio">
                <input name="businessType" defaultValue={settings?.businessType ?? "generic"} required maxLength={60} className={inputClass} />
              </Field>
              <Field label="Teléfono">
                <input name="phone" type="tel" autoComplete="tel" defaultValue={settings?.phone ?? ""} maxLength={32} className={inputClass} />
              </Field>
              <Field label="WhatsApp">
                <input name="whatsapp" type="tel" defaultValue={settings?.whatsapp ?? ""} maxLength={32} className={inputClass} />
              </Field>
              <Field label="Correo electrónico">
                <input name="email" type="email" defaultValue={settings?.email ?? ""} maxLength={254} className={inputClass} />
              </Field>
              <Field label="Sitio web / logotipo (URL)">
                <input name="logoUrl" type="url" defaultValue={settings?.logoUrl ?? ""} maxLength={2048} className={inputClass} />
              </Field>
              <Field label="Dirección">
                <input name="address" autoComplete="street-address" defaultValue={settings?.address ?? ""} maxLength={240} className={inputClass} />
              </Field>
              <Field label="Código postal">
                <input name="postalCode" autoComplete="postal-code" defaultValue={settings?.postalCode ?? ""} maxLength={20} className={inputClass} />
              </Field>
              <Field label="Ciudad">
                <input name="city" autoComplete="address-level2" defaultValue={settings?.city ?? ""} maxLength={120} className={inputClass} />
              </Field>
              <Field label="Provincia">
                <input name="province" autoComplete="address-level1" defaultValue={settings?.province ?? ""} maxLength={120} className={inputClass} />
              </Field>
              <Field label="País (ISO de dos letras)">
                <input name="country" autoComplete="country" defaultValue={settings?.country ?? "ES"} required maxLength={2} className={inputClass} />
              </Field>
              <Field label="Zona horaria IANA" hint="Ejemplo: Europe/Madrid">
                <input name="timezone" defaultValue={settings?.timezone ?? "Europe/Madrid"} required maxLength={80} className={inputClass} />
              </Field>
              <Field label="Idioma">
                <input name="locale" defaultValue={settings?.locale ?? "es-ES"} required maxLength={20} className={inputClass} />
              </Field>
              <Field label="Moneda (ISO)">
                <input name="currency" defaultValue={settings?.currency ?? "EUR"} required maxLength={3} className={inputClass} />
              </Field>
            </div>
            <Field label="Descripción corta">
              <textarea name="shortDescription" rows={3} defaultValue={settings?.shortDescription ?? ""} maxLength={300} className={inputClass} />
            </Field>
            <Field label="Descripción extensa">
              <textarea name="longDescription" rows={6} defaultValue={settings?.longDescription ?? ""} maxLength={4000} className={inputClass} />
            </Field>
            <div>
              <button type="submit" className={buttonClass}>Guardar información general</button>
            </div>
          </form>
        ) : null}

        {tab === "labels" ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Personaliza las palabras visibles. Los modelos internos, rutas y permisos no cambian.
            </p>
            <PageForm
              locale="es"
              action={updateLabels}
              submitLabel="Guardar terminología"
              defaultValues={{
                staffPlural: labels.staffPlural,
                staffSingular: labels.staffSingular,
                booking: labels.booking,
                customer: labels.customer,
                service: labels.service,
              }}
              fields={[
                {
                  field: "staffPlural",
                  type: "text",
                  label: "Personal (plural)",
                  rules: { required: true, max: 60 },
                },
                {
                  field: "staffSingular",
                  type: "text",
                  label: "Personal (singular)",
                  rules: { required: true, max: 60 },
                },
                {
                  field: "booking",
                  type: "text",
                  label: "Reserva",
                  rules: { required: true, max: 60 },
                },
                {
                  field: "customer",
                  type: "text",
                  label: "Cliente",
                  rules: { required: true, max: 60 },
                },
                {
                  field: "service",
                  type: "text",
                  label: "Servicio",
                  rules: { required: true, max: 60 },
                },
              ]}
            />
          </div>
        ) : null}

        {tab === "booking" ? (
          <form action={updateBookingSettings} className="flex flex-col gap-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <Toggle name="onlineBooking" label="Permitir reservas online" defaultChecked={settings?.onlineBooking ?? false} />
              <Toggle name="allowGuests" label="Permitir reservas como invitado" defaultChecked={settings?.allowGuests ?? true} />
              <Toggle name="publicRegistration" label="Permitir registro público de clientes" defaultChecked={settings?.publicRegistration ?? false} />
              <Toggle name="autoConfirm" label="Confirmar reservas automáticamente" defaultChecked={settings?.autoConfirm ?? false} />
              <Toggle name="allowStaffSelection" label="Permitir elegir profesional" defaultChecked={settings?.allowStaffSelection ?? true} />
              <Toggle name="allowStaffAssignment" label="Permitir asignación automática de profesional" defaultChecked={settings?.allowStaffAssignment ?? true} />
              <Toggle name="allowCancellation" label="Permitir cancelaciones online" defaultChecked={settings?.allowCancellation ?? false} />
              <Toggle name="allowRescheduling" label="Permitir reprogramaciones online" defaultChecked={settings?.allowRescheduling ?? false} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Intervalo de disponibilidad (minutos)">
                <select name="slotMinutes" defaultValue={String(settings?.slotMinutes ?? 15)} className={inputClass}>
                  {[5, 10, 15, 30].map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </select>
              </Field>
              <Field label="Antelación mínima (minutos)">
                <input name="minLeadMinutes" type="number" inputMode="numeric" min={0} max={525600} required defaultValue={String(settings?.minLeadMinutes ?? 60)} className={inputClass} />
              </Field>
              <Field label="Antelación máxima (días)">
                <input name="maxLeadDays" type="number" inputMode="numeric" min={1} max={3650} required defaultValue={String(settings?.maxLeadDays ?? 30)} className={inputClass} />
              </Field>
              <Field label="Margen adicional general (minutos)">
                <input name="gapMinutes" type="number" inputMode="numeric" min={0} max={1440} required defaultValue={String(settings?.gapMinutes ?? 0)} className={inputClass} />
              </Field>
              <Field label="Antelación para cancelar (minutos)">
                <input name="cancellationMinutes" type="number" inputMode="numeric" min={0} max={525600} required defaultValue={String(settings?.cancellationMinutes ?? 1440)} className={inputClass} />
              </Field>
              <Field label="Antelación para reprogramar (minutos)">
                <input name="reschedulingMinutes" type="number" inputMode="numeric" min={0} max={525600} required defaultValue={String(settings?.reschedulingMinutes ?? 1440)} className={inputClass} />
              </Field>
            </div>
            <Field label="Mensaje de confirmación">
              <textarea name="confirmationMessage" rows={3} defaultValue={settings?.confirmationMessage ?? ""} maxLength={2000} className={inputClass} />
            </Field>
            <p className="text-xs text-muted-foreground">
              No se pueden activar reservas online sin invitados cuando el registro público está desactivado. Este MVP aún no publica el flujo de reserva ni los pagos.
            </p>
            <div>
              <button type="submit" className={buttonClass}>Guardar configuración de reservas</button>
            </div>
          </form>
        ) : null}

        {tab === "hours" ? (
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-medium">Franjas de apertura</h2>
              {hours.length === 0 ? (
                <p className="text-sm text-muted-foreground">Añade al menos una franja por día de apertura.</p>
              ) : (
                <div className="overflow-hidden rounded-lg border">
                  {hours.map((hour) => (
                    <div key={hour.id} className="flex flex-wrap items-center justify-between gap-3 border-b p-3 last:border-b-0">
                      <span className="text-sm">
                        {DAY_NAMES[hour.dayOfWeek]} · {formatMinute(hour.opensMinute)}–{formatMinute(hour.closesMinute)}
                      </span>
                      <form action={deleteBusinessHour}>
                        <input type="hidden" name="id" value={hour.id} />
                        <button type="submit" className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
                          Eliminar
                        </button>
                      </form>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="rounded-lg border p-4">
              <h2 className="mb-3 text-lg font-medium">Añadir franja</h2>
              <form action={addBusinessHour} className="grid gap-4 sm:grid-cols-2">
                <Field label="Día">
                  <select name="dayOfWeek" defaultValue="1" className={inputClass}>
                    {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                      <option key={day} value={day}>{DAY_NAMES[day]}</option>
                    ))}
                  </select>
                </Field>
                <div className="hidden sm:block" />
                <Field label="Apertura">
                  <input name="opensMinute" type="time" defaultValue="09:00" required className={inputClass} />
                </Field>
                <Field label="Cierre">
                  <input name="closesMinute" type="time" defaultValue="20:00" required className={inputClass} />
                </Field>
                <div className="sm:col-span-2">
                  <button type="submit" className={buttonClass}>Añadir franja</button>
                </div>
              </form>
              <p className="mt-3 text-xs text-muted-foreground">
                Puedes añadir varias franjas para horarios partidos. Los descansos, vacaciones y excepciones del personal se gestionarán con los recursos de personal.
              </p>
            </section>
          </div>
        ) : null}
      </div>
    );
  },
});
