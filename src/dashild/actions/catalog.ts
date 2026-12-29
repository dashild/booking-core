"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { BookingError } from "../../domain/booking-error";
import { saveCatalogStaffService, saveStaffServiceVariantAdmin } from "../../domain/catalog-admin";
import {
  archivePackAdmin,
  archiveServiceCategoryAdmin,
  archiveServiceVariantAdmin,
  savePackAdmin,
  saveServiceCatalogAdmin,
  saveServiceCategoryAdmin,
  saveServiceVariantAdmin,
  type PackAdminItemInput,
} from "../../domain/catalog-management";
import { translationsFromFields } from "../../domain/catalog-translations";
import { readPolicyOverrides } from "../../domain/booking-policy";
import { StepUpRequiredError } from "../../domain/auth-security";
import { currentUserCan } from "../../domain/rbac";
import { assertPanelActionSecurity } from "../../lib/auth-security";
import { getCurrentUser } from "../../lib/session";

const PATH = "/dashboard/catalog";

async function context() {
  const user = await getCurrentUser();
  if (!user) throw new Error("No autenticado.");
  if (!currentUserCan(user, "service.view") && !currentUserCan(user, "service.manage")) {
    throw new Error("Sin permiso.");
  }
  return user;
}

function back(error?: string): never {
  const query = new URLSearchParams();
  if (error) query.set("error", error);
  else query.set("saved", "1");
  redirect(`${PATH}?${query.toString()}`);
}

async function requireManage(): Promise<NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>> {
  const user = await context();
  if (!currentUserCan(user, "service.manage")) back("Sin permiso para gestionar el catálogo.");
  try {
    await assertPanelActionSecurity(user);
  } catch (error) {
    if (error instanceof StepUpRequiredError) back(error.message);
    if (error instanceof Error && "code" in error && (error as { code?: unknown }).code === "MFA_ENROLLMENT_REQUIRED") {
      back(error.message);
    }
    console.error("No se pudo comprobar la seguridad de la sesión del catálogo", {
      error: error instanceof Error ? error.message : String(error),
    });
    back("No se pudo verificar tu sesión. Confirma tu identidad para continuar.");
  }
  return user;
}

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function optionalField(formData: FormData, key: string): string | null {
  const value = field(formData, key);
  return value ? value : null;
}

function checkbox(formData: FormData, key: string): boolean {
  return formData.get(key) === "on" || formData.get(key) === "true";
}

function nullableInt(formData: FormData, key: string, label: string): number | null {
  const raw = field(formData, key);
  if (raw === "") return null;
  if (!/^\d+$/.test(raw)) back(`${label}: debe ser un número entero o quedar vacío para heredar.`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) back(`${label}: valor no válido.`);
  return parsed;
}

function intField(formData: FormData, key: string, fallback: number, label: string): number {
  const raw = field(formData, key);
  if (raw === "") return fallback;
  if (!/^-?\d+$/.test(raw)) back(`${label}: debe ser un número entero.`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) back(`${label}: valor no válido.`);
  return parsed;
}

function translationsFromForm(formData: FormData) {
  return translationsFromFields({
    esName: optionalField(formData, "translationEsName"),
    esDescription: optionalField(formData, "translationEsDescription"),
    enName: optionalField(formData, "translationEnName"),
    enDescription: optionalField(formData, "translationEnDescription"),
  });
}

