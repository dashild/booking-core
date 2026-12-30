import type {
  PermissionEffect as PrismaPermissionEffect,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";

type DbClient = Prisma.TransactionClient | PrismaClient;

export class PermissionDeniedError extends Error {
  constructor(message = "No tienes permiso para realizar esta acción.") {
    super(message);
    this.name = "PermissionDeniedError";
  }
}

export class RbacError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RbacError";
  }
}

export const PERMISSION_CATALOG = [
  { key: "panel.access", group: "Panel", label: "Acceder al panel" },
  { key: "service.view", group: "Servicios", label: "Ver servicios" },
  { key: "service.manage", group: "Servicios", label: "Crear/editar servicios" },
  { key: "customer.view", group: "Clientes", label: "Ver clientes" },
  { key: "customer.create", group: "Clientes", label: "Crear clientes" },
  { key: "customer.edit", group: "Clientes", label: "Editar clientes" },
  { key: "customer.view_contact", group: "Clientes", label: "Ver contacto" },
  { key: "customer.edit_contact", group: "Clientes", label: "Editar contacto" },
  { key: "customer.view_history", group: "Clientes", label: "Ver historial" },
  { key: "customer.view_notes", group: "Clientes", label: "Ver notas internas" },
  { key: "customer.edit_notes", group: "Clientes", label: "Editar notas internas" },
  { key: "customer.manage_accounts", group: "Clientes", label: "Gestionar cuentas web" },
  { key: "customer.merge", group: "Clientes", label: "Fusionar fichas" },
  { key: "customer.block_online", group: "Clientes", label: "Bloquear reservas online" },
  { key: "customer.review_claim", group: "Clientes", label: "Revisar reclamaciones" },
  { key: "customer.export", group: "Clientes", label: "Exportar clientes" },
  { key: "customer.import", group: "Clientes", label: "Importar clientes" },
  { key: "customer.manage_custom_fields", group: "Clientes", label: "Definir campos personalizados" },
  { key: "customer.edit_custom_fields", group: "Clientes", label: "Editar valores de campos personalizados" },
  { key: "privacy.view", group: "Privacidad", label: "Ver solicitudes y retención" },
  { key: "privacy.review", group: "Privacidad", label: "Revisar y aprobar solicitudes de privacidad" },
  { key: "privacy.execute", group: "Privacidad", label: "Ejecutar exportación, rectificación o anonimización" },
  { key: "privacy.retention", group: "Privacidad", label: "Gestionar políticas y ejecuciones de retención" },
  { key: "security.view", group: "Seguridad", label: "Ver sesiones y alertas de seguridad" },
  { key: "security.manage_sessions", group: "Seguridad", label: "Revocar sesiones de usuarios" },
  { key: "notification.manage", group: "Notificaciones", label: "Gestionar plantillas, recordatorios y preferencias" },
  { key: "staff.view", group: "Personal", label: "Ver personal" },
  { key: "staff.view_others", group: "Personal", label: "Ver otros profesionales" },
  { key: "staff.view_contact", group: "Personal", label: "Ver contacto del personal" },
  { key: "staff.manage", group: "Personal", label: "Crear/editar personal y roles" },
  { key: "booking.view", group: "Reservas", label: "Ver reservas" },
  { key: "booking.view_all", group: "Reservas", label: "Ver todas las reservas" },
  { key: "booking.view_others", group: "Reservas", label: "Ver reservas de otros profesionales" },
  { key: "booking.view_notes", group: "Reservas", label: "Ver notas de reservas" },
  { key: "booking.edit_notes", group: "Reservas", label: "Editar notas de reservas" },
  { key: "booking.create", group: "Reservas", label: "Crear reservas" },
  { key: "booking.manage", group: "Reservas", label: "Gestionar reservas" },
  { key: "booking.change_status", group: "Reservas", label: "Cambiar estado de reservas" },
  { key: "booking.correct_status", group: "Reservas", label: "Corregir estados finales de reservas" },
  { key: "booking.reschedule", group: "Reservas", label: "Reprogramar reservas" },
  { key: "notification.view", group: "Notificaciones", label: "Ver notificaciones" },
  { key: "notification.resend", group: "Notificaciones", label: "Reenviar notificaciones" },
  { key: "calendar.view", group: "Calendario", label: "Ver calendario" },
  { key: "calendar.view_others", group: "Calendario", label: "Ver agendas de otros" },
  { key: "calendar.manage", group: "Calendario", label: "Crear/editar en calendario" },
  { key: "availability.view", group: "Disponibilidad", label: "Ver disponibilidad" },
  { key: "availability.manage", group: "Disponibilidad", label: "Gestionar disponibilidad" },
  { key: "settings.manage", group: "Configuración", label: "Gestionar configuración" },
  { key: "media.manage", group: "Medios", label: "Subir imágenes" },
  { key: "rbac.manage", group: "Seguridad", label: "Gestionar roles y permisos" },
  { key: "audit.view", group: "Seguridad", label: "Ver auditoría" },
  { key: "audit.redact", group: "Seguridad", label: "Redactar datos en auditoría" },
  { key: "report.view", group: "Informes", label: "Ver informes" },
  { key: "report.export", group: "Informes", label: "Exportar informes" },
  { key: "report.financial", group: "Informes", label: "Ver importes e indicadores financieros" },
] as const;

