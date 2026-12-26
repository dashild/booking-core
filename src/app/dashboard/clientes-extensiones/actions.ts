"use server";

import { revalidatePath } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { currentUserCan, requireUserPermission } from "../../../domain/rbac";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import type { CustomerExtensionActionState } from "../../../lib/customer-extension-action-types";
import {
  addCustomerContactFromForm,
  attachBookingBeneficiaryFromForm,
  recordCustomerConsentFromForm,
  removeCustomerContactFromForm,
  saveConsentDefinitionFromForm,
  saveCustomFieldDefinitionFromForm,
  saveCustomerCustomFieldValuesFromForm,
  setPrimaryCustomerContactFromForm,
  startContactVerificationFromForm,
  updateCustomerContactFromForm,
  updateCustomerPreferencesFromForm,
  verifyBookingBeneficiaryTokenFromForm,
  verifyContactCodeFromForm,
} from "../../../lib/customer-extension-operations";
import { prisma } from "../../../lib/prisma";
import { MfaEnrollmentRequiredError } from "../../../domain/auth-security";
import { assertMfaEnrollmentReady } from "../../../lib/auth-security";
import { getCurrentUser } from "../../../lib/session";

const PATH = "/dashboard/clientes-extensiones";

async function authorize(
  permission: string,
): Promise<{ userId: string } | { error: CustomerExtensionActionState }> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!currentUserCan(user, "panel.access")) redirect("/dashboard");
  try {
    await assertMfaEnrollmentReady(user);
  } catch (error) {
    if (error instanceof MfaEnrollmentRequiredError) {
      redirect("/dashboard/seguridad?mfa=required");
    }
    throw error;
  }
  try {
    await requireUserPermission(prisma, user.id, permission);
  } catch {
    const t = await getTranslations("panel.extensions");
    return {
      error: {
        status: "error",
        message: t("permissionDenied"),
      },
    };
  }
  return { userId: user.id };
}

function revalidateCustomerViews() {
  revalidatePath(PATH);
  revalidatePath("/cuenta/perfil");
}

async function localizeResult(
  result: CustomerExtensionActionState,
): Promise<CustomerExtensionActionState> {
  if (!result.message) return result;
  const translated = translateDomainMessage(await getLocale(), result.message);
  return translated === result.message
    ? result
    : { ...result, message: translated };
}

export async function saveCustomFieldDefinitionAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.manage_custom_fields");
  if ("error" in auth) return auth.error;
  const result = await saveCustomFieldDefinitionFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function saveCustomerCustomFieldValuesAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit_custom_fields");
  if ("error" in auth) return auth.error;
  const result = await saveCustomerCustomFieldValuesFromForm(
    auth.userId,
    formData,
  );
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function saveConsentDefinitionAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("settings.manage");
  if ("error" in auth) return auth.error;
  const result = await saveConsentDefinitionFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function recordCustomerConsentAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit");
  if ("error" in auth) return auth.error;
  const result = await recordCustomerConsentFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function updateCustomerPreferencesAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit");
  if ("error" in auth) return auth.error;
  const result = await updateCustomerPreferencesFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function addCustomerContactAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit_contact");
  if ("error" in auth) return auth.error;
  const result = await addCustomerContactFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function updateCustomerContactAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit_contact");
  if ("error" in auth) return auth.error;
  const result = await updateCustomerContactFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function removeCustomerContactAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit_contact");
  if ("error" in auth) return auth.error;
  const result = await removeCustomerContactFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function setPrimaryCustomerContactAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit_contact");
  if ("error" in auth) return auth.error;
  const result = await setPrimaryCustomerContactFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function startContactVerificationAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit_contact");
  if ("error" in auth) return auth.error;
  return localizeResult(await startContactVerificationFromForm(auth.userId, formData));
}

export async function verifyContactCodeAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("customer.edit_contact");
  if ("error" in auth) return auth.error;
  const result = await verifyContactCodeFromForm(auth.userId, formData);
  if (result.status === "success") revalidateCustomerViews();
  return localizeResult(result);
}

export async function attachBookingBeneficiaryAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("booking.manage");
  if ("error" in auth) return auth.error;
  return localizeResult(await attachBookingBeneficiaryFromForm(auth.userId, formData));
}

export async function verifyBookingBeneficiaryTokenAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await authorize("booking.manage");
  if ("error" in auth) return auth.error;
  return localizeResult(await verifyBookingBeneficiaryTokenFromForm(auth.userId, formData));
}
