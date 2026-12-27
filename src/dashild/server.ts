"use server";

// dashild:generated 0.1.0-alpha.15

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { translate, type WidgetPreferencesSaveResult } from "@dashild/core";
import type {
  RelationActionInput,
  RuntimeActionInput,
  RuntimeActionResult,
  RuntimeSaveResult,
} from "@dashild/core/server";

import { panel } from "./panel";
import { runtime } from "./runtime";
import { StepUpRequiredError } from "../domain/auth-security";
import { assertPanelActionSecurity } from "../lib/auth-security";
import { assertDemoDatabaseIsolation, isDemoMode } from "../lib/demo";
import { kickNotificationOutbox } from "../lib/outbox-kick";
import { DEMO_PANEL_WRITE_BUDGET, isDemoRateLimited } from "../lib/rate-limit";
import { safeRedirectPath } from "../lib/safe-redirect";
import {
  parseWidgetPreferencesFormData,
  widgetIdsFor,
} from "./widgets/preferences";

/**
 * Server actions for the panel.
 *
 * The client sends a slug, an id and values; it never sends a where, a policy
 * or an organization scope. The runtime resolves and enforces all of them.
 */

const THEME_COOKIE = "dashild_theme";

const DEMO_WRITE_LIMIT_MESSAGE =
  "La demo pública limita los cambios por IP. Inténtalo de nuevo en unos minutos.";

function assertDemoRuntime() {
  if (isDemoMode()) assertDemoDatabaseIsolation();
}

async function demoPanelWriteLimited(): Promise<boolean> {
  if (!isDemoMode()) return false;
  return isDemoRateLimited(
    DEMO_PANEL_WRITE_BUDGET.scope,
    DEMO_PANEL_WRITE_BUDGET.limit,
    DEMO_PANEL_WRITE_BUDGET.windowMs,
  );
}

async function panelSecurityMessage(user: unknown): Promise<string | null> {
  try {
    await assertPanelActionSecurity(
      user as {
        id?: string | null;
        role?: string | null;
        roles?: readonly string[] | null;
      },
    );
    return null;
  } catch (error) {
    if (error instanceof StepUpRequiredError) return error.message;
    if (error instanceof Error && "code" in error && error.code === "MFA_ENROLLMENT_REQUIRED") {
      return error.message;
    }
    console.error("No se pudo comprobar la seguridad de la sesión del panel", {
      error: error instanceof Error ? error.message : String(error),
    });
    return "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.";
  }
}

export async function toggleTheme(formData: FormData): Promise<void> {
  const store = await cookies();
  const current = store.get(THEME_COOKIE)?.value;
  const requested = formData.get("mode");
  const next =
    requested === "light" || requested === "dark" || requested === "system"
      ? requested
      : current === "dark"
        ? "system"
        : current === "system"
          ? "light"
          : "dark";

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
  const securityMessage = await panelSecurityMessage(user);
  if (securityMessage) return { ok: false, message: securityMessage };
  assertDemoRuntime();
  if (await demoPanelWriteLimited()) {
    return { ok: false, message: DEMO_WRITE_LIMIT_MESSAGE };
  }

  const parsed = z.object({
    slug: z.enum(panel.resources.map((resource) => resource.navigation.slug)),
    id: z.string().min(1).max(64).optional(),
    values: z.record(z.string(), z.unknown()),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Solicitud no válida." };

  const { slug, id, values } = parsed.data;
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
  const securityMessage = await panelSecurityMessage(user);
  if (securityMessage) return { ok: false, message: securityMessage };
  assertDemoRuntime();
  if (await demoPanelWriteLimited()) {
    return { ok: false, message: DEMO_WRITE_LIMIT_MESSAGE };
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
  const securityMessage = await panelSecurityMessage(user);
  if (securityMessage) return { ok: false, message: securityMessage };
  assertDemoRuntime();
  if (await demoPanelWriteLimited()) {
    return { ok: false, message: DEMO_WRITE_LIMIT_MESSAGE };
  }

  const result = await runtime.runAction(input, user);
  if (result.ok) kickNotificationOutbox();
  return result;
}

export async function runRelationAction(
  input: RelationActionInput,
): Promise<RuntimeSaveResult> {
  const user = await panel.auth.getCurrentUser();
  if (!user) {
    return { ok: false, message: translate(panel.locale, "error.session") };
  }
  const securityMessage = await panelSecurityMessage(user);
  if (securityMessage) return { ok: false, message: securityMessage };
  assertDemoRuntime();
  if (await demoPanelWriteLimited()) {
    return { ok: false, message: DEMO_WRITE_LIMIT_MESSAGE };
  }

  const result = await runtime.relationAction(input, user);
  if (result.ok) {
    revalidatePath(
      `${panel.path}/${input.parentSlug}/${input.parentId}`,
    );
  }
  return result;
}

/**
 * Persistencia del formulario nativo de personalización de widgets
 * (orden/ancho/visibilidad) en `User.dashboardPreferences`. Falla cerrado:
 * sin sesión, sin seguridad de sesión, con rate limit demo, o con cualquier
 * campo no válido no se guarda nada.
 */
export async function saveWidgetPreferencesAction(
  formData: FormData,
): Promise<WidgetPreferencesSaveResult> {
  const user = await panel.auth.getCurrentUser();
  if (!user) return { ok: false };
  const securityMessage = await panelSecurityMessage(user);
  if (securityMessage) return { ok: false, message: securityMessage };
  assertDemoRuntime();
  if (await demoPanelWriteLimited()) {
    return { ok: false, message: DEMO_WRITE_LIMIT_MESSAGE };
  }

  const allowedIds = widgetIdsFor(panel.widgets ?? []);
  const parsed = parseWidgetPreferencesFormData(formData, allowedIds);
  if (!parsed.ok) {
    console.error("Preferencias de widgets rechazadas", {
      userId: user.id,
      error: parsed.error,
    });
    return { ok: false };
  }
  if (!panel.widgetPreferences) return { ok: false };

  try {
    await runtime.saveWidgetPreferences(
      user,
      panel.widgetPreferences,
      parsed.value,
    );
  } catch (error) {
    console.error("No se pudieron guardar las preferencias de widgets", {
      userId: user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { ok: false };
  }
  revalidatePath("/dashboard");
  return { ok: true };
}
