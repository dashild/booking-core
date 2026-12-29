import Link from "next/link";

import { definePage } from "@dashild/core";

import {
  archiveResourceAction,
  createResourceBlockAction,
  deleteResourceBlockAction,
  deleteResourceRequirementAction,
  saveResourceAction,
  saveResourceGroupAction,
  saveResourceRequirementAction,
} from "../actions/resources-admin";
import { dateInTimeZone } from "../../domain/availability";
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

export const resourcesPage = definePage({
  slug: "resources",
  label: "Recursos",
  icon: "layers",
  group: "Negocio",
  order: 35,
  canView: ({ user }) =>
    currentUserCan(user, "availability.manage") || currentUserCan(user, "availability.view"),

  async render({ user, path, searchParams }) {
    const canManage = currentUserCan(user, "availability.manage");
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true, locale: true },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const locale = settings?.locale ?? "es-ES";
    const today = dateInTimeZone(new Date(), timezone);
    const format = new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      dateStyle: "short",
      timeStyle: "short",
    });

    const [resources, groups, services, requirements, blocks] = await Promise.all([
      prisma.resource.findMany({
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        take: 300,
      }),
      prisma.resourceGroup.findMany({
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        include: {
          members: {
            include: { resource: { select: { id: true, name: true } } },
            orderBy: { resourceId: "asc" },
          },
        },
        take: 200,
      }),
      prisma.service.findMany({
        where: { archivedAt: null },
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          variants: {
            orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true, serviceId: true },
          },
        },
        take: 200,
      }),
      prisma.serviceResourceRequirement.findMany({
        orderBy: [{ createdAt: "asc" }],
        include: {
          service: { select: { id: true, name: true } },
          variant: { select: { id: true, name: true } },
          resource: { select: { id: true, name: true } },
          group: { select: { id: true, name: true } },
        },
        take: 500,
      }),
      prisma.resourceBlock.findMany({
        orderBy: [{ startsAt: "desc" }],
        include: { resource: { select: { id: true, name: true } } },
        take: 200,
      }),
    ]);
    const variants = services.flatMap((service) =>
      service.variants.map((variant) => ({
        id: variant.id,
        serviceId: service.id,
        label: `${service.name} · ${variant.name}`,
      })),
    );
    const editingResource = selected(resources, first(searchParams.editResource));
    const editingGroup = selected(groups, first(searchParams.editGroup));
    const editingGroupMembers = new Set(
      editingGroup?.members.map((member) => member.resourceId) ?? [],
    );
    const saved = searchParams.saved === "1";
    const error = typeof searchParams.error === "string" ? searchParams.error : null;

    return (
      <div className="flex min-w-0 max-w-5xl flex-col gap-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Recursos</h1>
          <p className="text-sm text-muted-foreground">
            Recursos exclusivos y compartidos, grupos, requisitos de servicio, bloqueos y mantenimiento. Zona horaria: {timezone}.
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
            Vista de solo lectura: no tienes permiso para modificar recursos.
          </p>
        ) : null}

        <section aria-labelledby="resources-heading" className="flex flex-col gap-3">
          <h2 id="resources-heading" className="text-lg font-medium">Recursos físicos</h2>
          {resources.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin recursos configurados.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {resources.map((resource) => (
                <li key={resource.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{resource.name}</strong> · {resource.slug} ·
                    {resource.kind === "shared" ? ` compartido (capacidad ${resource.capacity})` : " exclusivo"} ·
                    orden {resource.displayOrder} · {resource.active ? "activo" : "archivado"} ·
                    visible al cliente {resource.visibleToCustomer ? "sí" : "no"}
                    {resource.description ? ` · ${resource.description}` : ""}
                  </span>
                  {canManage ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`${path}/resources?editResource=${resource.id}#resource-form`} className={secondaryButtonClass}>
                        Editar
                      </Link>
                      {resource.active ? (
                        <form action={archiveResourceAction}>
                          <input type="hidden" name="id" value={resource.id} />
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
            <form key={editingResource?.id ?? "new-resource"} id="resource-form" action={saveResourceAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <input type="hidden" name="id" value={editingResource?.id ?? ""} />
              <div className="sm:col-span-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{editingResource ? `Editar recurso ${editingResource.name}` : "Nuevo recurso"}</h3>
                {editingResource ? <Link href={`${path}/resources#resource-form`} className="text-sm underline">Cancelar edición</Link> : null}
              </div>
              <Field label="Nombre">
                <input name="name" required maxLength={160} defaultValue={editingResource?.name ?? ""} className={inputClass} />
              </Field>
              <Field label="Slug">
                <input name="slug" required maxLength={120} defaultValue={editingResource?.slug ?? ""} className={inputClass} />
              </Field>
              <Field label="Tipo">
                <select name="kind" defaultValue={editingResource?.kind ?? "exclusive"} className={inputClass}>
                  <option value="exclusive">Exclusivo (capacidad 1)</option>
                  <option value="shared">Compartido (capacidad máxima)</option>
                </select>
              </Field>
              <Field label="Capacidad">
                <input name="capacity" type="number" min={1} max={100000} defaultValue={editingResource?.capacity ?? 1} className={inputClass} />
              </Field>
              <Field label="Orden">
                <input name="displayOrder" type="number" min={0} max={10000} defaultValue={editingResource?.displayOrder ?? 0} className={inputClass} />
              </Field>
              <Field label="Descripción">
                <input name="description" maxLength={1000} defaultValue={editingResource?.description ?? ""} className={inputClass} />
              </Field>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" name="active" defaultChecked={editingResource ? editingResource.active : true} className="size-5 accent-primary" />
                <span>Activo</span>
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  name="visibleToCustomer"
                  defaultChecked={editingResource ? editingResource.visibleToCustomer : false}
                  className="size-5 accent-primary"
                />
                <span>Visible para el cliente</span>
              </label>
              <div className="sm:col-span-3">
                <button type="submit" className={buttonClass}>{editingResource ? "Guardar recurso" : "Crear recurso"}</button>
              </div>
            </form>
          ) : null}
        </section>

        <section aria-labelledby="groups-heading" className="flex flex-col gap-3">
          <h2 id="groups-heading" className="text-lg font-medium">Grupos de recursos</h2>
          {groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin grupos configurados.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {groups.map((group) => (
                <li key={group.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{group.name}</strong> · {group.slug} · orden {group.displayOrder} · {group.active ? "activo" : "archivado"} ·
                    miembros: {group.members.map((member) => member.resource.name).join(", ") || "ninguno"}
                  </span>
                  {canManage ? (
                    <Link href={`${path}/resources?editGroup=${group.id}#group-form`} className={secondaryButtonClass}>
                      Editar
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <form key={editingGroup?.id ?? "new-group"} id="group-form" action={saveResourceGroupAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <input type="hidden" name="id" value={editingGroup?.id ?? ""} />
              <div className="sm:col-span-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{editingGroup ? `Editar grupo ${editingGroup.name}` : "Nuevo grupo"}</h3>
                {editingGroup ? <Link href={`${path}/resources#group-form`} className="text-sm underline">Cancelar edición</Link> : null}
              </div>
              <Field label="Nombre">
                <input name="name" required maxLength={160} defaultValue={editingGroup?.name ?? ""} className={inputClass} />
              </Field>
              <Field label="Slug">
                <input name="slug" required maxLength={120} defaultValue={editingGroup?.slug ?? ""} className={inputClass} />
              </Field>
              <Field label="Orden">
                <input name="displayOrder" type="number" min={0} max={10000} defaultValue={editingGroup?.displayOrder ?? 0} className={inputClass} />
              </Field>
              <Field label="Descripción">
                <input name="description" maxLength={1000} defaultValue={editingGroup?.description ?? ""} className={inputClass} />
              </Field>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" name="active" defaultChecked={editingGroup ? editingGroup.active : true} className="size-5 accent-primary" />
                <span>Activo</span>
              </label>
              <fieldset className="sm:col-span-3 flex flex-col gap-2">
                <legend className="text-sm font-medium">Miembros del grupo</legend>
                {resources.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Crea primero un recurso.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {resources.map((resource) => (
                      <label key={resource.id} className="flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm">
                        <input
                          type="checkbox"
                          name="memberIds"
                          value={resource.id}
                          defaultChecked={editingGroupMembers.has(resource.id)}
                          className="size-5 accent-primary"
                        />
                        <span>{resource.name}{resource.active ? "" : " (archivado)"}</span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
              <div className="sm:col-span-3">
                <button type="submit" className={buttonClass}>{editingGroup ? "Guardar grupo" : "Crear grupo"}</button>
              </div>
            </form>
          ) : null}
        </section>

        <section aria-labelledby="requirements-heading" className="flex flex-col gap-3">
          <h2 id="requirements-heading" className="text-lg font-medium">Requisitos de recursos por servicio</h2>
          {requirements.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin requisitos configurados.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {requirements.map((requirement) => (
                <li key={requirement.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{requirement.service.name}</strong>
                    {requirement.variant ? ` · variante ${requirement.variant.name}` : ""} requiere{" "}
                    {requirement.resource ? `recurso ${requirement.resource.name}` : requirement.group ? `grupo ${requirement.group.name}` : "—"} × {requirement.quantity}
                  </span>
                  {canManage ? (
                    <form action={deleteResourceRequirementAction}>
                      <input type="hidden" name="id" value={requirement.id} />
                      <button type="submit" className={deleteClass}>Eliminar</button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <form action={saveResourceRequirementAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <h3 className="sm:col-span-3 text-sm font-medium">Nuevo requisito</h3>
              <Field label="Servicio">
                <select name="serviceId" required className={inputClass}>
                  <option value="">Selecciona</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>{service.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Variante (opcional)">
                <select name="variantId" className={inputClass}>
                  <option value="">Todas las variantes del servicio</option>
                  {variants.map((variant) => (
                    <option key={variant.id} value={variant.id}>{variant.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Tipo de destino">
                <select name="targetType" className={inputClass}>
                  <option value="resource">Recurso concreto</option>
                  <option value="group">Grupo (se elige uno libre)</option>
                </select>
              </Field>
              <Field label="Recurso">
                <select name="resourceId" className={inputClass}>
                  <option value="">Ninguno</option>
                  {resources.map((resource) => (
                    <option key={resource.id} value={resource.id}>{resource.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Grupo">
                <select name="groupId" className={inputClass}>
                  <option value="">Ninguno</option>
                  {groups.map((group) => (
                    <option key={group.id} value={group.id}>{group.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Cantidad">
                <input name="quantity" type="number" min={1} max={100} defaultValue={1} className={inputClass} />
              </Field>
              <div className="sm:col-span-3">
                <button type="submit" className={buttonClass}>Añadir requisito</button>
              </div>
            </form>
          ) : null}
        </section>

        <section aria-labelledby="blocks-heading" className="flex flex-col gap-3">
          <h2 id="blocks-heading" className="text-lg font-medium">Bloqueos y mantenimiento</h2>
          {blocks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin bloqueos de recurso registrados.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {blocks.map((block) => (
                <li key={block.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <strong>{block.resource.name}</strong> · {block.kind === "maintenance" ? "mantenimiento" : "bloqueo"} ·
                    {format.format(block.startsAt)} – {format.format(block.endsAt)}
                    {block.reason ? ` · ${block.reason}` : ""}
                  </span>
                  {canManage ? (
                    <form action={deleteResourceBlockAction}>
                      <input type="hidden" name="id" value={block.id} />
                      <button type="submit" className={deleteClass}>Eliminar</button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <form action={createResourceBlockAction} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
              <h3 className="sm:col-span-3 text-sm font-medium">Nuevo bloqueo o mantenimiento</h3>
              <Field label="Recurso">
                <select name="resourceId" required className={inputClass}>
                  <option value="">Selecciona</option>
                  {resources.map((resource) => (
                    <option key={resource.id} value={resource.id}>{resource.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Tipo">
                <select name="kind" className={inputClass}>
                  <option value="block">Bloqueo</option>
                  <option value="maintenance">Mantenimiento</option>
                </select>
              </Field>
              <Field label="Motivo">
                <input name="reason" maxLength={500} className={inputClass} />
              </Field>
              <Field label="Inicio (fecha)">
                <input name="startDate" type="date" required defaultValue={today} className={inputClass} />
              </Field>
              <Field label="Inicio (hora)">
                <input name="startTime" type="time" required defaultValue="09:00" className={inputClass} />
              </Field>
              <p className="hidden sm:block" />
              <Field label="Fin (fecha)">
                <input name="endDate" type="date" required defaultValue={today} className={inputClass} />
              </Field>
              <Field label="Fin (hora)">
                <input name="endTime" type="time" required defaultValue="10:00" className={inputClass} />
              </Field>
              <div className="sm:col-span-3">
                <button type="submit" className={buttonClass}>Crear bloqueo</button>
              </div>
            </form>
          ) : null}
        </section>
      </div>
    );
  },
});
