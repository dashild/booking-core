import Link from "next/link";

import { PageForm } from "@dashild/admin";
import {
  definePage,
  resolveFormFieldOptions,
  type FieldDefinition,
} from "@dashild/core";

import {
  addBusinessHour,
  deleteBusinessHour,
  updateBookingSettings,
  updateGeneralSettings,
  updateLabels,
  updatePanelSettings,
} from "../actions/settings";
import { readPanelAppearance } from "../../domain/panel-appearance";
import { currentUserCan } from "../../domain/rbac";
import { DAY_NAMES, formatMinute, readLabels } from "../../domain/settings";
import { prisma } from "../../lib/prisma";

const tabs = [
  { id: "general", label: "Información general" },
  { id: "panel", label: "Panel" },
  { id: "labels", label: "Terminología" },
  { id: "booking", label: "Reservas" },
  { id: "hours", label: "Horarios" },
] as const;

const GENERAL_FIELDS: FieldDefinition[] = [
  {
    field: "name",
    type: "text",
    label: "Nombre comercial",
    rules: { required: true, min: 1, max: 120 },
  },
  { field: "legalName", type: "text", label: "Razón social", rules: { max: 160 } },
  { field: "taxId", type: "text", label: "NIF/CIF", rules: { max: 40 } },
  {
    field: "businessType",
    type: "text",
    label: "Tipo de negocio",
    rules: { required: true, max: 60 },
  },
  { field: "phone", type: "phone", label: "Teléfono", defaultCountry: "ES" },
  { field: "whatsapp", type: "phone", label: "WhatsApp", defaultCountry: "ES" },
  { field: "email", type: "email", label: "Correo electrónico", rules: { max: 254 } },
  {
    field: "logoUrl",
    type: "url",
    label: "Sitio web / logotipo (URL)",
    component: "image-field",
    allowRelative: true,
  },
  { field: "address", type: "text", label: "Dirección", rules: { max: 240 } },
  { field: "postalCode", type: "text", label: "Código postal", rules: { max: 20 } },
  { field: "city", type: "text", label: "Ciudad", rules: { max: 120 } },
  { field: "province", type: "text", label: "Provincia", rules: { max: 120 } },
  { field: "country", type: "country", label: "País", rules: { required: true } },
  { field: "timezone", type: "timezone", label: "Zona horaria", rules: { required: true } },
  { field: "locale", type: "locale", label: "Idioma", rules: { required: true } },
  {
    field: "currency",
    type: "currency",
    label: "Moneda (ISO)",
    rules: { required: true },
  },
  {
    field: "shortDescription",
    type: "textarea",
    label: "Descripción corta",
    rules: { max: 300 },
  },
  {
    field: "longDescription",
    type: "textarea",
    label: "Descripción extensa",
    rules: { max: 4000 },
  },
];

