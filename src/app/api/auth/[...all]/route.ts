import { toNextJsHandler } from "better-auth/next-js";

import { isDemoMode } from "../../../../lib/demo";
import { getAuth } from "../../../../lib/auth";

const DEMO_BLOCKED_PATHS = [
  "/change-password",
  "/set-password",
  "/update-user",
  "/change-email",
  "/delete-user",
  "/reset-password",
];

async function authHandler(request: Request): Promise<Response> {
  if (isDemoMode()) {
    const pathname = new URL(request.url).pathname;
    if (DEMO_BLOCKED_PATHS.some((path) => pathname.endsWith(path))) {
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
