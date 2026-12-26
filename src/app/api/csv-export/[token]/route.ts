import { NextResponse, type NextRequest } from "next/server";

import { CustomerCsvError, buildCustomerCsvExport } from "../../../../domain/customer-csv";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
} as const;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  let download;
  try {
    download = await buildCustomerCsvExport(token);
  } catch (error) {
    if (error instanceof CustomerCsvError && error.code === "export_too_large") {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }
    console.error("No se pudo generar la exportación CSV", {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { ok: false, error: "No se pudo generar la exportación." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  if (!download) {
    return NextResponse.json(
      { ok: false, error: "Enlace no válido o caducado." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }
  return new Response(download.csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${download.filename}"; filename*=UTF-8''${download.filename}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
