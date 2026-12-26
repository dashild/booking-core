import {
  CustomerExtensionError,
  recordCustomerConsent,
  updateCustomerPreferences,
} from "../domain/customer-extensions";
import type { CustomerExtensionActionState } from "./customer-extension-action-types";
import {
  formBoolean,
  formString,
  toCustomerActionError,
} from "./customer-extension-errors";
import { prisma } from "./prisma";

/**
 * Resuelve la ficha del cliente autenticado a partir del usuario de sesión.
 * El `customerId` nunca se acepta del formulario: solo puede operarse sobre la
 * ficha vinculada a `userId`.
 */
async function resolveCustomerSelf(actorUserId: string) {
  const user = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { id: true, role: true, emailVerified: true },
  });
  if (!user || user.role !== "customer" || !user.emailVerified) {
    throw new CustomerExtensionError(
      "Tu sesión ha caducado. Vuelve a iniciar sesión.",
      "forbidden",
    );
  }
  const customer = await prisma.customer.findUnique({
    where: { userId: user.id },
    select: { id: true },
  });
  if (!customer) {
    throw new CustomerExtensionError(
      "Tu cuenta todavía no tiene perfil de cliente. Complétalo antes de continuar.",
      "not_found",
    );
  }
  return {
    customerId: customer.id,
    actor: {
      type: "customer" as const,
      userId: user.id,
      customerId: customer.id,
      channel: "web",
    },
  };
}

export async function updateMyPreferencesFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    const { customerId, actor } = await resolveCustomerSelf(actorUserId);
    const localeRaw = formString(formData, "locale");
    const updated = await updateCustomerPreferences({
      actor,
      customerId,
      locale: localeRaw === "" ? null : localeRaw,
      channelEmail: formBoolean(formData, "channelEmail"),
      channelInApp: formBoolean(formData, "channelInApp"),
      remindersEnabled: formBoolean(formData, "remindersEnabled"),
      securityAlerts: formBoolean(formData, "securityAlerts"),
    });
    return {
      status: "success",
      message: `Preferencias guardadas (idioma: ${updated.locale ?? "sin definir"}).`,
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudieron guardar tus preferencias.",
    );
  }
}

export async function recordMyConsentFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    const { customerId, actor } = await resolveCustomerSelf(actorUserId);
    const slug = formString(formData, "slug").toLowerCase();
    if (!slug) {
      throw new CustomerExtensionError(
        "El consentimiento no es válido.",
        "invalid",
      );
    }
    const definition = await prisma.consentDefinition.findUnique({
      where: { slug },
      select: { id: true, version: true, active: true },
    });
    if (!definition || !definition.active) {
      throw new CustomerExtensionError(
        "El consentimiento no existe o no está activo.",
        "not_found",
      );
    }
    const submittedVersion = formString(formData, "version");
    if (submittedVersion && submittedVersion !== definition.version) {
      throw new CustomerExtensionError(
        "La versión del consentimiento ha cambiado. Recarga la página para revisar el texto actualizado.",
        "version_mismatch",
      );
    }
    const action = formString(formData, "action");
    const grantedRaw = formString(formData, "granted");
    let granted: boolean;
    if (action === "grant" || action === "granted") granted = true;
    else if (action === "withdraw" || action === "withdrawn") granted = false;
    else if (grantedRaw === "true" || grantedRaw === "on" || grantedRaw === "1") {
      granted = true;
    } else if (grantedRaw === "false" || grantedRaw === "0") {
      granted = false;
    } else {
      throw new CustomerExtensionError(
        "Indica si aceptas o retiras el consentimiento.",
        "invalid",
      );
    }
    const recorded = await recordCustomerConsent({
      actor,
      customerId,
      definitionId: definition.id,
      granted,
      source: "customer_area",
      evidence: {
        method: "account_checkbox",
        formVersion: definition.version,
        channel: "web",
      },
    });
    return {
      status: "success",
      message: granted
        ? `Consentimiento aceptado (versión ${recorded.version}).`
        : `Consentimiento retirado (versión ${recorded.version}).`,
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo guardar tu consentimiento.",
    );
  }
}