function policyOverridesFromForm(formData: FormData) {
  const raw: Record<string, unknown> = {};
  const allowCancellation = field(formData, "policyAllowCancellation");
  if (allowCancellation === "true") raw.allowCancellation = true;
  if (allowCancellation === "false") raw.allowCancellation = false;
  const allowRescheduling = field(formData, "policyAllowRescheduling");
  if (allowRescheduling === "true") raw.allowRescheduling = true;
  if (allowRescheduling === "false") raw.allowRescheduling = false;
  const cancellation = field(formData, "policyCancellationMinutes");
  if (cancellation !== "") {
    if (!/^\d+$/.test(cancellation)) back("Antelación de cancelación: debe ser un entero o quedar vacío para heredar.");
    raw.cancellationMinutes = Number(cancellation);
  }
  const rescheduling = field(formData, "policyReschedulingMinutes");
  if (rescheduling !== "") {
    if (!/^\d+$/.test(rescheduling)) back("Antelación de reprogramación: debe ser un entero o quedar vacío para heredar.");
    raw.reschedulingMinutes = Number(rescheduling);
  }
  return readPolicyOverrides(raw);
}

function requiredInt(formData: FormData, key: string, label: string): number {
  const raw = field(formData, key);
  if (raw === "" || !/^\d+$/.test(raw)) back(`${label}: debes indicar un número entero.`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) back(`${label}: valor no válido.`);
  return parsed;
}

function failure(error: unknown, fallback: string): string {
  if (error instanceof BookingError) return error.message;
  console.error(fallback, { error: error instanceof Error ? error.message : String(error) });
  return fallback;
}

function revalidateCatalog() {
  revalidatePath(PATH);
  revalidatePath("/dashboard/services");
  revalidatePath("/dashboard/staff");
  revalidatePath("/reservar");
}

export async function saveCategoryAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  try {
    await saveServiceCategoryAdmin({
      actorUserId: user.id,
      id: optionalField(formData, "id"),
      name: field(formData, "name"),
      slug: field(formData, "slug"),
      description: optionalField(formData, "description"),
      active: checkbox(formData, "active"),
      displayOrder: intField(formData, "displayOrder", 0, "Orden"),
      translations: translationsFromForm(formData),
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar la categoría."));
  }
  revalidateCatalog();
  back();
}

export async function archiveCategoryAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const id = field(formData, "id");
  if (!id) back("Categoría no válida.");
  try {
    await archiveServiceCategoryAdmin({ actorUserId: user.id, id });
  } catch (error) {
    back(failure(error, "No se pudo archivar la categoría."));
  }
  revalidateCatalog();
  back();
}

export async function saveVariantAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  try {
    await saveServiceVariantAdmin({
      actorUserId: user.id,
      id: optionalField(formData, "id"),
      serviceId: field(formData, "serviceId"),
      name: field(formData, "name"),
      slug: field(formData, "slug"),
      description: optionalField(formData, "description"),
      groupKey: optionalField(formData, "groupKey"),
      priceCents: nullableInt(formData, "priceCents", "Precio"),
      durationMinutes: nullableInt(formData, "durationMinutes", "Duración"),
      bufferBeforeMinutes: nullableInt(formData, "bufferBeforeMinutes", "Margen previo"),
      bufferAfterMinutes: nullableInt(formData, "bufferAfterMinutes", "Margen posterior"),
      active: checkbox(formData, "active"),
      displayOrder: intField(formData, "displayOrder", 0, "Orden"),
      translations: translationsFromForm(formData),
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar la variante."));
  }
  revalidateCatalog();
  back();
}

export async function archiveVariantAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const id = field(formData, "id");
  if (!id) back("Variante no válida.");
  try {
    await archiveServiceVariantAdmin({ actorUserId: user.id, id });
  } catch (error) {
    back(failure(error, "No se pudo archivar la variante."));
  }
  revalidateCatalog();
  back();
}

