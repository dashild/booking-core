import { definePage } from "@dashild/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { assignRoleAction, createRoleAction, deleteRoleAction, exceptionAction, updateRoleAction } from "../actions/rbac";
import { currentUserCan, loadAuthorization, PERMISSION_CATALOG, requireUserPermission, type PermissionKey } from "../../domain/rbac";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const input = "min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base";
const button = "min-h-11 rounded-md border px-4 py-2 focus-visible:outline-2 focus-visible:outline-offset-2";
const text = {
  es: { title: "Roles y permisos", intro: "Los cambios pueden cerrar las sesiones afectadas. Confirma tu identidad antes de continuar.", security: "Confirmar identidad en Seguridad", create: "Crear rol personalizado", name: "Nombre del rol", perms: "Permisos", save: "Guardar cambios", remove: "Eliminar rol", confirm: "Confirmo que deseo eliminar este rol", built: "Rol integrado: no se puede modificar.", people: "Personal", select: "Selecciona una persona", choose: "Mostrar permisos", role: "Rol", assign: "Asignar rol", effective: "Permisos efectivos", allowed: "Permitido", denied: "Denegado", inherit: "Heredar del rol", allow: "Permitir", deny: "Denegar", exception: "Excepción individual", change: "Guardar excepción", empty: "No hay personal con cuenta.", success: "Cambios guardados.", error: "No se pudo completar la operación. Comprueba los datos y las restricciones del rol.", securityError: "Debes confirmar tu identidad o activar MFA antes de continuar.", state: "Estado efectivo", selectPermission: "Permiso", source: "Excepción", no: "Sin excepción", current: "Rol actual" },
  en: { title: "Roles and permissions", intro: "Changes may sign out affected users. Verify your identity before continuing.", security: "Verify identity in Security", create: "Create custom role", name: "Role name", perms: "Permissions", save: "Save changes", remove: "Delete role", confirm: "I confirm I want to delete this role", built: "Built-in role: cannot be modified.", people: "Staff", select: "Select a person", choose: "Show permissions", role: "Role", assign: "Assign role", effective: "Effective permissions", allowed: "Allowed", denied: "Denied", inherit: "Inherit from role", allow: "Allow", deny: "Deny", exception: "Individual exception", change: "Save exception", empty: "There are no staff accounts.", success: "Changes saved.", error: "The operation could not be completed. Check the data and role restrictions.", securityError: "Verify your identity or enable MFA before continuing.", state: "Effective state", selectPermission: "Permission", source: "Exception", no: "No exception", current: "Current role" },
} as const;

function first(v: string | string[] | undefined) { return Array.isArray(v) ? v[0] ?? "" : v ?? ""; }

