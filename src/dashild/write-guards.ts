import { currentUserCan } from "../domain/rbac";

/**
 * Modelos cuyo estado solo puede cambiar mediante casos de uso de dominio.
 * Lista explícita y fail-closed: incluye los modelos fundacionales previstos
 * (aunque aún no existan en el esquema) para que no puedan exponerse por error
 * a través del CRUD/CSV genérico de Dashild.
 */
export const DOMAIN_ONLY_MODELS: ReadonlySet<string> = new Set([
  "Booking",
  "BookingItem",
  "Allocation",
  "Hold",
  "GroupSession",
  "GroupSessionEnrollment",
  "Enrollment",
  "Seat",
  "Series",
  "ScheduleRule",
  "ScheduleSeason",
  "ScheduleException",
  "StaffService",
  "StaffServiceVariant",
  "ServiceVariant",
  "Pack",
  "PackItem",
  "Resource",
  "ResourceGroup",
  "ServiceResourceRequirement",
  "Waitlist",
  "WaitlistEntry",
  "NotificationMessage",
  "User",
  "TwoFactor",
  "twoFactor",
  "RecoveryCode",
  "Passkey",
  "passkey",
  "CustomFieldDefinition",
  "CustomerCustomFieldValue",
  "ConsentDefinition",
  "CustomerConsent",
  "CustomerPreference",
  "BookingBeneficiary",
  "CustomerContactVerification",
  "PrivacyRequest",
  "PrivacyRequestEvent",
  "AnonymizationRecord",
  "RetentionPolicy",
  "RetentionRun",
  "NotificationTemplate",
  "NotificationTemplateVersion",
  "NotificationReminderRule",
  "NotificationPreference",
  "InternalNotification",
  "CsvImportJob",
  "CsvImportRow",
  "CsvExportToken",
]);

export const GENERIC_WRITE_FIELDS: Readonly<Record<string, ReadonlySet<string>>> = {
  Customer: new Set([
    "firstName",
    "lastName",
    "phone",
    "email",
    "internalNotes",
    "active",
  ]),
  Staff: new Set([
    "firstName",
    "lastName",
    "photoUrl",
    "phone",
    "email",
    "panelRole",
    "specialty",
    "bio",
    "color",
    "active",
    "publiclyBookable",
    "displayOrder",
    "services",
  ]),
  Service: new Set([
    "name",
    "slug",
    "description",
    "priceCents",
    "durationMinutes",
    "bufferMinutes",
    "imageUrl",
    "color",
    "active",
    "displayOrder",
  ]),
};

/**
 * Únicas relaciones editables por el adaptador genérico, con el permiso de
 * dominio que deben exigir. Todo lo demás (user, relaciones de Booking o
 * cualquier relación de modelos de dominio) falla cerrado.
 */
export const RELATION_WRITE_ALLOWLIST: ReadonlyMap<string, string> = new Map([
  ["Staff:services", "staff.manage"],
]);

export type GenericWriteGuardResult =
  | { ok: true }
  | { ok: false; message?: string; fieldErrors?: Record<string, string[]> };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export function validateGenericWrite(input: {
  model: string;
  values: Record<string, unknown>;
}): GenericWriteGuardResult {
  if (DOMAIN_ONLY_MODELS.has(input.model)) {
    return {
      ok: false,
      message:
        "Este recurso solo se modifica mediante casos de uso de dominio; el CRUD genérico está deshabilitado.",
    };
  }
  const allowed = GENERIC_WRITE_FIELDS[input.model];
  if (!allowed) {
    return {
      ok: false,
      message: "La escritura genérica no está permitida para este recurso.",
    };
  }
  const fieldErrors: Record<string, string[]> = {};
  for (const [field, value] of Object.entries(input.values)) {
    // El formulario de Personal envía la relación de solo lectura `user`
    // vacía; la cuenta vinculada la gestiona el hook de dominio. Cualquier
    // valor no vacío se rechaza para impedir asociar cuentas ajenas.
    if (
      input.model === "Staff" &&
      field === "user" &&
      (value === null || value === undefined || value === "")
    ) {
      continue;
    }
    if (!allowed.has(field)) {
      fieldErrors[field] = ["Campo no permitido en la edición genérica."];
      continue;
    }
    if (field === "services") {
      if (
        value !== null &&
        value !== undefined &&
        (!Array.isArray(value) ||
          value.some((entry) => typeof entry !== "string"))
      ) {
        fieldErrors[field] = ["La relación de servicios debe ser una lista de ids."];
      }
      continue;
    }
    // Rechaza nested writes/objetos relacionales: solo escalares simples.
    if (isPlainObject(value) || Array.isArray(value)) {
      fieldErrors[field] = ["No se permiten escrituras anidadas en el CRUD genérico."];
    }
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }
  return { ok: true };
}

export function guardGenericSave(input: {
  model: string;
  values: Record<string, unknown>;
  user: unknown;
}): GenericWriteGuardResult {
  const validation = validateGenericWrite({
    model: input.model,
    values: input.values,
  });
  if (!validation.ok) return validation;
  // Defensa adicional en el adaptador: aunque la política se relaje por error,
  // nunca se permite saltar los permisos de escritura del dominio.
  const resourcePermission: Record<string, string> = {
    Customer: "customer.edit",
    Staff: "staff.manage",
    Service: "service.manage",
  };
  const required = resourcePermission[input.model];
  if (required && !currentUserCan(input.user, required)) {
    return {
      ok: false,
      message: "No tienes permiso para modificar este recurso.",
    };
  }
  return { ok: true };
}

export function guardRelationWrite(input: {
  model: string;
  relation: string;
  user: unknown;
}): GenericWriteGuardResult {
  if (DOMAIN_ONLY_MODELS.has(input.model)) {
    return {
      ok: false,
      message:
        "Las relaciones de este recurso solo se modifican mediante casos de uso de dominio.",
    };
  }
  const required = RELATION_WRITE_ALLOWLIST.get(`${input.model}:${input.relation}`);
  if (!required) {
    return {
      ok: false,
      message: "Relación no permitida en la edición genérica.",
    };
  }
  if (!currentUserCan(input.user, required)) {
    return { ok: false, message: "No tienes permiso para modificar esta relación." };
  }
  return { ok: true };
}

export function genericImportDenied(): { ok: false; message: string } {
  return {
    ok: false,
    message:
      "La importación CSV genérica está deshabilitada; los datos deben entrar por los casos de uso de dominio.",
  };
}

export function genericExportDenied(): { ok: false; message: string } {
  return {
    ok: false,
    message:
      "La exportación CSV genérica está deshabilitada hasta usar el flujo seguro de exportación.",
  };
}

export function genericDeleteDenied(): { ok: false; message: string } {
  return {
    ok: false,
    message:
      "El borrado genérico está deshabilitado; usa el caso de uso de dominio correspondiente.",
  };
}
