import { NextResponse, type NextRequest } from "next/server";

import {
  buildReportExport,
  ReportError,
  type ReportExportFormat,
} from "../../../../domain/reports";
import {
  MfaEnrollmentRequiredError,
  StepUpRequiredError,
} from "../../../../domain/auth-security";
import { PermissionDeniedError } from "../../../../domain/rbac";
import {
  assertMfaEnrollmentReady,
  assertStepUpFromHeaders,
} from "../../../../lib/auth-security";
import { getCurrentUser } from "../../../../lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Type": "application/json; charset=utf-8",
} as const;

function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json(
    { ok: false, error: message },
    { status, headers: NO_STORE_HEADERS },
  );
}

function queryFilters(searchParams: URLSearchParams): Record<string, string> {
  const filters: Record<string, string> = {};
  for (const key of [
    "from",
    "to",
    "staffId",
    "serviceId",
    "resourceId",
    "categoryId",
    "status",
    "compare",
  ]) {
    const value = searchParams.get(key);
    if (value !== null && value.trim() !== "") {
      filters[key] = value.trim();
    }
  }
  return filters;
}

/**
 * BC-REP-01 — Exportación CSV/PDF de informes (Fase 2).
 *
 * GET /api/reports/export?report=<key>&format=csv|pdf&from=...&to=...
 * - Sesión Better Auth obligatoria; exige `report.view` + `report.export`.
 * - Exportación crítica: exige MFA lista (si la política la activa) y sesión
 *   fresca (step-up) mediante `assertMfaEnrollmentReady` +
 *   `assertStepUpFromHeaders`, sin debilitar los permisos de dominio.
 * - Scope y permisos financieros se aplican en el dominio (`buildReportExport`).
 * - Sin archivos ni tokens temporales; respuesta en memoria con `no-store`.
 * - Errores JSON sanitizados (400/401/403/404/500) también con `no-store`.
 */
export async function GET(request: NextRequest): Promise<Response> {
  try {
    let user;
    try {
      user = await getCurrentUser();
    } catch {
      return jsonError("No se pudo autenticar la sesión.", 401);
    }
    if (!user) {
      return jsonError("No autenticado.", 401);
    }

    try {
      await assertMfaEnrollmentReady({
        id: user.id,
        role: user.role,
        roles: user.roles,
      });
      await assertStepUpFromHeaders(request.headers);
    } catch (error) {
      if (
        error instanceof StepUpRequiredError ||
        error instanceof MfaEnrollmentRequiredError
      ) {
        return jsonError(error.message, 403);
      }
      throw error;
    }

    const searchParams = request.nextUrl.searchParams;
    const reportKey = (searchParams.get("report") ?? "").trim();
    const rawFormat = (searchParams.get("format") ?? "").trim().toLowerCase();
    if (!reportKey) {
      return jsonError("Falta el informe solicitado.", 400);
    }
    if (rawFormat !== "csv" && rawFormat !== "pdf") {
      return jsonError("Formato de exportación no válido; usa csv o pdf.", 400);
    }
    const format: ReportExportFormat = rawFormat;

    const result = await buildReportExport({
      reportKey,
      format,
      filters: queryFilters(searchParams),
      actor: {
        id: user.id,
        permissions: user.permissions,
        role: user.role,
        locale: user.locale ?? null,
      },
      channel: "api",
    });

    const body =
      typeof result.body === "string"
        ? result.body
        : Buffer.from(result.body);
    return new Response(body, {
      status: 200,
      headers: result.headers,
    });
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return jsonError("No tienes permiso para exportar este informe.", 403);
    }
    if (error instanceof ReportError) {
      if (error.code === "unknown_report") {
        return jsonError("Informe no encontrado.", 404);
      }
      if (
        error.code === "invalid_filters" ||
        error.code === "invalid_export" ||
        error.code === "export_too_large"
      ) {
        return jsonError(error.message, 400);
      }
      return jsonError("Solicitud de exportación no válida.", 400);
    }
    console.error("reports export failed", {
      error: error instanceof Error ? error.name : "unknown",
    });
    return jsonError("No se pudo exportar el informe.", 500);
  }
}
