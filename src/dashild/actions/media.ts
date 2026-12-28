"use server";

import { assertDemoDatabaseIsolation, isDemoMode } from "../../lib/demo";
import { assertPanelActionSecurity } from "../../lib/auth-security";
import { StepUpRequiredError } from "../../domain/auth-security";
import { prisma } from "../../lib/prisma";
import {
  DEMO_UPLOAD_BUDGET,
  isDemoRateLimited,
} from "../../lib/rate-limit";
import { AUDIT_EVENT_TYPES, auditActorFromUser, writeAuditEvent } from "../../domain/audit";
import { currentUserCan } from "../../domain/rbac";
import { getCurrentUser } from "../../lib/session";

const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export type UploadMediaResult =
  | { ok: true; url: string }
  | { ok: false; message: string };

async function panelSecurityMessage(
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
): Promise<string | null> {
  try {
    await assertPanelActionSecurity(user);
    return null;
  } catch (error) {
    if (error instanceof StepUpRequiredError) return error.message;
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: unknown }).code === "MFA_ENROLLMENT_REQUIRED"
    ) {
      return error.message;
    }
    console.error("No se pudo comprobar la seguridad de la sesión del panel", {
      error: error instanceof Error ? error.message : String(error),
    });
    return "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.";
  }
}

function looksLikeImage(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  const is = (...values: number[]) =>
    values.every((value, index) => bytes[index] === value);
  if (mimeType === "image/jpeg") return is(0xff, 0xd8, 0xff);
  if (mimeType === "image/png") return is(0x89, 0x50, 0x4e, 0x47);
  if (mimeType === "image/gif") return is(0x47, 0x49, 0x46, 0x38);
  if (mimeType === "image/webp") {
    return (
      is(0x52, 0x49, 0x46, 0x46) &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export async function uploadMediaAsset(formData: FormData): Promise<UploadMediaResult> {
  if (isDemoMode()) {
    try {
      assertDemoDatabaseIsolation();
    } catch {
      return { ok: false, message: "La demo no está disponible temporalmente." };
    }
  }
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No autenticado." };
  if (!currentUserCan(user, "media.manage")) {
    return { ok: false, message: "Sin permiso para subir imágenes." };
  }
  const securityMessage = await panelSecurityMessage(user);
  if (securityMessage) return { ok: false, message: securityMessage };
  if (
    await isDemoRateLimited(
      DEMO_UPLOAD_BUDGET.scope,
      DEMO_UPLOAD_BUDGET.limit,
      DEMO_UPLOAD_BUDGET.windowMs,
    )
  ) {
    return {
      ok: false,
      message: "La demo limita las subidas por IP. Inténtalo de nuevo en unos minutos.",
    };
  }
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, message: "Selecciona una imagen." };
  }
  if (file.size <= 0) return { ok: false, message: "El archivo está vacío." };
  if (file.size > MAX_BYTES) {
    return { ok: false, message: "La imagen supera el máximo de 2 MB." };
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return { ok: false, message: "Formato no admitido. Usa JPG, PNG, WebP o GIF." };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikeImage(bytes, file.type)) {
    return { ok: false, message: "El archivo no parece una imagen válida." };
  }
  try {
    const asset = await prisma.mediaAsset.create({
      data: {
        filename: file.name.slice(0, 180) || "imagen",
        mimeType: file.type,
        size: bytes.byteLength,
        data: Buffer.from(bytes),
      },
      select: { id: true },
    });
    await writeAuditEvent(prisma, {
      eventType: AUDIT_EVENT_TYPES.mediaUploaded,
      entityType: "MediaAsset",
      entityId: asset.id,
      actor: auditActorFromUser(user, { channel: "panel" }),
      reason: "Imagen subida desde el panel",
      newValues: {
        mimeType: file.type,
        size: bytes.byteLength,
      },
      customerVisible: false,
    });
    return { ok: true, url: `/media/${asset.id}` };
  } catch (error) {
    console.error("No se pudo guardar la imagen", {
      error: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, message: "No se pudo guardar la imagen. Inténtalo de nuevo." };
  }
}
