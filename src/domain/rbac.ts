import type {
  PermissionEffect as PrismaPermissionEffect,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";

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
  const resolved = resolvePermissions({
    role: user.role,
    rolePermissions: rolePermissions.map((entry) => entry.permission),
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
    const allowed = resolvePermissions({
      role: user.role,
      rolePermissions: roleKeys.has(user.role) ? ["rbac.manage"] : [],
      exceptions: exceptions
        .filter((entry) => entry.userId === user.id)
        .map((entry) => ({ permission: "rbac.manage", effect: entry.effect })),
      allowStaffOtherAgendas: settings?.allowStaffOtherAgendas ?? false,
    });
    if (allowed.has("rbac.manage")) managers += 1;
  }
  return managers;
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

export async function createCustomRole(input: {
  key: string;
  name: string;
  description?: string | null;
  permissions: readonly string[];
  actorUserId: string;
}): Promise<void> {
  const key = validateNewRoleKey(input.key);
  const name = input.name.trim();
  if (!name) throw new RbacError("Indica un nombre para el rol.");
  const permissions = validatePermissionList(input.permissions);
  await prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "rbac.manage");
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
  });
}

export async function updateCustomRolePermissions(input: {
  roleKey: string;
  permissions: readonly string[];
  actorUserId: string;
}): Promise<void> {
  const permissions = validatePermissionList(input.permissions);
  await prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "rbac.manage");
    const role = await tx.role.findUnique({
      where: { key: input.roleKey },
      select: { key: true, builtIn: true },
    });
    if (!role) throw new RbacError("Rol no encontrado.");
    if (role.builtIn) throw new RbacError("Los roles integrados no se modifican.");
    const hadRbacManage = Boolean(
      await tx.rolePermission.findUnique({
        where: {
          roleKey_permission: { roleKey: role.key, permission: "rbac.manage" },
        },
        select: { permission: true },
      }),
    );
    if (hadRbacManage && !permissions.includes("rbac.manage")) {
      const users = await tx.user.findMany({
        where: { role: role.key },
        select: { id: true },
      });
      for (const user of users) {
        if ((await countOtherRbacManagers(tx, user.id)) === 0) {
          throw new RbacError(
            "Debe quedar al menos un usuario con permiso para gestionar roles y permisos.",
          );
        }
      }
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
  });
}

export async function deleteCustomRole(input: {
  roleKey: string;
  actorUserId: string;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "rbac.manage");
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
  });
}

export async function assignUserRole(input: {
  userId: string;
  roleKey: string;
  actorUserId: string;
}): Promise<void> {
  const roleKey = normalizeRoleKey(input.roleKey);
  await prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "rbac.manage");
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
    await assertNotLastRbacManager(tx, user.id);
    await tx.user.update({
      where: { id: user.id },
      data: { role: roleKey },
    });
    // Staff.panelRole es un espejo de presentación, nunca la fuente de autorización.
    await tx.staff.updateMany({
      where: { userId: user.id },
      data: { panelRole: roleKey === "customer" ? null : roleKey },
    });
  });
}

export async function setUserPermissionException(input: {
  userId: string;
  permission: string;
  effect: PrismaPermissionEffect;
  reason?: string | null;
  actorUserId: string;
}): Promise<void> {
  if (!isPermissionKey(input.permission)) {
    throw new RbacError("Permiso desconocido.");
  }
  if (input.effect !== "allow" && input.effect !== "deny") {
    throw new RbacError("Efecto no válido.");
  }
  await prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "rbac.manage");
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { id: true },
    });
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
  });
}

export async function removeUserPermissionException(input: {
  userId: string;
  permission: string;
  actorUserId: string;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "rbac.manage");
    await tx.userPermission.deleteMany({
      where: { userId: input.userId, permission: input.permission },
    });
  });
}