export type PermissionKey = (typeof PERMISSION_CATALOG)[number]["key"];

export const ALL_PERMISSIONS: readonly PermissionKey[] = PERMISSION_CATALOG.map(
  (entry) => entry.key,
);

const PERMISSION_KEYS = new Set<string>(ALL_PERMISSIONS);

export const BUILT_IN_ROLE_NAMES = {
  owner: "Administrador",
  receptionist: "Recepción",
  staff: "Profesional",
  customer: "Cliente",
} as const;

export type BuiltInRole = keyof typeof BUILT_IN_ROLE_NAMES;

export const BUILT_IN_ROLES: readonly BuiltInRole[] = [
  "owner",
  "receptionist",
  "staff",
  "customer",
];

export const STAFF_OTHER_AGENDA_PERMISSIONS = [
  "booking.view_others",
  "calendar.view_others",
] as const satisfies readonly PermissionKey[];

const RECEPTIONIST_PERMISSIONS: readonly PermissionKey[] = [
  "panel.access",
  "service.view",
  "customer.view",
  "customer.create",
  "customer.edit",
  "customer.view_contact",
  "customer.edit_contact",
  "customer.view_history",
  "customer.view_notes",
  "customer.edit_notes",
  "customer.manage_accounts",
  "customer.merge",
  "customer.block_online",
  "customer.review_claim",
  "customer.export",
  "customer.import",
  "customer.edit_custom_fields",
  "staff.view",
  "staff.view_others",
  "staff.view_contact",
  "booking.view",
  "booking.view_all",
  "booking.view_notes",
  "booking.edit_notes",
  "booking.create",
  "booking.manage",
  "booking.change_status",
  "booking.reschedule",
  "notification.view",
  "notification.resend",
  "calendar.view",
  "calendar.view_others",
  "calendar.manage",
  "availability.view",
  "availability.manage",
  "report.view",
  "report.export",
];

const STAFF_PERMISSIONS: readonly PermissionKey[] = [
  "panel.access",
  "service.view",
  "staff.view",
  "staff.view_contact",
  "booking.view",
  "booking.view_notes",
  "booking.change_status",
  "booking.reschedule",
  "calendar.view",
  "availability.view",
  "report.view",
];

export const BUILT_IN_ROLE_PERMISSIONS: Record<
  BuiltInRole,
  readonly PermissionKey[]
> = {
  owner: ALL_PERMISSIONS,
  receptionist: RECEPTIONIST_PERMISSIONS,
  staff: STAFF_PERMISSIONS,
  customer: [],
};

export function isBuiltInRole(value: string | null | undefined): value is BuiltInRole {
  return Boolean(value && (BUILT_IN_ROLES as readonly string[]).includes(value));
}

export function isPermissionKey(value: string | null | undefined): value is PermissionKey {
  return Boolean(value && PERMISSION_KEYS.has(value));
}

export interface PermissionException {
  permission: string;
  effect: PrismaPermissionEffect;
}

