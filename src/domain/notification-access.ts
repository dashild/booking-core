import type { Prisma, PrismaClient } from "@prisma/client";

import { loadAuthorization, PermissionDeniedError } from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

/**
 * Comprobación de permisos de notificaciones. Mantiene el RBAC de BD y además
 * reconoce al rol integrado `owner` como administrador de notificaciones
 * aunque la fila de permiso no estuviera sembrada por una migración previa
 * (salvo denegación individual explícita).
 */
export async function hasNotificationPermission(
  db: DbClient,
  userId: string,
  permission: string,
): Promise<boolean> {
  const authorization = await loadAuthorization(db, userId);
  if (authorization.permissions.includes(permission)) return true;
  if (authorization.role !== "owner") return false;
  return !authorization.exceptions.some(
    (exception) =>
      exception.permission === permission && exception.effect === "deny",
  );
}

export async function requireNotificationPermission(
  db: DbClient,
  userId: string,
  permission: string,
) {
  const authorization = await loadAuthorization(db, userId);
  const allowed =
    authorization.permissions.includes(permission) ||
    (authorization.role === "owner" &&
      !authorization.exceptions.some(
        (exception) =>
          exception.permission === permission && exception.effect === "deny",
      ));
  if (!allowed) {
    throw new PermissionDeniedError(
      "No tienes permiso para gestionar notificaciones.",
    );
  }
  return authorization;
}

export async function requireAnyNotificationPermission(
  db: DbClient,
  userId: string,
  permissions: readonly string[],
) {
  const authorization = await loadAuthorization(db, userId);
  for (const permission of permissions) {
    if (
      authorization.permissions.includes(permission) ||
      (authorization.role === "owner" &&
        !authorization.exceptions.some(
          (exception) =>
            exception.permission === permission && exception.effect === "deny",
        ))
    ) {
      return authorization;
    }
  }
  throw new PermissionDeniedError(
    "No tienes permiso para ver notificaciones.",
  );
}