const PANEL_FIELDS: FieldDefinition[] = [
  {
    field: "logoUrl",
    type: "url",
    label: "Logo del panel",
    component: "image-field",
    allowRelative: true,
  },
  {
    field: "themeMode",
    type: "text",
    label: "Modo del tema",
    component: "panel-theme-mode",
  },
  {
    field: "themePrimary",
    type: "text",
    label: "Color de acento",
    component: "panel-theme-primary",
  },
  {
    field: "panelFont",
    type: "text",
    label: "Tipografía del panel",
    component: "panel-font",
  },
];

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
  order: 50,
  canView: ({ user }) => currentUserCan(user, "settings.manage"),
  async render({ path, searchParams, timezone }) {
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
    const panelAppearance = readPanelAppearance(settings?.appearance);
    const generalOptions = resolveFormFieldOptions(
      GENERAL_FIELDS,
      "es",
      timezone,
    );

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
          <PageForm
            locale="es"
            submitMode="full"
            fields={GENERAL_FIELDS}
            action={updateGeneralSettings}
            options={generalOptions}
            defaultValues={{
              name: settings?.name ?? "",
              legalName: settings?.legalName ?? "",
              taxId: settings?.taxId ?? "",
              businessType: settings?.businessType ?? "generic",
              phone: settings?.phone ?? "",
              whatsapp: settings?.whatsapp ?? "",
              email: settings?.email ?? "",
              logoUrl: settings?.logoUrl ?? "",
              address: settings?.address ?? "",
              postalCode: settings?.postalCode ?? "",
              city: settings?.city ?? "",
              province: settings?.province ?? "",
              country: settings?.country ?? "ES",
              timezone: settings?.timezone ?? "Europe/Madrid",
              locale: settings?.locale ?? "es-ES",
              currency: settings?.currency ?? "EUR",
              shortDescription: settings?.shortDescription ?? "",
              longDescription: settings?.longDescription ?? "",
            }}
            submitLabel="Guardar información general"
          />
        ) : null}

        {tab === "panel" ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Personaliza la cabecera y el aspecto del panel de administración.
              El logo sustituye al icono de Dashild en la barra lateral; la
              tipografía se aplica a todo el panel.
            </p>
            <PageForm
              locale="es"
              submitMode="full"
              fields={PANEL_FIELDS}
              action={updatePanelSettings}
              defaultValues={{
                logoUrl: panelAppearance.logoUrl ?? "",
                themeMode: panelAppearance.mode,
                themePrimary: panelAppearance.primary,
                panelFont: panelAppearance.font,
              }}
              submitLabel="Guardar apariencia del panel"
            />
          </div>
        ) : null}

        {tab === "labels" ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Personaliza las palabras visibles. Los modelos internos, rutas y permisos no cambian.
            </p>
            <PageForm
              locale="es"
              submitMode="full"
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
              <Toggle name="allowThirdPartyBookings" label="Permitir reservas para terceros" defaultChecked={settings?.allowThirdPartyBookings ?? false} />
              <Toggle name="autoConfirm" label="Confirmar reservas automáticamente" defaultChecked={settings?.autoConfirm ?? false} />
              <Toggle name="requireGuestVerification" label="Requerir verificación de correo a invitados" defaultChecked={settings?.requireGuestVerification ?? false} />
              <Toggle name="allowStaffSelection" label="Permitir elegir profesional" defaultChecked={settings?.allowStaffSelection ?? true} />
              <Toggle name="allowStaffAssignment" label="Permitir asignación automática de profesional" defaultChecked={settings?.allowStaffAssignment ?? true} />
              <Toggle name="allowStaffOtherAgendas" label="El personal puede ver y gestionar agendas y citas de otros profesionales" defaultChecked={settings?.allowStaffOtherAgendas ?? false} />
              <Toggle name="allowCancellation" label="Permitir cancelaciones online" defaultChecked={settings?.allowCancellation ?? false} />
              <Toggle name="allowRescheduling" label="Permitir reprogramaciones online" defaultChecked={settings?.allowRescheduling ?? false} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Modalidad de reserva pública"
                hint="Invitados permite reservar sin cuenta; registrados exige una cuenta existente; ambas combina las dos opciones."
              >
                <select
                  name="publicBookingMode"
                  defaultValue={settings?.publicBookingMode ?? "both"}
                  className={inputClass}
                >
                  <option value="both">Invitados y registrados</option>
                  <option value="guests">Solo invitados</option>
                  <option value="registered">Solo registrados</option>
                </select>
              </Field>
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
              <Field label="Tolerancia de no presentado (minutos tras el inicio)">
                <input name="noShowToleranceMinutes" type="number" inputMode="numeric" min={0} max={10080} required defaultValue={String(settings?.noShowToleranceMinutes ?? 15)} className={inputClass} />
              </Field>
              <Field label="Caducidad de reservas pendientes (minutos)">
                <input name="pendingExpiryMinutes" type="number" inputMode="numeric" min={1} max={10080} required defaultValue={String(settings?.pendingExpiryMinutes ?? 30)} className={inputClass} />
              </Field>
              <Field label="Verificación de reservas de invitados">
                <select name="guestVerificationMethod" defaultValue={settings?.guestVerificationMethod ?? "link"} className={inputClass}>
                  <option value="link">Enlace por correo</option>
                  <option value="otp">Código OTP por correo</option>
                </select>
              </Field>
            </div>
            <Field label="Mensaje de confirmación">
              <textarea name="confirmationMessage" rows={3} defaultValue={settings?.confirmationMessage ?? ""} maxLength={2000} className={inputClass} />
            </Field>
            <p className="text-xs text-muted-foreground">
              No se pueden activar reservas online sin invitados cuando el registro público está desactivado, salvo en modalidad solo registrados. Las reservas para terceros están desactivadas por defecto y solo permiten adjuntar un beneficiario a una reserva existente; esta versión aún no publica el flujo de reserva ni los pagos.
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