export interface AuthorizationInput {
  role: string;
  rolePermissions: readonly string[];
  exceptions?: readonly PermissionException[];
  /** Autorización del negocio para que `staff` vea agendas/citas de otros. */
  allowStaffOtherAgendas?: boolean;
}

/**
 * Evaluador puro. Precedencia: excepción individual `deny` > excepción
 * individual `allow` > permisos del rol (incluido el flag de negocio para
 * `staff`). Cualquier permiso fuera del catálogo se ignora.
 */
export function resolvePermissions(input: AuthorizationInput): Set<string> {
  const permissions = new Set<string>();
  for (const permission of input.rolePermissions) {
    if (isPermissionKey(permission)) permissions.add(permission);
  }
  if (input.role === "staff" && input.allowStaffOtherAgendas) {
    for (const permission of STAFF_OTHER_AGENDA_PERMISSIONS) {
      permissions.add(permission);
    }
  }
  const exceptions = input.exceptions ?? [];
  for (const exception of exceptions) {
    if (exception.effect === "allow" && isPermissionKey(exception.permission)) {
      permissions.add(exception.permission);
    }
  }
  // Deny siempre gana, incluso frente a allow/rol/flag del negocio.
  for (const exception of exceptions) {
    if (exception.effect === "deny") permissions.delete(exception.permission);
  }
  return permissions;
}

export function canPermission(
  input: AuthorizationInput,
  permission: string,
): boolean {
  if (!isPermissionKey(permission)) return false;
  return resolvePermissions(input).has(permission);
}

export function currentUserCan(user: unknown, permission: string): boolean {
  if (!user || typeof user !== "object" || !("permissions" in user)) return false;
  const permissions = (user as { permissions?: unknown }).permissions;
  return Array.isArray(permissions) && permissions.includes(permission);
}

export function currentUserCanAny(
  user: unknown,
  permissions: readonly string[],
): boolean {
  return permissions.some((permission) => currentUserCan(user, permission));
}

export interface LoadedAuthorization {
  userId: string;
  role: string;
  permissions: string[];
  exceptions: PermissionException[];
  allowStaffOtherAgendas: boolean;
}

export async function loadAuthorization(
  db: DbClient,
  userId: string,
  options: { allowStaffOtherAgendas?: boolean } = {},
): Promise<LoadedAuthorization> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!user) throw new PermissionDeniedError("Usuario no encontrado.");
  const [rolePermissions, exceptions, settings] = await Promise.all([
    db.rolePermission.findMany({
      where: { roleKey: user.role },
      select: { permission: true },
    }),
    db.userPermission.findMany({
      where: { userId },
      select: { permission: true, effect: true },
    }),
    options.allowStaffOtherAgendas !== undefined
      ? Promise.resolve(null)
      : db.businessSettings.findUnique({
          where: { id: 1 },
          select: { allowStaffOtherAgendas: true },
        }),
  ]);
  const allowStaffOtherAgendas =
    options.allowStaffOtherAgendas ?? settings?.allowStaffOtherAgendas ?? false;
  // Los roles integrados no se editan: su catálogo base en código es la
  // garantía de que permisos nuevos (p. ej. security.*) llegan al owner sin
  // depender de una semilla histórica incompleta. Las excepciones siguen
  // aplicando deny > allow > rol.
  const rolePermissionKeys = new Set(
    rolePermissions.map((entry) => entry.permission),
  );
  if (isBuiltInRole(user.role)) {
    for (const permission of BUILT_IN_ROLE_PERMISSIONS[user.role]) {
      rolePermissionKeys.add(permission);
    }
  }
  const resolved = resolvePermissions({
    role: user.role,
    rolePermissions: [...rolePermissionKeys],
    exceptions: exceptions.map((entry) => ({
      permission: entry.permission,
      effect: entry.effect,
    })),
    allowStaffOtherAgendas,
  });
  return {
    userId: user.id,
    role: user.role,
    permissions: [...resolved].sort(),
    exceptions: exceptions.map((entry) => ({
      permission: entry.permission,
      effect: entry.effect,
    })),
    allowStaffOtherAgendas,
  };
}

