import { toNextJsHandler } from "better-auth/next-js";

import {
  assertDemoDatabaseIsolation,
  DEMO_BLOCKED_AUTH_PATHS,
  isDemoMode,
} from "../../../../lib/demo";
import { getAuth } from "../../../../lib/auth";

async function authHandler(request: Request): Promise<Response> {
  if (isDemoMode()) {
    try {
      assertDemoDatabaseIsolation();
    } catch {
      return Response.json(
        { message: "La demo no está disponible temporalmente." },
        { status: 503 },
      );
    }
    const pathname = new URL(request.url).pathname;
    if (DEMO_BLOCKED_AUTH_PATHS.some((path) => pathname.endsWith(path))) {
      return Response.json(
        { message: "Esta acción está desactivada en la demo pública." },
        { status: 403 },
      );
    }
  }
  return getAuth().handler(request);
}

const handler = toNextJsHandler(authHandler);

export const { GET, POST } = handler;
