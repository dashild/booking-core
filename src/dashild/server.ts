"use server";

// dashild:generated 0.1.0-alpha.15

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { translate } from "@dashild/core";
import type {
  RelationActionInput,
  RuntimeActionInput,
  RuntimeActionResult,
  RuntimeSaveResult,
} from "@dashild/core/server";

import { panel } from "./panel";
import { runtime } from "./runtime";
import { safeRedirectPath } from "../lib/safe-redirect";
import { normalizeOptionalEmail, normalizePhone } from "../domain/phone";

/**
 * Server actions for the panel.
 *
 * The client sends a slug, an id and values; it never sends a where, a policy
 * or an organization scope. The runtime resolves and enforces all of them.
 */

const THEME_COOKIE = "dashild_theme";

export async function toggleTheme(formData: FormData): Promise<void> {
  const store = await cookies();
  const current = store.get(THEME_COOKIE)?.value;
  const next =
    current === "dark" ? "system" : current === "system" ? "light" : "dark";

  store.set(THEME_COOKIE, next, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });

  const target = formData.get("next");
  const safeTarget = safeRedirectPath(
    typeof target === "string" ? target : null,
    panel.path,
  );

  redirect(safeTarget);
}

export async function saveResource(input: {
  slug: string;
  id?: string;
  values: Record<string, unknown>;
}): Promise<RuntimeSaveResult> {
  const user = await panel.auth.getCurrentUser();
  if (!user) {
    return { ok: false, message: translate(panel.locale, "error.session") };
  }

  const parsed = z.object({
    slug: z.enum(panel.resources.map((resource) => resource.navigation.slug)),
    id: z.string().min(1).max(64).optional(),
    values: z.record(z.string(), z.unknown()),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Solicitud no válida." };

  const { slug, id, values } = parsed.data;
  if (slug === "customers" || slug === "staff") {
    values.email = normalizeOptionalEmail(values.email);
    const hasPhone = typeof values.phone === "string" && values.phone.trim() !== "";
    if (slug === "customers" || hasPhone) {
      const phone = typeof values.phone === "string" ? normalizePhone(values.phone) : null;
      if (!phone) {
        return {
          ok: false,
          fieldErrors: { phone: ["Introduce un teléfono válido, con prefijo si procede."] },
        };
      }
      values.phone = phone;
    }
  }
  const result = await runtime.save({ slug, id, values }, user);
  if (!result.ok) return result;

  revalidatePath(`${panel.path}/${slug}`);
  redirect(`${panel.path}/${slug}?flash=saved`);
}

export async function deleteResource(input: {
  slug: string;
  id: string;
}): Promise<RuntimeSaveResult> {
  const user = await panel.auth.getCurrentUser();
  if (!user) {
    return { ok: false, message: translate(panel.locale, "error.session") };
  }

  const result = await runtime.remove(input, user);
  if (!result.ok) return result;

  revalidatePath(`${panel.path}/${input.slug}`);
  redirect(`${panel.path}/${input.slug}?flash=deleted`);
}

export async function runResourceAction(
  input: RuntimeActionInput,
): Promise<RuntimeActionResult> {
  const user = await panel.auth.getCurrentUser();
  if (!user) {
    return { ok: false, message: translate(panel.locale, "error.session") };
  }

  return runtime.runAction(input, user);
}

export async function runRelationAction(
  input: RelationActionInput,
): Promise<RuntimeSaveResult> {
  const user = await panel.auth.getCurrentUser();
  if (!user) {
    return { ok: false, message: translate(panel.locale, "error.session") };
  }

  const result = await runtime.relationAction(input, user);
  if (result.ok) {
    revalidatePath(
      `${panel.path}/${input.parentSlug}/${input.parentId}`,
    );
  }
  return result;
}