export async function hasUserPermission(
  db: DbClient,
  userId: string,
  permission: string,
  options: { allowStaffOtherAgendas?: boolean } = {},
): Promise<boolean> {
  if (!isPermissionKey(permission)) return false;
  const authorization = await loadAuthorization(db, userId, options);
  return authorization.permissions.includes(permission);
}

export async function requireUserPermission(
  db: DbClient,
  userId: string,
  permission: string,
  options: { allowStaffOtherAgendas?: boolean } = {},
): Promise<LoadedAuthorization> {
  const authorization = await loadAuthorization(db, userId, options);
  if (!isPermissionKey(permission) || !authorization.permissions.includes(permission)) {
    throw new PermissionDeniedError();
  }
  return authorization;
}

export function normalizeRoleKey(value: string): string {
  return value.trim().toLowerCase();
}

export function validateNewRoleKey(key: string): string {
  const normalized = normalizeRoleKey(key);
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(normalized)) {
    throw new RbacError(
      "La clave del rol debe empezar por letra y usar solo minúsculas, números, guion o guion bajo (2-40 caracteres).",
    );
  }
  if (isBuiltInRole(normalized)) {
    throw new RbacError("La clave coincide con un rol integrado.");
  }
  return normalized;
}

export function validatePermissionList(permissions: readonly string[]): PermissionKey[] {
  const unique = [...new Set(permissions)];
  for (const permission of unique) {
    if (!isPermissionKey(permission)) {
      throw new RbacError(`Permiso desconocido: ${permission}.`);
    }
  }
  return unique.sort() as PermissionKey[];
}

async function countOtherRbacManagers(
  tx: Prisma.TransactionClient,
  excludedUserId: string,
): Promise<number> {
  const users = await tx.user.findMany({
    where: { id: { not: excludedUserId } },
    select: { id: true, role: true },
  });
  const [rolePermissions, exceptions, settings] = await Promise.all([
    tx.rolePermission.findMany({
      where: { permission: { in: ["rbac.manage"] } },
      select: { roleKey: true },
    }),
    tx.userPermission.findMany({
      where: { permission: "rbac.manage" },
      select: { userId: true, effect: true },
    }),
    tx.businessSettings.findUnique({
      where: { id: 1 },
      select: { allowStaffOtherAgendas: true },
    }),
  ]);
  const roleKeys = new Set(rolePermissions.map((entry) => entry.roleKey));
  let managers = 0;
  for (const user of users) {
    const rolePermissionSet = new Set<string>(
      isBuiltInRole(user.role) ? BUILT_IN_ROLE_PERMISSIONS[user.role] : [],
    );
    if (roleKeys.has(user.role)) rolePermissionSet.add("rbac.manage");
    const allowed = resolvePermissions({
      role: user.role,
      rolePermissions: [...rolePermissionSet],
      exceptions: exceptions
        .filter((entry) => entry.userId === user.id)
        .map((entry) => ({ permission: "rbac.manage", effect: entry.effect })),
      allowStaffOtherAgendas: settings?.allowStaffOtherAgendas ?? false,
    });
    if (allowed.has("rbac.manage")) managers += 1;
  }
  return managers;
}

