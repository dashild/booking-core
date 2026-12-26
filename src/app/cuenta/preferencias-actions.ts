"use server";

import { revalidatePath } from "next/cache";

import { recordMyConsentFromForm, updateMyPreferencesFromForm } from "../../lib/customer-preferences-operations";
import type { CustomerExtensionActionState } from "../../lib/customer-extension-action-types";
import { getCurrentUser } from "../../lib/session";

async function requireCustomerActor(): Promise<
  { userId: string } | { error: CustomerExtensionActionState }
> {
  const user = await getCurrentUser();
  if (!user || user.role !== "customer" || !user.emailVerified) {
    return {
      error: {
        status: "error",
        message: "Tu sesión ha caducado. Vuelve a iniciar sesión.",
      },
    };
  }
  return { userId: user.id };
}

function revalidateAccount() {
  revalidatePath("/cuenta/perfil");
  revalidatePath("/cuenta");
}

export async function updateMyPreferencesAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await requireCustomerActor();
  if ("error" in auth) return auth.error;
  const result = await updateMyPreferencesFromForm(auth.userId, formData);
  if (result.status === "success") revalidateAccount();
  return result;
}

export async function recordMyConsentAction(
  _previous: CustomerExtensionActionState,
  formData: FormData,
): Promise<CustomerExtensionActionState> {
  const auth = await requireCustomerActor();
  if ("error" in auth) return auth.error;
  const result = await recordMyConsentFromForm(auth.userId, formData);
  if (result.status === "success") revalidateAccount();
  return result;
}