export async function saveStaffServiceAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const bookableRaw = field(formData, "bookableOnline");
  const bookableOnline = bookableRaw === "" ? null : bookableRaw === "true";
  try {
    await saveCatalogStaffService({
      actorUserId: user.id,
      staffId: field(formData, "staffId"),
      serviceId: field(formData, "serviceId"),
      variantId: optionalField(formData, "variantId"),
      enabled: checkbox(formData, "enabled"),
      priceCents: nullableInt(formData, "priceCents", "Precio"),
      durationMinutes: nullableInt(formData, "durationMinutes", "Duración"),
      bufferBeforeMinutes: nullableInt(formData, "bufferBeforeMinutes", "Margen previo"),
      bufferAfterMinutes: nullableInt(formData, "bufferAfterMinutes", "Margen posterior"),
      bookableOnline,
      policyOverrides: policyOverridesFromForm(formData),
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar el servicio del profesional."));
  }
  revalidateCatalog();
  back();
}

export async function saveStaffServiceVariantAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  try {
    await saveStaffServiceVariantAdmin({
      actorUserId: user.id,
      staffServiceId: field(formData, "staffServiceId"),
      variantId: field(formData, "variantId"),
      enabled: checkbox(formData, "enabled"),
      priceCents: nullableInt(formData, "priceCents", "Precio"),
      durationMinutes: nullableInt(formData, "durationMinutes", "Duración"),
      bufferBeforeMinutes: nullableInt(formData, "bufferBeforeMinutes", "Margen previo"),
      bufferAfterMinutes: nullableInt(formData, "bufferAfterMinutes", "Margen posterior"),
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar la variante del profesional."));
  }
  revalidateCatalog();
  back();
}

export async function savePackAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const items: PackAdminItemInput[] = [];
  for (let index = 0; index < 8; index += 1) {
    const serviceId = field(formData, `item-${index}-serviceId`);
    if (!serviceId) continue;
    const quantityRaw = field(formData, `item-${index}-quantity`);
    items.push({
      serviceId,
      variantId: optionalField(formData, `item-${index}-variantId`),
      quantity: quantityRaw === "" ? 1 : Number(quantityRaw),
      order: index + 1,
    });
  }
  const pricingMode = field(formData, "pricingMode") === "fixed" ? "fixed" : "sum";
  try {
    await savePackAdmin({
      actorUserId: user.id,
      id: optionalField(formData, "id"),
      name: field(formData, "name"),
      slug: field(formData, "slug"),
      description: optionalField(formData, "description"),
      pricingMode,
      fixedPriceCents:
        pricingMode === "fixed"
          ? nullableInt(formData, "fixedPriceCents", "Precio fijo")
          : null,
      divisible: checkbox(formData, "divisible"),
      active: checkbox(formData, "active"),
      displayOrder: intField(formData, "displayOrder", 0, "Orden"),
      translations: translationsFromForm(formData),
      items,
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar el pack."));
  }
  revalidateCatalog();
  back();
}

export async function archivePackAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const id = field(formData, "id");
  if (!id) back("Pack no válido.");
  try {
    await archivePackAdmin({ actorUserId: user.id, id });
  } catch (error) {
    back(failure(error, "No se pudo archivar el pack."));
  }
  revalidateCatalog();
  back();
}

export async function saveServiceAction(formData: FormData): Promise<void> {
  const user = await requireManage();
  const id = field(formData, "id");
  if (!id) back("Servicio no válido.");
  try {
    await saveServiceCatalogAdmin({
      actorUserId: user.id,
      id,
      name: field(formData, "name"),
      slug: field(formData, "slug"),
      description: optionalField(formData, "description"),
      categoryId: optionalField(formData, "categoryId"),
      priceCents: requiredInt(formData, "priceCents", "Precio"),
      durationMinutes: requiredInt(formData, "durationMinutes", "Duración"),
      bufferBeforeMinutes: intField(formData, "bufferBeforeMinutes", 0, "Margen previo"),
      bufferAfterMinutes: intField(formData, "bufferAfterMinutes", 0, "Margen posterior"),
      bookableOnline: checkbox(formData, "bookableOnline"),
      active: checkbox(formData, "active"),
      displayOrder: intField(formData, "displayOrder", 0, "Orden"),
      translations: translationsFromForm(formData),
      policyOverrides: policyOverridesFromForm(formData),
    });
  } catch (error) {
    back(failure(error, "No se pudo guardar el servicio."));
  }
  revalidateCatalog();
  back();
}
