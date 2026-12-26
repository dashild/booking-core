import type { PrivacyRequestStatus, PrivacyRequestType } from "@prisma/client";

import type { PrivacyRectificationChanges } from "../domain/privacy";

export const PRIVACY_REQUEST_TYPE_VALUES: readonly PrivacyRequestType[] = [
  "export",
  "rectification",
  "erasure",
  "anonymization",
  "access",
  "portability",
];

export function isPrivacyRequestType(
  value: unknown,
): value is PrivacyRequestType {
  return (
    typeof value === "string" &&
    (PRIVACY_REQUEST_TYPE_VALUES as readonly string[]).includes(value)
  );
}

export function normalizePrivacyRequestType(
  value: unknown,
): PrivacyRequestType | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return isPrivacyRequestType(trimmed) ? trimmed : null;
}

/**
 * Devuelve solo la ruta relativa de descarga; el token en claro nunca se
 * registra ni se persiste (solo existe en el enlace temporal mostrado).
 */
export function privacyExportDownloadPath(token: string): string {
  return `/api/privacy-export/${encodeURIComponent(token)}`;
}

export interface PrivacyRectificationFormInput {
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  email?: string | null;
  locale?: string | null;
  clearEmail?: boolean;
  clearLocale?: boolean;
}

/**
 * Construye los cambios de rectificación a partir de un formulario:
 * - nombre/apellidos/teléfono solo se envían si tienen contenido;
 * - email/locale se envían si se escriben o si se marca la casilla de vaciar.
 */
export function parsePrivacyRectificationForm(
  input: PrivacyRectificationFormInput,
): PrivacyRectificationChanges {
  const changes: PrivacyRectificationChanges = {};
  const firstName = input.firstName?.trim();
  if (firstName) changes.firstName = input.firstName ?? firstName;
  const lastName = input.lastName?.trim();
  if (lastName) changes.lastName = input.lastName ?? lastName;
  const phone = input.phone?.trim();
  if (phone) changes.phone = phone;
  if (input.clearEmail) {
    changes.email = null;
  } else if (input.email?.trim()) {
    changes.email = input.email;
  }
  if (input.clearLocale) {
    changes.locale = null;
  } else if (input.locale?.trim()) {
    changes.locale = input.locale;
  }
  return changes;
}

export function hasRectificationChanges(
  changes: PrivacyRectificationChanges,
): boolean {
  return Object.keys(changes).length > 0;
}

export const RETENTION_SCOPE_OPTIONS = [
  { value: "notification_message", label: "Mensajes de notificación" },
  { value: "internal_notification", label: "Notificaciones internas" },
  { value: "privacy_request", label: "Solicitudes de privacidad" },
  { value: "csv_import_job", label: "Lotes de importación CSV" },
] as const;

export const PRIVACY_REQUEST_TYPE_LABELS: Record<PrivacyRequestType, string> = {
  export: "Exportación",
  rectification: "Rectificación",
  erasure: "Supresión",
  anonymization: "Anonimización",
  access: "Acceso",
  portability: "Portabilidad",
};

export const PRIVACY_REQUEST_STATUS_LABELS: Record<
  PrivacyRequestStatus,
  string
> = {
  pending: "Pendiente",
  review: "En revisión",
  approved: "Aprobada",
  rejected: "Rechazada",
  executing: "En ejecución",
  completed: "Completada",
  cancelled: "Cancelada",
};

export function privacyRequestTypeLabel(value: string): string {
  return isPrivacyRequestType(value)
    ? PRIVACY_REQUEST_TYPE_LABELS[value]
    : value;
}

export function privacyRequestStatusLabel(value: string): string {
  return value in PRIVACY_REQUEST_STATUS_LABELS
    ? PRIVACY_REQUEST_STATUS_LABELS[value as PrivacyRequestStatus]
    : value;
}