const englishPermissions: Record<PermissionKey, string> = {
  "panel.access": "Access the administration panel",
  "service.view": "View services",
  "service.manage": "Create and edit services",
  "customer.view": "View customers",
  "customer.create": "Create customers",
  "customer.edit": "Edit customers",
  "customer.view_contact": "View customer contact details",
  "customer.edit_contact": "Edit customer contact details",
  "customer.view_history": "View customer history",
  "customer.view_notes": "View internal customer notes",
  "customer.edit_notes": "Edit internal customer notes",
  "customer.manage_accounts": "Manage customer web accounts",
  "customer.merge": "Merge customer records",
  "customer.block_online": "Block online bookings for customers",
  "customer.review_claim": "Review history claims",
  "customer.export": "Export customers",
  "customer.import": "Import customers",
  "customer.manage_custom_fields": "Define custom customer fields",
  "customer.edit_custom_fields": "Edit custom customer field values",
  "privacy.view": "View privacy requests and retention",
  "privacy.review": "Review and approve privacy requests",
  "privacy.execute": "Perform data exports, corrections and anonymization",
  "privacy.retention": "Manage retention policies and runs",
  "security.view": "View sessions and security alerts",
  "security.manage_sessions": "Revoke user sessions",
  "notification.manage": "Manage notification templates, reminders and preferences",
  "staff.view": "View staff",
  "staff.view_others": "View other staff members",
  "staff.view_contact": "View staff contact details",
  "staff.manage": "Create and edit staff and roles",
  "booking.view": "View bookings",
  "booking.view_all": "View all bookings",
  "booking.view_others": "View other staff members' bookings",
  "booking.view_notes": "View booking notes",
  "booking.edit_notes": "Edit booking notes",
  "booking.create": "Create bookings",
  "booking.manage": "Manage bookings",
  "booking.change_status": "Change booking status",
  "booking.correct_status": "Correct final booking statuses",
  "booking.reschedule": "Reschedule bookings",
  "notification.view": "View notifications",
  "notification.resend": "Resend notifications",
  "calendar.view": "View the calendar",
  "calendar.view_others": "View other staff members' calendars",
  "calendar.manage": "Create and edit calendar entries",
  "availability.view": "View availability",
  "availability.manage": "Manage availability",
  "settings.manage": "Manage settings",
  "media.manage": "Upload images",
  "rbac.manage": "Manage roles and permissions",
  "audit.view": "View the audit log",
  "audit.redact": "Redact data in the audit log",
  "report.view": "View reports",
  "report.export": "Export reports",
  "report.financial": "View financial amounts and indicators",
};
const englishGroups: Record<(typeof PERMISSION_CATALOG)[number]["group"], string> = {
  Panel: "Panel", Servicios: "Services", Clientes: "Customers", Privacidad: "Privacy",
  Seguridad: "Security", Notificaciones: "Notifications", Personal: "Staff",
  Reservas: "Bookings", Calendario: "Calendar", Disponibilidad: "Availability",
  Configuración: "Settings", Medios: "Media", Informes: "Reports",
};
function permissionLabel(entry: (typeof PERMISSION_CATALOG)[number], locale: "es" | "en") {
  return locale === "es" ? entry.label : englishPermissions[entry.key];
}

