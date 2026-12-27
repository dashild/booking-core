import { sanitizeCsvFilename } from "../csv";

export const REPORT_PDF_CONTENT_TYPE = "application/pdf";
export const REPORT_CSV_CONTENT_TYPE = "text/csv; charset=utf-8";

export type ReportFileExtension = "pdf" | "csv";

/**
 * Sanea un nombre de descarga: sin rutas, control, comillas ni caracteres
 * problemáticos; conserva Unicode para `filename*` RFC 5987 y genera fallback
 * ASCII para `filename`.
 */
export function sanitizeReportFilename(
  input: string | null | undefined,
  extension: ReportFileExtension,
): { ascii: string; utf8: string } {
  const rawBase = (input ?? "").trim().split(/[\\/]/).pop() ?? "";
  const withoutExt = rawBase.replace(new RegExp(`\\.${extension}$`, "i"), "");
  const fallbackBase = sanitizeCsvFilename(withoutExt)
    .replace(/\.csv$/i, "");
  const utf8Base = (withoutExt || fallbackBase || "informe")
    .replace(/[\u0000-\u001f\u007f"]/g, "-")
    .replace(/[\\/]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80) || "informe";
  const asciiBase = (fallbackBase || "informe")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80) || "informe";
  return {
    ascii: `${asciiBase}.${extension}`,
    utf8: `${utf8Base}.${extension}`,
  };
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export interface ReportDownloadHeadersInput {
  filename: string;
  contentType: string;
  extension: ReportFileExtension;
}

/**
 * Headers de descarga seguros para CSV/PDF: sin caché, tipo correcto,
 * `Content-Disposition` con fallback ASCII + `filename*` UTF-8 y nosniff.
 */
export function buildReportDownloadHeaders(
  input: ReportDownloadHeadersInput,
): Record<string, string> {
  const filename = sanitizeReportFilename(input.filename, input.extension);
  return {
    "Content-Type": input.contentType,
    "Content-Disposition": `attachment; filename="${filename.ascii}"; filename*=UTF-8''${encodeRfc5987(filename.utf8)}`,
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    Pragma: "no-cache",
    Expires: "0",
    "X-Content-Type-Options": "nosniff",
  };
}
