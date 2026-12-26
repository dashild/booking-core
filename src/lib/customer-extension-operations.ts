import type {
  ConsentPurpose,
  CustomFieldType,
  CustomerContactType,
} from "@prisma/client";

import {
  CustomerExtensionError,
  listCustomFieldDefinitions,
  recordCustomerConsent,
  saveConsentDefinition,
  saveCustomFieldDefinition,
  saveCustomerCustomFieldValues,
  updateCustomerPreferences,
} from "../domain/customer-extensions";
import {
  addCustomerContact,
  removeCustomerContact,
  setPrimaryCustomerContact,
  startCustomerContactVerification,
  updateCustomerContact,
  verifyCustomerContactCode,
} from "../domain/customer-contact-verification";
import {
  attachBookingBeneficiary,
  verifyBookingBeneficiaryToken,
} from "../domain/public-booking-extensions";
import { requireUserPermission } from "../domain/rbac";
import type { CustomerExtensionActionState } from "./customer-extension-action-types";
import {
  formBoolean,
  formString,
  toCustomerActionError,
} from "./customer-extension-errors";
import {
  parseFieldOptionsInput,
  parseFieldValueInput,
} from "./customer-extension-format";
import { prisma } from "./prisma";

export async function saveCustomFieldDefinitionFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(
      prisma,
      actorUserId,
      "customer.manage_custom_fields",
    );
    const id = formString(formData, "id") || undefined;
    const key = formString(formData, "key");
    const labelEs = formString(formData, "labelEs");
    const labelEn = formString(formData, "labelEn");
    const type = formString(formData, "type") as CustomFieldType;
    const optionsRaw = formString(formData, "options");
    const options =
      type === "select" ? parseFieldOptionsInput(optionsRaw) : undefined;
    const displayOrderRaw = formString(formData, "displayOrder");
    let displayOrder: number | undefined;
    if (displayOrderRaw !== "") {
      displayOrder = Number(displayOrderRaw);
      if (!Number.isInteger(displayOrder) || displayOrder < 0) {
        throw new CustomerExtensionError(
          "El orden de visualización debe ser un entero no negativo.",
          "invalid",
        );
      }
    }
    await saveCustomFieldDefinition({
      actorUserId,
      id,
      key,
      label: { es: labelEs, ...(labelEn ? { en: labelEn } : {}) },
      type,
      options,
      required: formBoolean(formData, "required"),
      active: formBoolean(formData, "active"),
      visibleToCustomer: formBoolean(formData, "visibleToCustomer"),
      ...(displayOrder !== undefined ? { displayOrder } : {}),
    });
    return {
      status: "success",
      message: id
        ? "Campo personalizado actualizado."
        : "Campo personalizado creado.",
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo guardar el campo personalizado.",
    );
  }
}

export async function saveCustomerCustomFieldValuesFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(
      prisma,
      actorUserId,
      "customer.edit_custom_fields",
    );
    const customerId = formString(formData, "customerId");
    if (!customerId) {
      throw new CustomerExtensionError("Indica el ID del cliente.", "invalid");
    }
    const definitions = await listCustomFieldDefinitions();
    const values: Record<string, unknown> = {};
    for (const definition of definitions) {
      const fieldName = `field_${definition.key}`;
      if (!formData.has(fieldName)) continue;
      values[definition.key] = parseFieldValueInput(
        definition.type,
        formData.get(fieldName),
      );
    }
    const result = await saveCustomerCustomFieldValues({
      actorUserId,
      customerId,
      values,
    });
    return {
      status: "success",
      message: `Valores guardados: ${result.savedFieldKeys.length} actualizados, ${result.deletedFieldKeys.length} eliminados.`,
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudieron guardar los valores del cliente.",
    );
  }
}

