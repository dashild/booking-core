"use server";

import { revalidatePath } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";

import { getCustomerAccount } from "../../../lib/account";
import {
  cancelOwnPrivacyRequest,
  privacyActionErrorMessage,
  requestOwnPrivacyExport,
  submitOwnPrivacyRequest,
} from "../../../lib/privacy-actions-core";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import type { CustomerPrivacyActionState } from "../../../lib/privacy-action-types";

const PRIVACY_PATH = "/cuenta/privacidad";

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

async function localizedPrivacyError(error: unknown): Promise<string> {
  return translateDomainMessage(
    await getLocale(),
    privacyActionErrorMessage(error),
  );
}

/**
 * Todas las acciones derivan el usuario de la sesión (nunca de un id enviado
 * por el cliente) y operan únicamente sobre sus propios datos.
 */
export async function createOwnPrivacyRequestAction(
  _previous: CustomerPrivacyActionState,
  formData: FormData,
): Promise<CustomerPrivacyActionState> {
  void _previous;
  const { user, customer } = await getCustomerAccount(PRIVACY_PATH);
  if (!customer) {
    return {
      status: "error",
      message: (await getTranslations("privacy.actions"))("noCustomerProfile"),
    };
  }
  const idempotencyKey = field(formData, "idempotencyKey").trim();
  try {
    await submitOwnPrivacyRequest({
      userId: user.id,
      type: field(formData, "type"),
      reason: field(formData, "reason"),
      idempotencyKey: idempotencyKey || null,
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  return {
    status: "success",
    message: (await getTranslations("privacy.actions"))("requestCreated"),
  };
}

export async function cancelOwnPrivacyRequestAction(
  _previous: CustomerPrivacyActionState,
  formData: FormData,
): Promise<CustomerPrivacyActionState> {
  const { user } = await getCustomerAccount(PRIVACY_PATH);
  try {
    await cancelOwnPrivacyRequest({
      userId: user.id,
      requestId: field(formData, "requestId"),
      reason: field(formData, "reason") || null,
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  return {
    status: "success",
    message: (await getTranslations("privacy.actions"))("requestCancelled"),
  };
}

export async function requestOwnPrivacyExportAction(
  _previous: CustomerPrivacyActionState,
  _formData: FormData,
): Promise<CustomerPrivacyActionState> {
  void _previous;
  void _formData;
  const { user } = await getCustomerAccount(PRIVACY_PATH);
  try {
    // Cuenta de cliente verificada (emailVerified) y scope propio; el token
    // temporal es de un solo uso y caducidad corta.
    const grant = await requestOwnPrivacyExport({ userId: user.id });
    return {
      status: "success",
      message: (await getTranslations("privacy.actions"))("exportPrepared"),
      downloadUrl: grant.downloadUrl,
      expiresAt: grant.expiresAt.toISOString(),
    };
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
}
