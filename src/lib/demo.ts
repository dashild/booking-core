export const DEMO_RESET_HOURS = 6;
export const DEMO_RESET_LABEL = `cada ${DEMO_RESET_HOURS} horas`;

export interface DemoAdminCredentials {
  email: string;
  password: string;
}

/** Demo mode is opt-in per deployment; local and test environments are unaffected. */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Public demo admin credentials. They are displayed on /login only when
 * DEMO_MODE=true, so the password is explicitly public in that mode.
 */
export function getDemoAdminCredentials(): DemoAdminCredentials | null {
  if (!isDemoMode()) return null;
  const email = (process.env.DEMO_ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.DEMO_ADMIN_PASSWORD ?? "";
  if (
    !EMAIL_PATTERN.test(email) ||
    email.length > 254 ||
    password.length < 12 ||
    password.length > 128
  ) {
    return null;
  }
  return { email, password };
}

export function requireDemoAdminCredentials(): DemoAdminCredentials {
  if (!isDemoMode()) {
    throw new Error("DEMO_MODE no está activo en este entorno.");
  }
  const credentials = getDemoAdminCredentials();
  if (!credentials) {
    throw new Error(
      "DEMO_MODE=true requiere DEMO_ADMIN_EMAIL válido y DEMO_ADMIN_PASSWORD de 12 a 128 caracteres.",
    );
  }
  return credentials;
}
