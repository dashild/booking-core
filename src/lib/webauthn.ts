export function isWebAuthnSupported(mode: "create" | "get" = "get"): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  if (typeof window.PublicKeyCredential === "undefined") return false;
  const credentials = navigator.credentials;
  if (!credentials) return false;
  return mode === "create"
    ? typeof credentials.create === "function"
    : typeof credentials.get === "function";
}
