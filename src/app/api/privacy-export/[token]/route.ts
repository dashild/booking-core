import type { NextRequest } from "next/server";

import {
  PrivacyExportError,
  consumePrivacyExportToken,
  privacyExportErrorResponse,
  privacyExportResponse,
} from "../../../../lib/privacy-export";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Descarga de una exportación de privacidad mediante enlace temporal:
 * token aleatorio (solo se guarda su hash SHA-256), TTL corto, un solo uso,
 * sin caché y como adjunto JSON. Cualquier token inválido, caducado, revocado
 * o ya consumido responde el mismo 404 genérico.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const consumed = await consumePrivacyExportToken(token);
    return privacyExportResponse(
      consumed.exportData,
      `privacy-export-${consumed.tokenId}.json`,
    );
  } catch (error) {
    if (error instanceof PrivacyExportError) {
      return privacyExportErrorResponse();
    }
    console.error("privacy-export failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return privacyExportErrorResponse();
  }
}
