import type { ActionHandler, CurrentUser } from "@dashild/core";
import { z } from "zod";

import { CsvError } from "../../domain/csv";
import {
  CustomerCsvError,
  createCustomerCsvExport,
  confirmCustomerCsvImport,
  previewCustomerCsv,
  type CustomerCsvExportFilters,
  type CustomerCsvMapping,
} from "../../domain/customer-csv";
import { PermissionDeniedError } from "../../domain/rbac";
import { StepUpRequiredError } from "../../domain/auth-security";
import { assertPanelActionSecurity } from "../../lib/auth-security";

function actionError(error: unknown): { ok: false; message: string } {
  if (
    error instanceof CustomerCsvError ||
    error instanceof CsvError ||
    error instanceof PermissionDeniedError
  ) {
    return { ok: false, message: error.message };
  }
  console.error("Error en acción CSV de clientes", {
    error: error instanceof Error ? error.message : String(error),
  });
  return { ok: false, message: "No se pudo completar la acción. Inténtalo de nuevo." };
}

async function stepUpError(
  user: CurrentUser,
): Promise<{ ok: false; message: string } | null> {
  try {
    await assertPanelActionSecurity(user);
    return null;
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof Error && "code" in error && error.code === "MFA_ENROLLMENT_REQUIRED") {
      return { ok: false, message: error.message };
    }
    console.error("No se pudo comprobar la reautenticación en acción CSV", {
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      message:
        "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.",
    };
  }
}

const fieldEnum = z.enum([
  "firstName",
  "lastName",
  "phone",
  "email",
  "active",
  "internalNotes",
]);

const mappingSchema = z
  .record(z.string(), z.string().max(200))
  .optional();

const previewSchema = z.object({
  csvText: z.string().min(1, "El CSV está vacío."),
  filename: z.string().trim().min(1).max(200).default("clientes.csv"),
  mapping: mappingSchema,
  mode: z.enum(["partial", "atomic"]).optional().default("partial"),
});

const confirmSchema = z.object({
  jobId: z.string().trim().min(1).max(64).optional(),
  mode: z.enum(["partial", "atomic"]).default("partial"),
  idempotencyKey: z.string().trim().max(200).optional(),
});

const exportSchema = z.object({
  columns: z.array(fieldEnum).min(1).max(6).optional(),
  filters: z
    .object({
      active: z.boolean().optional(),
      hasEmail: z.boolean().optional(),
      createdFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      createdTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    })
    .optional(),
});

function validatedMapping(
  mapping: Record<string, string> | undefined,
): CustomerCsvMapping | undefined {
  if (!mapping) return undefined;
  const result: CustomerCsvMapping = {};
  for (const [key, value] of Object.entries(mapping)) {
    const parsed = fieldEnum.safeParse(key);
    if (!parsed.success) continue;
    result[parsed.data] = value;
  }
  return result;
}

/**
 * Acciones de dominio para cablear en el recurso Clientes de Dashild:
 * - Customer.previewCustomerCsv (form: csvText, filename, mapping? JSON, mode)
 * - Customer.confirmCustomerCsvImport (row id = jobId, form: mode, idempotencyKey?)
 * - Customer.createCustomerCsvExport (form: columns, filters opcional)
 *
 * No se registran aquí en policies.ts/actions/index.ts por alcance; las
 * políticas deben exigir customer.import / customer.export respetivamente y
 * Customer.edit_contact / edit_notes / view_contact / view_notes para columnas
 * sensibles (el caso de uso los revalida siempre en servidor).
 */
export const customerCsvActions: Record<string, ActionHandler<CurrentUser>> = {
  previewCustomerCsv: async ({ user, values }) => {
    const parsed = previewSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa los datos del CSV.",
      };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const result = await previewCustomerCsv({
        actorUserId: user.id,
        csvText: parsed.data.csvText,
        filename: parsed.data.filename,
        mapping: validatedMapping(parsed.data.mapping),
        mode: parsed.data.mode,
      });
      return {
        ok: true,
        message: `Vista previa lista (lote ${result.jobId}): ${result.summary.valid ?? 0} válidas, ${result.summary.error} con error y ${result.summary.duplicate} duplicadas.`,
      };
    } catch (error) {
      return actionError(error);
    }
  },
  confirmCustomerCsvImport: async ({ id, user, values }) => {
    const parsed = confirmSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa la confirmación.",
      };
    }
    const jobId = parsed.data.jobId ?? id;
    if (!jobId) return { ok: false, message: "Lote de importación no válido." };
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const result = await confirmCustomerCsvImport({
        actorUserId: user.id,
        jobId,
        mode: parsed.data.mode,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return {
        ok: true,
        message: `Importación completada: ${result.importedCount} importadas, ${result.errorCount} con error y ${result.duplicateCount} duplicadas.`,
      };
    } catch (error) {
      return actionError(error);
    }
  },
  createCustomerCsvExport: async ({ user, values }) => {
    const parsed = exportSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa las columnas de exportación.",
      };
    }
    const stepUp = await stepUpError(user);
    if (stepUp) return stepUp;
    try {
      const result = await createCustomerCsvExport({
        actorUserId: user.id,
        columns: parsed.data.columns,
        filters: parsed.data.filters as CustomerCsvExportFilters | undefined,
      });
      return {
        ok: true,
        message: "Exportación preparada. El enlace caduca en 10 minutos y solo se puede usar una vez.",
        href: result.url,
      };
    } catch (error) {
      return actionError(error);
    }
  },
};