export async function saveConsentDefinitionFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "settings.manage");
    const id = formString(formData, "id") || undefined;
    const slug = formString(formData, "slug");
    const purpose = formString(formData, "purpose") as ConsentPurpose;
    const version = formString(formData, "version");
    const titleEs = formString(formData, "titleEs");
    const titleEn = formString(formData, "titleEn");
    const bodyEs = formString(formData, "bodyEs");
    const bodyEn = formString(formData, "bodyEn");
    await saveConsentDefinition({
      actorUserId,
      id,
      slug,
      purpose,
      version,
      title: { es: titleEs, ...(titleEn ? { en: titleEn } : {}) },
      body: { es: bodyEs, ...(bodyEn ? { en: bodyEn } : {}) },
      required: formBoolean(formData, "required"),
      active: formBoolean(formData, "active"),
    });
    return {
      status: "success",
      message: id
        ? "Definición de consentimiento actualizada."
        : "Definición de consentimiento creada.",
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo guardar la definición de consentimiento.",
    );
  }
}

export async function recordCustomerConsentFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "customer.edit");
    const customerId = formString(formData, "customerId");
    if (!customerId) {
      throw new CustomerExtensionError("Indica el ID del cliente.", "invalid");
    }
    const definitionId = formString(formData, "definitionId") || undefined;
    const slug = formString(formData, "slug") || undefined;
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
      actor: { userId: actorUserId, channel: "panel" },
      customerId,
      ...(definitionId ? { definitionId } : {}),
      ...(slug ? { slug } : {}),
      granted,
      source: "panel",
      evidence: { method: "panel", channel: "panel" },
    });
    return {
      status: "success",
      message: granted
        ? `Consentimiento ${recorded.slug} registrado (versión ${recorded.version}).`
        : `Consentimiento ${recorded.slug} retirado (versión ${recorded.version}).`,
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo registrar el consentimiento.",
    );
  }
}

export async function updateCustomerPreferencesFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "customer.edit");
    const customerId = formString(formData, "customerId");
    if (!customerId) {
      throw new CustomerExtensionError("Indica el ID del cliente.", "invalid");
    }
    const localeRaw = formString(formData, "locale");
    const updated = await updateCustomerPreferences({
      actor: { userId: actorUserId, channel: "panel" },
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
      "No se pudieron guardar las preferencias del cliente.",
    );
  }
}

export async function addCustomerContactFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "customer.edit_contact");
    const customerId = formString(formData, "customerId");
    if (!customerId) {
      throw new CustomerExtensionError("Indica el ID del cliente.", "invalid");
    }
    const type = formString(formData, "type") as CustomerContactType;
    const value = formString(formData, "value");
    const evidence = formString(formData, "evidence") || null;
    await addCustomerContact({
      actor: { userId: actorUserId, channel: "panel" },
      customerId,
      type,
      value,
      isPrimary: formBoolean(formData, "isPrimary"),
      evidence,
    });
    return { status: "success", message: "Contacto añadido." };
  } catch (error) {
    return toCustomerActionError(error, "No se pudo añadir el contacto.");
  }
}

export async function updateCustomerContactFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "customer.edit_contact");
    const contactId = formString(formData, "contactId");
    if (!contactId) {
      throw new CustomerExtensionError("Contacto no válido.", "invalid");
    }
    const value = formString(formData, "value");
    const evidence = formString(formData, "evidence") || null;
    await updateCustomerContact({
      actor: { userId: actorUserId, channel: "panel" },
      contactId,
      ...(formData.has("value") ? { value } : {}),
      evidence,
    });
    return { status: "success", message: "Contacto actualizado." };
  } catch (error) {
    return toCustomerActionError(error, "No se pudo actualizar el contacto.");
  }
}

export async function removeCustomerContactFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "customer.edit_contact");
    const contactId = formString(formData, "contactId");
    if (!contactId) {
      throw new CustomerExtensionError("Contacto no válido.", "invalid");
    }
    await removeCustomerContact({
      actor: { userId: actorUserId, channel: "panel" },
      contactId,
    });
    return { status: "success", message: "Contacto eliminado." };
  } catch (error) {
    return toCustomerActionError(error, "No se pudo eliminar el contacto.");
  }
}

export async function setPrimaryCustomerContactFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "customer.edit_contact");
    const contactId = formString(formData, "contactId");
    if (!contactId) {
      throw new CustomerExtensionError("Contacto no válido.", "invalid");
    }
    const evidence = formString(formData, "evidence") || null;
    await setPrimaryCustomerContact({
      actor: { userId: actorUserId, channel: "panel" },
      contactId,
      evidence,
    });
    return { status: "success", message: "Contacto marcado como primario." };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo cambiar el contacto primario.",
    );
  }
}

export async function startContactVerificationFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "customer.edit_contact");
    const contactId = formString(formData, "contactId");
    if (!contactId) {
      throw new CustomerExtensionError("Contacto no válido.", "invalid");
    }
    const contact = await prisma.customerContact.findUnique({
      where: { id: contactId },
      select: { id: true, type: true },
    });
    if (!contact) {
      throw new CustomerExtensionError("Contacto no encontrado.", "not_found");
    }
    const channel = contact.type === "phone" ? "sms" : "email";
    const purpose = contact.type === "phone" ? "verify_phone" : "verify_email";
    const started = await startCustomerContactVerification({
      contactId,
      channel,
      purpose,
      actor: { userId: actorUserId, channel: "panel" },
    });
    return {
      status: "success",
      message:
        "Verificación iniciada. El código se muestra una sola vez; introdúcelo para verificar el contacto.",
      verificationId: started.verificationId,
      verificationCode: started.code,
      verificationToken: started.token,
      expiresAt: started.expiresAt.toISOString(),
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo iniciar la verificación del contacto.",
    );
  }
}

export async function verifyContactCodeFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "customer.edit_contact");
    const verificationId = formString(formData, "verificationId");
    if (!verificationId) {
      throw new CustomerExtensionError(
        "La solicitud de verificación no es válida.",
        "invalid",
      );
    }
    const code = formString(formData, "code");
    const token = formString(formData, "token");
    await verifyCustomerContactCode({
      verificationId,
      ...(code ? { code } : {}),
      ...(token ? { token } : {}),
    });
    return { status: "success", message: "Contacto verificado correctamente." };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo verificar el contacto.",
    );
  }
}

export async function attachBookingBeneficiaryFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "booking.manage");
    const bookingId = formString(formData, "bookingId");
    if (!bookingId) {
      throw new CustomerExtensionError("Indica el ID de la reserva.", "invalid");
    }
    const firstName = formString(formData, "firstName");
    const lastName = formString(formData, "lastName");
    const email = formString(formData, "email");
    const phone = formString(formData, "phone");
    const attached = await attachBookingBeneficiary({
      actor: { userId: actorUserId, channel: "panel" },
      bookingId,
      beneficiary: {
        firstName,
        lastName,
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
      },
    });
    return {
      status: "success",
      message:
        "Beneficiario adjuntado. El token de acceso se muestra una sola vez en esta pantalla.",
      beneficiaryToken: attached.token,
      beneficiaryExpiresAt: attached.expiresAt.toISOString(),
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo adjuntar el beneficiario a la reserva.",
    );
  }
}

export async function verifyBookingBeneficiaryTokenFromForm(
  actorUserId: string,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  try {
    await requireUserPermission(prisma, actorUserId, "booking.manage");
    const bookingId = formString(formData, "bookingId");
    const token = formString(formData, "token");
    if (!bookingId) {
      throw new CustomerExtensionError("Indica el ID de la reserva.", "invalid");
    }
    if (!token) {
      throw new CustomerExtensionError(
        "Indica el token de acceso del beneficiario.",
        "invalid",
      );
    }
    const verified = await verifyBookingBeneficiaryToken({
      bookingId,
      token,
    });
    return {
      status: "success",
      message: `Beneficiario verificado: ${verified.firstName} ${verified.lastName}.`,
    };
  } catch (error) {
    return toCustomerActionError(
      error,
      "No se pudo verificar el token del beneficiario.",
    );
  }
}