export const rbacPage = definePage({
  slug: "rbac",
  label: { es: "Roles y permisos", en: "Roles and permissions" },
  group: { es: "Seguridad", en: "Security" },
  icon: "shield",
  order: 20,
  canView: ({ user }) => currentUserCan(user, "rbac.manage"),
  async render({ locale, searchParams, user }) {
    // Re-fetch the actor and authorize before any RBAC data is read.
    const actor = await getCurrentUser();
    if (!actor || actor.id !== user.id) notFound();
    await requireUserPermission(prisma, actor.id, "rbac.manage");
    const lang = locale === "en" ? "en" : "es";
    const t = text[lang];
    const [roles, people] = await Promise.all([
      prisma.role.findMany({ orderBy: { name: "asc" }, select: { key: true, name: true, builtIn: true, permissions: { select: { permission: true } } } }),
      prisma.user.findMany({ where: { staff: { isNot: null } }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, role: true } }),
    ]);
    const selected = people.find((person) => person.id === first(searchParams.user));
    const authorization = selected ? await loadAuthorization(prisma, selected.id) : null;
    const result = first(searchParams.result);
    const groups = [...new Set(PERMISSION_CATALOG.map((entry) => entry.group))];
    function confirmation(context = "") {
      return <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="confirm" value="yes" required />{lang === "es" ? "Confirmo este cambio de permisos." : "I confirm this permissions change."}<span className="sr-only"> — {context}</span></label>;
    }
    function checks(selectedPermissions: string[] = [], context: string) {
      return groups.map((group) => <fieldset key={group} className="space-y-2"><legend className="font-semibold">{lang === "es" ? group : englishGroups[group]}<span className="sr-only"> — {context}</span></legend>{PERMISSION_CATALOG.filter((p) => p.group === group).map((p) => <label key={p.key} className="flex min-h-11 items-center gap-2"><input type="checkbox" name="permissions" value={p.key} defaultChecked={selectedPermissions.includes(p.key)} />{permissionLabel(p, lang)}<span className="sr-only"> — {context}</span></label>)}</fieldset>);
    }
    return <div className="mx-auto flex max-w-5xl flex-col gap-6 p-2">
      <header><h1 className="text-2xl font-semibold">{t.title}</h1><p>{t.intro}</p><Link className="underline" href="/dashboard/seguridad">{t.security}</Link></header>
      {result ? <p role={result === "saved" ? "status" : "alert"}>{result === "saved" ? t.success : result === "security" ? t.securityError : t.error}</p> : null}
      <section className="space-y-4 rounded-lg border p-4"><h2 className="text-xl font-semibold">{t.create}</h2><form action={createRoleAction} className="space-y-4"><label className="block">{t.name}<input className={input} name="name" required maxLength={80} /></label>{checks([], t.create)}{confirmation(t.create)}<button className={button}>{t.create}</button></form></section>
      <section className="space-y-4"><h2 className="text-xl font-semibold">{t.role}</h2>{roles.map((role) => <article key={role.key} className="space-y-3 rounded-lg border p-4"><h3 className="text-lg font-semibold">{role.name}</h3>{role.builtIn ? <p>{t.built}</p> : <><form action={updateRoleAction} className="space-y-4"><input type="hidden" name="roleKey" value={role.key} />{checks(role.permissions.map((p) => p.permission), role.name)}{confirmation(role.name)}<button className={button} aria-label={`${t.save} — ${role.name}`}>{t.save}</button></form><form action={deleteRoleAction} className="space-y-2"><input type="hidden" name="roleKey" value={role.key} /><label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="confirm" value="yes" required />{t.confirm}</label><button className={button} aria-label={`${t.remove} — ${role.name}`}>{t.remove}</button></form></>}</article>)}</section>
      <section className="space-y-4 rounded-lg border p-4"><h2 className="text-xl font-semibold">{t.people}</h2>{people.length === 0 ? <p>{t.empty}</p> : <form method="get" className="space-y-3"><label className="block">{t.select}<select className={input} name="user" defaultValue={selected?.id ?? ""} required><option value="">{t.select}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name} — {roles.find((r) => r.key === p.role)?.name ?? p.role}</option>)}</select></label><button className={button}>{t.choose}</button></form>}
        {selected && authorization ? <div className="space-y-5"><h3 className="text-lg font-semibold">{selected.name}</h3><p>{t.current}: {roles.find((role) => role.key === selected.role)?.name ?? selected.role}</p><form action={assignRoleAction} className="space-y-3"><input type="hidden" name="userId" value={selected.id} /><label className="block">{t.role}<select className={input} name="roleKey" defaultValue={selected.role}>{roles.filter((r) => r.key !== "customer").map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></label>{confirmation(selected.name)}<button className={button} aria-label={`${t.assign} — ${selected.name}`}>{t.assign}</button></form>
          <form action={exceptionAction} className="space-y-3"><h4 className="font-semibold">{t.exception}</h4><input type="hidden" name="userId" value={selected.id} /><label className="block">{t.selectPermission}<select className={input} name="permission" required defaultValue=""><option value="" disabled>{t.selectPermission}</option>{PERMISSION_CATALOG.map((p) => <option key={p.key} value={p.key}>{permissionLabel(p, lang)}</option>)}</select></label><fieldset className="space-y-2"><legend>{t.exception}</legend>{(["inherit", "allow", "deny"] as const).map((v) => <label key={v} className="flex min-h-11 items-center gap-2"><input type="radio" name="effect" value={v} required />{t[v]}</label>)}</fieldset>{confirmation(selected.name)}<button className={button} aria-label={`${t.change} — ${selected.name}`}>{t.change}</button></form>
          <h4 className="font-semibold">{t.effective}</h4><ul className="divide-y">{PERMISSION_CATALOG.map((p) => { const exception = authorization.exceptions.find((e) => e.permission === p.key); return <li key={p.key} className="py-2"><span>{permissionLabel(p, lang)}</span>{" — "}<span>{authorization.permissions.includes(p.key) ? t.allowed : t.denied}</span>{" · "}<span>{t.source}: {exception ? t[exception.effect] : t.no}</span></li>; })}</ul></div> : null}
      </section>
    </div>;
  },
});