// Todas las mutaciones RBAC deben tomar el mismo lock antes de leer permisos
// o modificar usuarios; el lock se libera al terminar la transacción.
export async function lockRbacMutation(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1111708242, 1)`;
}

export async function assertRbacManagersRemain(tx: Prisma.TransactionClient): Promise<void> {
  if ((await countOtherRbacManagers(tx, "")) === 0) {
    throw new RbacError("Debe quedar al menos un usuario con permiso para gestionar roles y permisos.");
  }
  if ((await tx.user.count({ where: { role: "owner" } })) === 0) {
    throw new RbacError("Debe existir al menos un administrador.");
  }
  const settings = await tx.businessSettings.findUnique({
    where: { id: 1 },
    select: { requireMfa: true },
  });
  const owners = await tx.user.findMany({
    where: {
      role: "owner",
      emailVerified: true,
      accounts: {
        some: { providerId: "credential", password: { not: null, notIn: [""] } },
      },
      ...(settings?.requireMfa
        ? { twoFactorEnabled: true, twoFactor: { some: { verified: true, secret: { not: "" } } } }
        : {}),
    },
    select: { id: true },
  });
  for (const owner of owners) {
    const authorization = await loadAuthorization(tx, owner.id);
    if (
      authorization.permissions.includes("panel.access") &&
      authorization.permissions.includes("rbac.manage")
    ) return;
  }
  throw new RbacError(
    "Debe quedar un propietario verificado con contraseña, acceso al panel y gestión RBAC, y TOTP activo si la política lo exige. Recupera el acceso por el procedimiento autorizado antes de continuar.",
  );
}

async function authorizeRbacMutation(
  tx: Prisma.TransactionClient,
  input: { actorUserId: string; headers?: Headers; now?: Date },
): Promise<LoadedAuthorization> {
  await lockRbacMutation(tx);
  const authorization = await requireUserPermission(tx, input.actorUserId, "rbac.manage");
  const { assertSecurityPolicyChangeAllowed } = await import("../lib/auth-security");
  await assertSecurityPolicyChangeAllowed(
    { id: authorization.userId, role: authorization.role }, input.headers, input.now,
  );
  return authorization;
}

async function assertNotLastRbacManager(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const before = await loadAuthorization(tx, userId);
  if (!before.permissions.includes("rbac.manage")) return;
  if ((await countOtherRbacManagers(tx, userId)) === 0) {
    throw new RbacError("Debe quedar al menos un usuario con permiso para gestionar roles y permisos.");
  }
}

async function revokeSessionsForRbac(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    actor: AuditActorInput;
    reason: string;
    scope: "role_change" | "permission_exception" | "role_permissions";
    now?: Date;
  },
): Promise<number> {
  const now = input.now ?? new Date();
  const deleted = await tx.session.deleteMany({
    where: { userId: input.userId },
  });
  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
    entityType: "User",
    entityId: input.userId,
    actor: input.actor,
    reason: input.reason,
    newValues: {
      sessionCount: deleted.count,
      scope: input.scope,
      revokedAt: now.toISOString(),
    },
    customerVisible: false,
    createdAt: now,
  });
  return deleted.count;
}

async function writeRbacSecurityAlert(
  tx: Prisma.TransactionClient,
  input: {
    actor: AuditActorInput;
    entityType: string;
    entityId: string;
    reason: string;
    newValues?: Record<string, unknown>;
    now?: Date;
  },
): Promise<void> {
  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.securityAlert,
    entityType: input.entityType,
    entityId: input.entityId,
    actor: input.actor,
    reason: input.reason,
    newValues: input.newValues ?? null,
    customerVisible: false,
    createdAt: input.now ?? new Date(),
  });
}

export async function createCustomRole(input: {
  key: string;
  name: string;
  description?: string | null;
  permissions: readonly string[];
  actorUserId: string;
  headers?: Headers;
  now?: Date;
}): Promise<void> {
  const key = validateNewRoleKey(input.key);
  const name = input.name.trim();
  if (!name) throw new RbacError("Indica un nombre para el rol.");
  const permissions = validatePermissionList(input.permissions);
  await prisma.$transaction(async (tx) => {
    const authorization = await authorizeRbacMutation(tx, input);
    if (await tx.role.findUnique({ where: { key }, select: { key: true } })) {
      throw new RbacError("Ya existe un rol con esa clave.");
    }
    await tx.role.create({
      data: {
        key,
        name: name.slice(0, 80),
        description: input.description?.trim().slice(0, 500) || null,
        builtIn: false,
        permissions: {
          create: permissions.map((permission) => ({ permission })),
        },
      },
    });
    await assertRbacManagersRemain(tx);
    const actor = await resolveAuditActor(tx, { actorUserId: input.actorUserId, actorRole: authorization.role, channel: "panel" });
    await writeAuditEvent(tx, { eventType: AUDIT_EVENT_TYPES.rbacRoleUpdated, entityType: "Role", entityId: key, actor, reason: "Rol personalizado creado", newValues: { permissions }, customerVisible: false });
  });
}

export async function updateCustomRolePermissions(input: {
  roleKey: string;
  permissions: readonly string[];
  actorUserId: string;
  headers?: Headers;
  now?: Date;
}): Promise<void> {
  const permissions = validatePermissionList(input.permissions);
  await prisma.$transaction(async (tx) => {
    const authorization = await authorizeRbacMutation(tx, input);
    const role = await tx.role.findUnique({
      where: { key: input.roleKey },
      select: { key: true, builtIn: true },
    });
    if (!role) throw new RbacError("Rol no encontrado.");
    if (role.builtIn) throw new RbacError("Los roles integrados no se modifican.");
    const previousPermissions = (
      await tx.rolePermission.findMany({
        where: { roleKey: role.key },
        select: { permission: true },
        orderBy: { permission: "asc" },
      })
    ).map((entry) => entry.permission);
    if (authorization.role === role.key && permissions.some((permission) => !authorization.permissions.includes(permission))) {
      throw new RbacError("No puedes ampliar tus propios permisos.");
    }
    await tx.rolePermission.deleteMany({ where: { roleKey: role.key } });
    if (permissions.length > 0) {
      await tx.rolePermission.createMany({
        data: permissions.map((permission) => ({
          roleKey: role.key,
          permission,
        })),
      });
    }
    await assertRbacManagersRemain(tx);
    const actor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      actorRole: authorization.role,
      channel: "panel",
    });
    const affectedUsers = await tx.user.findMany({
      where: { role: role.key },
      select: { id: true },
    });
    let revokedSessions = 0;
    for (const user of affectedUsers) {
      revokedSessions += await revokeSessionsForRbac(tx, {
        userId: user.id,
        actor,
        reason: `Permisos del rol ${role.key} actualizados`,
        scope: "role_permissions",
      });
    }
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.rbacRoleUpdated,
      entityType: "Role",
      entityId: role.key,
      actor,
      reason: "Permisos de rol personalizado actualizados",
      oldValues: { permissions: previousPermissions },
      newValues: { permissions: [...permissions], sessionCount: revokedSessions },
      customerVisible: false,
    });
    await writeRbacSecurityAlert(tx, {
      actor,
      entityType: "Role",
      entityId: role.key,
      reason: "Cambio de permisos de rol",
      newValues: {
        permissions: [...permissions],
        sessionCount: revokedSessions,
      },
    });
  });
}

export async function deleteCustomRole(input: {
  roleKey: string;
  actorUserId: string;
  headers?: Headers;
  now?: Date;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const authorization = await authorizeRbacMutation(tx, input);
    const role = await tx.role.findUnique({
      where: { key: input.roleKey },
      select: { key: true, builtIn: true },
    });
    if (!role) throw new RbacError("Rol no encontrado.");
    if (role.builtIn) throw new RbacError("Los roles integrados no se eliminan.");
    const assigned = await tx.user.count({ where: { role: role.key } });
    if (assigned > 0) {
      throw new RbacError("El rol tiene usuarios asignados; reasígnalos antes de eliminarlo.");
    }
    await tx.role.delete({ where: { key: role.key } });
    await assertRbacManagersRemain(tx);
    const actor = await resolveAuditActor(tx, { actorUserId: input.actorUserId, actorRole: authorization.role, channel: "panel" });
    await writeAuditEvent(tx, { eventType: AUDIT_EVENT_TYPES.rbacRoleUpdated, entityType: "Role", entityId: role.key, actor, reason: "Rol personalizado eliminado", customerVisible: false });
  });
}

async function assertRoleChangeControls(input: {
  authorization: LoadedAuthorization;
  previousRole: string | null;
  nextRole: string | null;
  targetUserId?: string | null;
  headers?: Headers;
  now?: Date;
}): Promise<void> {
  const { authorization } = input;
  const actorIsOwner = authorization.role === "owner";
  const touchesOwner =
    input.previousRole === "owner" || input.nextRole === "owner";
  if (touchesOwner && !actorIsOwner) {
    throw new RbacError(
      "Solo un administrador propietario puede conceder o modificar el acceso de administrador.",
    );
  }
  if (
    input.targetUserId &&
    input.targetUserId === authorization.userId &&
    input.previousRole !== input.nextRole
  ) {
    throw new RbacError("No puedes cambiar tu propio rol.");
  }
  const { assertSecurityPolicyChangeAllowed } = await import("../lib/auth-security");
  await assertSecurityPolicyChangeAllowed(
    { id: authorization.userId, role: authorization.role },
    input.headers,
    input.now,
  );
}

/**
 * Autoridad única para cambios de rol de usuario: exige `rbac.manage`,
 * impide que un no-owner conceda/modifique owner o se cambie el rol a sí
 * mismo, y exige MFA/step-up fresco. Para cambios sobre un usuario existente
 * usar `assignUserRole`/`assignUserRoleInTransaction`; esta función cubre las
 * operaciones de alta/retirada de acceso desde el adaptador.
 */
export async function assertRoleChangeAllowed(
  db: DbClient,
  input: {
    actorUserId: string;
    previousRole?: string | null;
    nextRole?: string | null;
    targetUserId?: string | null;
    headers?: Headers;
    now?: Date;
  },
): Promise<LoadedAuthorization> {
  const authorization = await requireUserPermission(db, input.actorUserId, "rbac.manage");
  await assertRoleChangeControls({
    authorization,
    previousRole: input.previousRole ?? null,
    nextRole: input.nextRole ?? null,
    targetUserId: input.targetUserId ?? null,
    headers: input.headers,
    now: input.now,
  });
  return authorization;
}

export interface AssignUserRoleInput {
  userId: string;
  roleKey: string;
  actorUserId: string;
  reason?: string | null;
  headers?: Headers;
  now?: Date;
}

export async function assignUserRoleInTransaction(
  tx: Prisma.TransactionClient,
  input: AssignUserRoleInput,
): Promise<void> {
  const roleKey = normalizeRoleKey(input.roleKey);
  const authorization = await authorizeRbacMutation(tx, input);
  const [user, role] = await Promise.all([
    tx.user.findUnique({
      where: { id: input.userId },
      select: { id: true, role: true },
    }),
    tx.role.findUnique({ where: { key: roleKey }, select: { key: true } }),
  ]);
  if (!user) throw new RbacError("Usuario no encontrado.");
  if (!role) throw new RbacError("Rol no encontrado.");
  if (user.role === roleKey) return;
  await assertRoleChangeControls({
    authorization,
    previousRole: user.role,
    nextRole: roleKey,
    targetUserId: user.id,
    headers: input.headers,
    now: input.now,
  });
  if (user.role === "owner" && roleKey !== "owner") {
    const otherOwners = await tx.user.count({
      where: { role: "owner", id: { not: user.id } },
    });
    if (otherOwners === 0) {
      throw new RbacError("Debe existir al menos un administrador.");
    }
  }
  await tx.user.update({
    where: { id: user.id },
    data: { role: roleKey },
  });
  await assertRbacManagersRemain(tx);
  // Staff.panelRole es un espejo de presentación, nunca la fuente de autorización.
  await tx.staff.updateMany({
    where: { userId: user.id },
    data: { panelRole: roleKey === "customer" ? null : roleKey },
  });
  const actor = await resolveAuditActor(tx, {
    actorUserId: input.actorUserId,
    actorRole: authorization.role,
    channel: "panel",
  });
  const reason = input.reason?.trim() || "Rol de usuario actualizado";
  const revokedSessions = await revokeSessionsForRbac(tx, {
    userId: user.id,
    actor,
    reason,
    scope: "role_change",
    now: input.now,
  });
  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.rbacUserRoleChanged,
    entityType: "User",
    entityId: user.id,
    actor,
    reason,
    oldValues: { role: user.role },
    newValues: { role: roleKey, sessionCount: revokedSessions },
    customerVisible: false,
  });
  await writeRbacSecurityAlert(tx, {
    actor,
    entityType: "User",
    entityId: user.id,
    reason: "Cambio de rol de usuario",
    newValues: {
      role: roleKey,
      previousRole: user.role,
      sessionCount: revokedSessions,
    },
    now: input.now,
  });
}

export async function assignUserRole(input: AssignUserRoleInput): Promise<void> {
  await prisma.$transaction((tx) => assignUserRoleInTransaction(tx, input));
}

export async function setUserPermissionException(input: {
  userId: string;
  permission: string;
  effect: PrismaPermissionEffect;
  reason?: string | null;
  actorUserId: string;
  headers?: Headers;
  now?: Date;
}): Promise<void> {
  if (!isPermissionKey(input.permission)) {
    throw new RbacError("Permiso desconocido.");
  }
  if (input.effect !== "allow" && input.effect !== "deny") {
    throw new RbacError("Efecto no válido.");
  }
  await prisma.$transaction(async (tx) => {
    const authorization = await authorizeRbacMutation(tx, input);
    if (input.userId === input.actorUserId && input.effect === "allow" && !authorization.permissions.includes(input.permission)) {
      throw new RbacError("No puedes ampliar tus propios permisos.");
    }
    const [user, previous] = await Promise.all([
      tx.user.findUnique({
        where: { id: input.userId },
        select: { id: true },
      }),
      tx.userPermission.findUnique({
        where: {
          userId_permission: {
            userId: input.userId,
            permission: input.permission,
          },
        },
        select: { effect: true, reason: true },
      }),
    ]);
    if (!user) throw new RbacError("Usuario no encontrado.");
    if (input.effect === "deny" && input.permission === "rbac.manage") {
      await assertNotLastRbacManager(tx, user.id);
    }
    await tx.userPermission.upsert({
      where: {
        userId_permission: {
          userId: user.id,
          permission: input.permission,
        },
      },
      create: {
        userId: user.id,
        permission: input.permission,
        effect: input.effect,
        reason: input.reason?.trim().slice(0, 500) || null,
      },
      update: {
        effect: input.effect,
        reason: input.reason?.trim().slice(0, 500) || null,
      },
    });
    await assertRbacManagersRemain(tx);
    const actor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      actorRole: authorization.role,
      channel: "panel",
    });
    const revokedSessions = await revokeSessionsForRbac(tx, {
      userId: user.id,
      actor,
      reason: `Excepción de permiso ${input.permission} actualizada`,
      scope: "permission_exception",
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.rbacUserPermissionChanged,
      entityType: "User",
      entityId: user.id,
      actor,
      reason: input.reason?.trim() || "Excepción individual de permiso actualizada",
      oldValues: previous
        ? { permission: input.permission, effect: previous.effect }
        : null,
      newValues: {
        permission: input.permission,
        effect: input.effect,
        sessionCount: revokedSessions,
      },
      customerVisible: false,
    });
    await writeRbacSecurityAlert(tx, {
      actor,
      entityType: "User",
      entityId: user.id,
      reason: "Excepción individual de permiso modificada",
      newValues: {
        permission: input.permission,
        effect: input.effect,
        sessionCount: revokedSessions,
      },
    });
  });
}

export async function removeUserPermissionException(input: {
  userId: string;
  permission: string;
  actorUserId: string;
  headers?: Headers;
  now?: Date;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const authorization = await authorizeRbacMutation(tx, input);
    const previous = await tx.userPermission.findUnique({
      where: {
        userId_permission: {
          userId: input.userId,
          permission: input.permission,
        },
      },
      select: { effect: true },
    });
    if (input.userId === input.actorUserId && previous?.effect === "deny") {
      throw new RbacError("No puedes eliminar tus propias restricciones.");
    }
    const deleted = await tx.userPermission.deleteMany({
      where: { userId: input.userId, permission: input.permission },
    });
    if (deleted.count === 0) return;
    await assertRbacManagersRemain(tx);
    const actor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      actorRole: authorization.role,
      channel: "panel",
    });
    const revokedSessions = await revokeSessionsForRbac(tx, {
      userId: input.userId,
      actor,
      reason: `Excepción de permiso ${input.permission} eliminada`,
      scope: "permission_exception",
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.rbacUserPermissionChanged,
      entityType: "User",
      entityId: input.userId,
      actor,
      reason: "Excepción individual de permiso eliminada",
      oldValues: previous
        ? { permission: input.permission, effect: previous.effect }
        : null,
      newValues: { permission: input.permission, sessionCount: revokedSessions },
      customerVisible: false,
    });
    await writeRbacSecurityAlert(tx, {
      actor,
      entityType: "User",
      entityId: input.userId,
      reason: "Excepción individual de permiso eliminada",
      newValues: { permission: input.permission, sessionCount: revokedSessions },
    });
  });
}
