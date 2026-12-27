import type { Instrumentation } from "next";

import { redactSensitiveText } from "./lib/log-redaction";

export function register() {
  // Structured server errors are emitted by onRequestError to the Netlify
  // function logs; no external observability account is required.
}

export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  const message = error instanceof Error ? error.message : String(error);
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String(error.digest)
      : undefined;
  // La query se elimina antes de registrar; aun así se redacta el path por si
  // contiene tokens/emails en el propio segmento.
  const path = redactSensitiveText(request.path.split("?")[0]);
  console.error(
    JSON.stringify({
      level: "error",
      source: "next.onRequestError",
      message: redactSensitiveText(message).slice(0, 500),
      digest: digest ? redactSensitiveText(digest).slice(0, 200) : undefined,
      method: request.method,
      path,
      routerKind: context.routerKind,
      routePath: context.routePath,
      routeType: context.routeType,
    }),
  );
};
