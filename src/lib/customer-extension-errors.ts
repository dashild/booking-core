import { CustomerExtensionError } from "../domain/customer-extensions";
import { PermissionDeniedError } from "../domain/rbac";
import type { CustomerExtensionActionState } from "./customer-extension-action-types";

/**
 * Convierte errores de dominio/permisos en estado de acción con mensaje ES.
 * Nunca registra datos del formulario ni mensajes que puedan contener PII:
 * solo el nombre del error y un código técnico acotado.
 */
export function toCustomerActionError(
  error: unknown,
  fallback: string,
): CustomerExtensionActionState {
  if (
    error instanceof CustomerExtensionError ||
    error instanceof PermissionDeniedError
  ) {
    return { status: "error", message: error.message };
  }
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string" &&
    /^[A-Za-z0-9_]{1,40}$/.test((error as { code: string }).code)
      ? (error as { code: string }).code
      : undefined;
  console.error("customer-extensions-action-failed", {
    errorName: error instanceof Error ? error.name : "unknown",
    ...(code ? { errorCode: code } : {}),
  });
  return { status: "error", message: fallback };
}

export function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function formBoolean(formData: FormData, key: string): boolean {
  const value = formData.get(key);
  return value === "on" || value === "true" || value === "1";
}
