import Link from "next/link";

import { definePage } from "@dashild/core";

import {
  archiveCategoryAction,
  archivePackAction,
  archiveVariantAction,
  saveCategoryAction,
  savePackAction,
  saveServiceAction,
  saveStaffServiceAction,
  saveStaffServiceVariantAction,
  saveVariantAction,
} from "../actions/catalog";
import { catalogText } from "../../domain/catalog-translations";
import { readPolicyOverrides } from "../../domain/booking-policy";
import { currentUserCan } from "../../domain/rbac";
import { prisma } from "../../lib/prisma";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
const deleteClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-destructive/40 px-3 text-sm text-destructive hover:bg-destructive/10";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function selected<T extends { id: string }>(list: readonly T[], id: string): T | undefined {
  return list.find((item) => item.id === id);
}

function nullableValue(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

function money(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "hereda";
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={labelClass}>
      <span>{label}</span>
      {children}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function ActiveToggle({ defaultChecked = true }: { defaultChecked?: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input type="checkbox" name="active" defaultChecked={defaultChecked} className="size-5 accent-primary" />
      <span>Activo</span>
    </label>
  );
}

function PolicyOverrideFields({ overrides }: { overrides?: unknown }) {
  const values = readPolicyOverrides(overrides);
  const tri = (value: boolean | undefined) =>
    value === true ? "true" : value === false ? "false" : "";
  return (
    <div className="grid gap-3 rounded-md border border-dashed p-3 sm:grid-cols-2">
      <p className="sm:col-span-2 text-xs font-medium text-muted-foreground">
        Overrides de política (vacío hereda del negocio; se combinan de forma restrictiva).
      </p>
      <Field label="Permitir cancelación">
        <select name="policyAllowCancellation" defaultValue={tri(values.allowCancellation)} className={inputClass}>
          <option value="">Hereda</option>
          <option value="true">Sí</option>
          <option value="false">No</option>
        </select>
      </Field>
      <Field label="Permitir reprogramación">
        <select name="policyAllowRescheduling" defaultValue={tri(values.allowRescheduling)} className={inputClass}>
          <option value="">Hereda</option>
          <option value="true">Sí</option>
          <option value="false">No</option>
        </select>
      </Field>
      <Field label="Antelación cancelación (min)">
        <input name="policyCancellationMinutes" inputMode="numeric" defaultValue={values.cancellationMinutes ?? ""} className={inputClass} />
      </Field>
      <Field label="Antelación reprogramación (min)">
        <input name="policyReschedulingMinutes" inputMode="numeric" defaultValue={values.reschedulingMinutes ?? ""} className={inputClass} />
      </Field>
    </div>
  );
}

function TranslationFields({ translations }: { translations?: unknown }) {
  return (
    <div className="grid gap-3 rounded-md border border-dashed p-3 sm:grid-cols-2">
      <p className="sm:col-span-2 text-xs font-medium text-muted-foreground">
        Traducciones (opcional; vacío usa el texto base). Español e inglés.
      </p>
      <Field label="Nombre ES">
        <input
          name="translationEsName"
          maxLength={160}
          defaultValue={catalogText(null, translations, "es", "name") ?? ""}
          className={inputClass}
        />
      </Field>
      <Field label="Name EN">
        <input
          name="translationEnName"
          maxLength={160}
          defaultValue={catalogText(null, translations, "en", "name") ?? ""}
          className={inputClass}
        />
      </Field>
      <Field label="Descripción ES">
        <input
          name="translationEsDescription"
          maxLength={2000}
          defaultValue={catalogText(null, translations, "es", "description") ?? ""}
          className={inputClass}
        />
      </Field>
      <Field label="Description EN">
        <input
          name="translationEnDescription"
          maxLength={2000}
          defaultValue={catalogText(null, translations, "en", "description") ?? ""}
          className={inputClass}
        />
      </Field>
    </div>
  );
}

export const catalogPage = definePage({
  slug: "catalog",
  label: "Catálogo",
  icon: "tag",
  group: "Negocio",
  order: 25,
  canView: ({ user }) =>
    currentUserCan(user, "service.view") || currentUserCan(user, "service.manage"),

  async render({ user, path, searchParams }) {
    const canManage = currentUserCan(user, "service.manage");
    const [
      categories,
      services,
      variants,
      staff,
      staffServices,
      packs,
    ] = await Promise.all([
      prisma.serviceCategory.findMany({
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        take: 200,
      }),
      prisma.service.findMany({
        where: { archivedAt: null },
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          categoryId: true,
          priceCents: true,
          durationMinutes: true,
          bufferBeforeMinutes: true,
          bufferAfterMinutes: true,
          bookableOnline: true,
          active: true,
          displayOrder: true,
          translations: true,
          policyOverrides: true,
          variants: {
            orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true, slug: true, serviceId: true, active: true },
          },
        },
        take: 200,
      }),
      prisma.serviceVariant.findMany({
        orderBy: [{ serviceId: "asc" }, { displayOrder: "asc" }, { name: "asc" }],
        include: { service: { select: { name: true } } },
        take: 500,
      }),
      prisma.staff.findMany({
        where: { archivedAt: null },
        orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
        select: { id: true, firstName: true, lastName: true },
        take: 300,
      }),
      prisma.staffService.findMany({
        orderBy: [{ updatedAt: "desc" }],
        include: {
          staff: { select: { id: true, firstName: true, lastName: true } },
          service: { select: { id: true, name: true } },
          variants: {
            include: { variant: { select: { id: true, name: true, serviceId: true } } },
          },
        },
        take: 500,
      }),
      prisma.pack.findMany({
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        include: {
          items: {
            orderBy: { order: "asc" },
            include: {
              service: { select: { id: true, name: true } },
              variant: { select: { id: true, name: true } },
            },
          },
        },
        take: 200,
      }),
    ]);
    const allVariants = variants.map((variant) => ({
      id: variant.id,
      serviceId: variant.serviceId,
      label: `${variant.service.name} · ${variant.name}`,
    }));
    const editingService = selected(services, first(searchParams.editService));
    const editingCategory = selected(categories, first(searchParams.editCategory));
    const editingVariant = selected(variants, first(searchParams.editVariant));
    const editingStaffService = selected(
      staffServices,
      first(searchParams.editStaffService),
    );
    const editingPack = selected(packs, first(searchParams.editPack));
    const saved = searchParams.saved === "1";
    const error = typeof searchParams.error === "string" ? searchParams.error : null;

    return (
      <div className="flex min-w-0 max-w-5xl flex-col gap-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Catálogo</h1>
          <p className="text-sm text-muted-foreground">
            Categorías, variantes, servicios por profesional, overrides y packs. Los valores vacíos heredan; 0 es un valor explícito.
          </p>
        </div>
        {saved ? (
          <p role="status" className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm">Cambios guardados.</p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
        ) : null}
        {!canManage ? (
          <p role="status" className="rounded-md border px-3 py-2 text-sm text-muted-foreground">
            Vista de solo lectura: no tienes permiso para modificar el catálogo.
          </p>
        ) : null}

        <section aria-labelledby="categories-heading" className="flex flex-col gap-3">
          <h2 id="categories-heading" className="text-lg font-medium">Categorías</h2>
          {categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin categorías configuradas.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {categories.map((category) => (
                <li key={category.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{category.name}</strong> · {category.slug} · orden {category.displayOrder} · {category.active ? "activa" : "archivada"}
                    {category.description ? ` · ${category.description}` : ""}
                  </span>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`${path}/catalog?editCategory=${category.id}#category-form`} className={secondaryButtonClass}>
                        Editar
                      </Link>
                      {category.active ? (
                        <form action={archiveCategoryAction}>
                          <input type="hidden" name="id" value={category.id} />
                          <button type="submit" className={deleteClass}>Archivar</button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <form key={editingCategory?.id ?? "new-category"} id="category-form" action={saveCategoryAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
              <input type="hidden" name="id" value={editingCategory?.id ?? ""} />
              <div className="sm:col-span-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{editingCategory ? `Editar categoría ${editingCategory.name}` : "Nueva categoría"}</h3>
                {editingCategory ? <Link href={`${path}/catalog#category-form`} className="text-sm underline">Cancelar edición</Link> : null}
              </div>
              <Field label="Nombre">
                <input name="name" required maxLength={160} defaultValue={editingCategory?.name ?? ""} className={inputClass} />
              </Field>
              <Field label="Slug">
                <input name="slug" required maxLength={120} defaultValue={editingCategory?.slug ?? ""} className={inputClass} />
              </Field>
              <Field label="Descripción">
                <input name="description" maxLength={1000} defaultValue={editingCategory?.description ?? ""} className={inputClass} />
              </Field>
              <Field label="Orden">
                <input name="displayOrder" type="number" min={0} max={10000} defaultValue={editingCategory?.displayOrder ?? 0} className={inputClass} />
              </Field>
              <ActiveToggle defaultChecked={editingCategory ? editingCategory.active : true} />
              <div className="sm:col-span-2">
                <TranslationFields translations={editingCategory?.translations} />
              </div>
              <div className="sm:col-span-2">
                <button type="submit" className={buttonClass}>{editingCategory ? "Guardar categoría" : "Crear categoría"}</button>
              </div>
            </form>
          ) : null}
        </section>

        <section aria-labelledby="services-catalog-heading" className="flex flex-col gap-3">
          <h2 id="services-catalog-heading" className="text-lg font-medium">Servicios</h2>
          {services.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin servicios activos.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {services.map((service) => (
                <li key={service.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{service.name}</strong> · {service.slug} ·
                    categoría {categories.find((category) => category.id === service.categoryId)?.name ?? "—"} ·
                    {money(service.priceCents)} · {service.durationMinutes} min ·
                    online {service.bookableOnline ? "sí" : "no"} · {service.active ? "activo" : "archivado"}
                  </span>
                  {canManage ? (
                    <Link href={`${path}/catalog?editService=${service.id}#service-form`} className={secondaryButtonClass}>
                      Editar
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <form key={editingService?.id ?? "new-service"} id="service-form" action={saveServiceAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <input type="hidden" name="id" value={editingService?.id ?? ""} />
              <div className="sm:col-span-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{editingService ? `Editar servicio ${editingService.name}` : "Selecciona un servicio para editar desde la lista"}</h3>
                {editingService ? <Link href={`${path}/catalog#service-form`} className="text-sm underline">Cancelar edición</Link> : null}
              </div>
              {editingService ? (
                <>
                  <Field label="Nombre">
                    <input name="name" required maxLength={120} defaultValue={editingService.name} className={inputClass} />
                  </Field>
                  <Field label="Slug">
                    <input name="slug" required maxLength={120} defaultValue={editingService.slug} className={inputClass} />
                  </Field>
                  <Field label="Categoría">
                    <select name="categoryId" defaultValue={editingService.categoryId ?? ""} className={inputClass}>
                      <option value="">Sin categoría</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>{category.name}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Precio (céntimos)">
                    <input name="priceCents" inputMode="numeric" required defaultValue={editingService.priceCents} className={inputClass} />
                  </Field>
                  <Field label="Duración (min)">
                    <input name="durationMinutes" inputMode="numeric" required defaultValue={editingService.durationMinutes} className={inputClass} />
                  </Field>
                  <Field label="Margen previo (min)">
                    <input name="bufferBeforeMinutes" inputMode="numeric" defaultValue={editingService.bufferBeforeMinutes} className={inputClass} />
                  </Field>
                  <Field label="Margen posterior (min)">
                    <input name="bufferAfterMinutes" inputMode="numeric" defaultValue={editingService.bufferAfterMinutes} className={inputClass} />
                  </Field>
                  <Field label="Orden">
                    <input name="displayOrder" type="number" min={0} max={10000} defaultValue={editingService.displayOrder} className={inputClass} />
                  </Field>
                  <Field label="Descripción">
                    <input name="description" maxLength={2000} defaultValue={editingService.description ?? ""} className={inputClass} />
                  </Field>
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="checkbox" name="bookableOnline" defaultChecked={editingService.bookableOnline} className="size-5 accent-primary" />
                    <span>Reservable online</span>
                  </label>
                  <ActiveToggle defaultChecked={editingService.active} />
                  <div className="sm:col-span-3">
                    <PolicyOverrideFields overrides={editingService.policyOverrides} />
                  </div>
                  <div className="sm:col-span-3">
                    <TranslationFields translations={editingService.translations} />
                  </div>
                  <div className="sm:col-span-3">
                    <button type="submit" className={buttonClass}>Guardar servicio</button>
                  </div>
                </>
              ) : null}
            </form>
          ) : null}
        </section>

        <section aria-labelledby="variants-heading" className="flex flex-col gap-3">
          <h2 id="variants-heading" className="text-lg font-medium">Variantes de servicio</h2>
          {variants.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin variantes configuradas.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {variants.map((variant) => (
                <li key={variant.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{variant.service.name} · {variant.name}</strong> · {variant.slug} · grupo {variant.groupKey} ·
                    precio {money(variant.priceCents)} · duración {variant.durationMinutes === null ? "hereda" : `${variant.durationMinutes} min`} ·
                    márgenes {nullableValue(variant.bufferBeforeMinutes) || "hereda"}/{nullableValue(variant.bufferAfterMinutes) || "hereda"} ·
                    {variant.active ? " activa" : " archivada"}
                  </span>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`${path}/catalog?editVariant=${variant.id}#variant-form`} className={secondaryButtonClass}>
                        Editar
                      </Link>
                      {variant.active ? (
                        <form action={archiveVariantAction}>
                          <input type="hidden" name="id" value={variant.id} />
                          <button type="submit" className={deleteClass}>Archivar</button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <form key={editingVariant?.id ?? "new-variant"} id="variant-form" action={saveVariantAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <input type="hidden" name="id" value={editingVariant?.id ?? ""} />
              <div className="sm:col-span-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{editingVariant ? `Editar variante ${editingVariant.name}` : "Nueva variante"}</h3>
                {editingVariant ? <Link href={`${path}/catalog#variant-form`} className="text-sm underline">Cancelar edición</Link> : null}
              </div>
              <Field label="Servicio">
                <select name="serviceId" required defaultValue={editingVariant?.serviceId ?? ""} className={inputClass}>
                  <option value="">Selecciona un servicio</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>{service.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Nombre">
                <input name="name" required maxLength={160} defaultValue={editingVariant?.name ?? ""} className={inputClass} />
              </Field>
              <Field label="Slug">
                <input name="slug" required maxLength={120} defaultValue={editingVariant?.slug ?? ""} className={inputClass} />
              </Field>
              <Field label="Grupo excluyente">
                <input name="groupKey" maxLength={64} defaultValue={editingVariant?.groupKey ?? "default"} className={inputClass} />
              </Field>
              <Field label="Precio (céntimos)" hint="Vacío hereda del servicio; 0 es gratis.">
                <input name="priceCents" inputMode="numeric" defaultValue={nullableValue(editingVariant?.priceCents)} className={inputClass} />
              </Field>
              <Field label="Duración (min)" hint="Vacío hereda del servicio.">
                <input name="durationMinutes" inputMode="numeric" defaultValue={nullableValue(editingVariant?.durationMinutes)} className={inputClass} />
              </Field>
              <Field label="Margen previo (min)">
                <input name="bufferBeforeMinutes" inputMode="numeric" defaultValue={nullableValue(editingVariant?.bufferBeforeMinutes)} className={inputClass} />
              </Field>
              <Field label="Margen posterior (min)">
                <input name="bufferAfterMinutes" inputMode="numeric" defaultValue={nullableValue(editingVariant?.bufferAfterMinutes)} className={inputClass} />
              </Field>
              <Field label="Descripción">
                <input name="description" maxLength={1000} defaultValue={editingVariant?.description ?? ""} className={inputClass} />
              </Field>
              <Field label="Orden">
                <input name="displayOrder" type="number" min={0} max={10000} defaultValue={editingVariant?.displayOrder ?? 0} className={inputClass} />
              </Field>
              <ActiveToggle defaultChecked={editingVariant ? editingVariant.active : true} />
              <div className="sm:col-span-3">
                <TranslationFields translations={editingVariant?.translations} />
              </div>
              <div className="sm:col-span-3">
                <button type="submit" className={buttonClass}>{editingVariant ? "Guardar variante" : "Crear variante"}</button>
              </div>
            </form>
          ) : null}
        </section>

        <section aria-labelledby="staff-services-heading" className="flex flex-col gap-3">
          <h2 id="staff-services-heading" className="text-lg font-medium">Servicios por profesional y overrides</h2>
          {staffServices.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin relaciones StaffService configuradas.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {staffServices.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{row.staff.firstName} {row.staff.lastName} · {row.service.name}</strong> ·
                    {row.enabled ? " habilitado" : " deshabilitado"} · precio {money(row.priceCents)} · duración {row.durationMinutes === null ? "hereda" : `${row.durationMinutes} min`} ·
                    online {row.bookableOnline === null ? "hereda" : row.bookableOnline ? "sí" : "no"} · variantes {row.variants.length}
                  </span>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`${path}/catalog?editStaffService=${row.id}#staff-service-form`} className={secondaryButtonClass}>
                        Editar
                      </Link>
                      <Link href={`${path}/catalog?editStaffService=${row.id}#staff-variant-form`} className={secondaryButtonClass}>
                        Override variante
                      </Link>
                    </div>
                  ) : null}
                  {row.variants.length > 0 ? (
                    <ul className="w-full pl-4 text-xs text-muted-foreground">
                      {row.variants.map((override) => (
                        <li key={override.id}>
                          {override.variant.name}: {override.enabled ? "habilitada" : "deshabilitada"} · precio {money(override.priceCents)} · duración {override.durationMinutes === null ? "hereda" : `${override.durationMinutes} min`}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <>
              <form key={editingStaffService?.id ?? "new-staff-service"} id="staff-service-form" action={saveStaffServiceAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
                <div className="sm:col-span-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">{editingStaffService ? "Editar StaffService" : "Nuevo StaffService"}</h3>
                  {editingStaffService ? <Link href={`${path}/catalog#staff-service-form`} className="text-sm underline">Cancelar edición</Link> : null}
                </div>
                <Field label="Profesional">
                  <select name="staffId" required defaultValue={editingStaffService?.staffId ?? ""} className={inputClass}>
                    <option value="">Selecciona</option>
                    {staff.map((member) => (
                      <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Servicio">
                  <select name="serviceId" required defaultValue={editingStaffService?.serviceId ?? ""} className={inputClass}>
                    <option value="">Selecciona</option>
                    {services.map((service) => (
                      <option key={service.id} value={service.id}>{service.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Variante (opcional)">
                  <select name="variantId" defaultValue="" className={inputClass}>
                    <option value="">Sin variante seleccionada</option>
                    {allVariants.map((variant) => (
                      <option key={variant.id} value={variant.id}>{variant.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Precio (céntimos)" hint="Vacío hereda; 0 explícito.">
                  <input name="priceCents" inputMode="numeric" defaultValue={nullableValue(editingStaffService?.priceCents)} className={inputClass} />
                </Field>
                <Field label="Duración (min)">
                  <input name="durationMinutes" inputMode="numeric" defaultValue={nullableValue(editingStaffService?.durationMinutes)} className={inputClass} />
                </Field>
                <Field label="Margen previo (min)">
                  <input name="bufferBeforeMinutes" inputMode="numeric" defaultValue={nullableValue(editingStaffService?.bufferBeforeMinutes)} className={inputClass} />
                </Field>
                <Field label="Margen posterior (min)">
                  <input name="bufferAfterMinutes" inputMode="numeric" defaultValue={nullableValue(editingStaffService?.bufferAfterMinutes)} className={inputClass} />
                </Field>
                <Field label="Reservable online">
                  <select name="bookableOnline" defaultValue={editingStaffService?.bookableOnline === null || editingStaffService?.bookableOnline === undefined ? "" : String(editingStaffService.bookableOnline)} className={inputClass}>
                    <option value="">Hereda del servicio</option>
                    <option value="true">Sí</option>
                    <option value="false">No</option>
                  </select>
                </Field>
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" name="enabled" defaultChecked={editingStaffService ? editingStaffService.enabled : true} className="size-5 accent-primary" />
                  <span>Habilitado</span>
                </label>
                <div className="sm:col-span-3">
                  <PolicyOverrideFields overrides={editingStaffService?.policyOverrides} />
                </div>
                <div className="sm:col-span-3">
                  <button type="submit" className={buttonClass}>Guardar servicio del profesional</button>
                </div>
              </form>

              <form id="staff-variant-form" action={saveStaffServiceVariantAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
                <h3 className="sm:col-span-3 text-sm font-medium">Override por variante</h3>
                <Field label="StaffService">
                  <select name="staffServiceId" required defaultValue={editingStaffService?.id ?? ""} className={inputClass}>
                    <option value="">Selecciona</option>
                    {staffServices.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.staff.firstName} {row.staff.lastName} · {row.service.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Variante">
                  <select name="variantId" required defaultValue="" className={inputClass}>
                    <option value="">Selecciona</option>
                    {allVariants.map((variant) => (
                      <option key={variant.id} value={variant.id}>{variant.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Precio (céntimos)">
                  <input name="priceCents" inputMode="numeric" className={inputClass} />
                </Field>
                <Field label="Duración (min)">
                  <input name="durationMinutes" inputMode="numeric" className={inputClass} />
                </Field>
                <Field label="Margen previo (min)">
                  <input name="bufferBeforeMinutes" inputMode="numeric" className={inputClass} />
                </Field>
                <Field label="Margen posterior (min)">
                  <input name="bufferAfterMinutes" inputMode="numeric" className={inputClass} />
                </Field>
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" name="enabled" defaultChecked className="size-5 accent-primary" />
                  <span>Habilitada</span>
                </label>
                <div className="sm:col-span-3">
                  <button type="submit" className={buttonClass}>Guardar override de variante</button>
                </div>
              </form>
            </>
          ) : null}
        </section>

        <section aria-labelledby="packs-heading" className="flex flex-col gap-3">
          <h2 id="packs-heading" className="text-lg font-medium">Packs</h2>
          {packs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin packs configurados.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {packs.map((pack) => (
                <li key={pack.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{pack.name}</strong> · {pack.slug} · {pack.pricingMode === "fixed" ? `fijo ${money(pack.fixedPriceCents)}` : "suma de items"} ·
                    {pack.divisible ? " divisible" : " indivisible"} · {pack.active ? "activo" : "archivado"} ·
                    items: {pack.items.map((item) => `${item.service.name}${item.variant ? ` · ${item.variant.name}` : ""} x${item.quantity}`).join(", ") || "ninguno"}
                  </span>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`${path}/catalog?editPack=${pack.id}#pack-form`} className={secondaryButtonClass}>
                        Editar
                      </Link>
                      {pack.active ? (
                        <form action={archivePackAction}>
                          <input type="hidden" name="id" value={pack.id} />
                          <button type="submit" className={deleteClass}>Archivar</button>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <form key={editingPack?.id ?? "new-pack"} id="pack-form" action={savePackAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <input type="hidden" name="id" value={editingPack?.id ?? ""} />
              <div className="sm:col-span-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{editingPack ? `Editar pack ${editingPack.name}` : "Nuevo pack"}</h3>
                {editingPack ? <Link href={`${path}/catalog#pack-form`} className="text-sm underline">Cancelar edición</Link> : null}
              </div>
              <Field label="Nombre">
                <input name="name" required maxLength={160} defaultValue={editingPack?.name ?? ""} className={inputClass} />
              </Field>
              <Field label="Slug">
                <input name="slug" required maxLength={120} defaultValue={editingPack?.slug ?? ""} className={inputClass} />
              </Field>
              <Field label="Descripción">
                <input name="description" maxLength={2000} defaultValue={editingPack?.description ?? ""} className={inputClass} />
              </Field>
              <Field label="Modo de precio">
                <select name="pricingMode" defaultValue={editingPack?.pricingMode ?? "sum"} className={inputClass}>
                  <option value="sum">Suma exacta de items</option>
                  <option value="fixed">Precio fijo del pack</option>
                </select>
              </Field>
              <Field label="Precio fijo (céntimos)" hint="Solo se usa en modo fijo.">
                <input name="fixedPriceCents" inputMode="numeric" defaultValue={nullableValue(editingPack?.fixedPriceCents)} className={inputClass} />
              </Field>
              <Field label="Orden">
                <input name="displayOrder" type="number" min={0} max={10000} defaultValue={editingPack?.displayOrder ?? 0} className={inputClass} />
              </Field>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" name="divisible" defaultChecked={editingPack?.divisible ?? false} className="size-5 accent-primary" />
                <span>Divisible (cancelación parcial)</span>
              </label>
              <ActiveToggle defaultChecked={editingPack ? editingPack.active : true} />
              <div className="sm:col-span-3 flex flex-col gap-2">
                <p className="text-xs font-medium text-muted-foreground">Items del pack (máximo 8; deja el servicio vacío para omitir la fila)</p>
                {Array.from({ length: 8 }, (_value, index) => {
                  const item = editingPack?.items[index];
                  return (
                    <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem]">
                      <select name={`item-${index}-serviceId`} defaultValue={item?.serviceId ?? ""} aria-label={`Servicio item ${index + 1}`} className={inputClass}>
                        <option value="">Servicio (vacío = sin fila)</option>
                        {services.map((service) => (
                          <option key={service.id} value={service.id}>{service.name}</option>
                        ))}
                      </select>
                      <select name={`item-${index}-variantId`} defaultValue={item?.variantId ?? ""} aria-label={`Variante item ${index + 1}`} className={inputClass}>
                        <option value="">Sin variante</option>
                        {allVariants.map((variant) => (
                          <option key={variant.id} value={variant.id}>{variant.label}</option>
                        ))}
                      </select>
                      <input
                        name={`item-${index}-quantity`}
                        type="number"
                        min={1}
                        max={1000}
                        defaultValue={item?.quantity ?? 1}
                        aria-label={`Cantidad item ${index + 1}`}
                        className={inputClass}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="sm:col-span-3">
                <TranslationFields translations={editingPack?.translations} />
              </div>
              <div className="sm:col-span-3">
                <button type="submit" className={buttonClass}>{editingPack ? "Guardar pack" : "Crear pack"}</button>
              </div>
            </form>
          ) : null}
        </section>
      </div>
    );
  },
});
