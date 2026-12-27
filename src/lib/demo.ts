export {
  DEMO_RESET_HOURS,
  DEMO_RESET_SCHEDULE,
  DEMO_RESET_LABEL,
  nextDemoResetAt,
} from "../domain/demo-schedule";

export interface DemoAdminCredentials {
  email: string;
  password: string;
}

export const DEMO_TEMPLATE_SLUGS = ["norte-barberia", "centro-estetica"] as const;
export type DemoTemplateSlug = (typeof DEMO_TEMPLATE_SLUGS)[number];
export const DEFAULT_DEMO_TEMPLATE_SLUG: DemoTemplateSlug = "norte-barberia";

/**
 * Plantilla de demo explícita y fail-closed: vacío usa Norte Barbería;
 * cualquier valor desconocido se rechaza para no sembrar datos incoherentes.
 * Esta variable nunca relaja las protecciones de DEMO_MODE.
 */
export function resolveDemoTemplateSlug(
  value: string | null | undefined = process.env.DEMO_TEMPLATE_SLUG,
): DemoTemplateSlug {
  const normalized = (value ?? "").trim().toLowerCase();
  if (!normalized) return DEFAULT_DEMO_TEMPLATE_SLUG;
  if ((DEMO_TEMPLATE_SLUGS as readonly string[]).includes(normalized)) {
    return normalized as DemoTemplateSlug;
  }
  throw new Error(
    `Plantilla de demo no válida: «${value}». Valores permitidos: ${DEMO_TEMPLATE_SLUGS.join(", ")}.`,
  );
}

export const DEMO_BLOCKED_AUTH_PATHS = [
  "/change-password",
  "/set-password",
  "/update-user",
  "/change-email",
  "/delete-user",
  "/reset-password",
  "/request-password-reset",
  "/send-verification-email",
] as const;

/** Demo mode is opt-in per deployment; local and test environments are unaffected. */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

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

/**
 * Fail-closed guard: demo mode may only run against explicitly allowed hosts
 * (the dedicated demo branch). Never expose the allowed list to clients.
 */
export function assertDemoDatabaseIsolation(
  databaseUrl = process.env.DATABASE_URL,
): void {
  if (!isDemoMode()) return;
  const allowed = (process.env.DEMO_ALLOWED_DB_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) {
    throw new Error(
      "DEMO_MODE=true requiere DEMO_ALLOWED_DB_HOSTS con los hosts de la base demo.",
    );
  }
  if (!databaseUrl) {
    throw new Error("Falta DATABASE_URL en el entorno de demo.");
  }
  let hostname = "";
  try {
    hostname = new URL(databaseUrl).hostname.toLowerCase();
  } catch {
    throw new Error("DATABASE_URL no es una URL válida en el entorno de demo.");
  }
  if (!allowed.includes(hostname)) {
    throw new Error(
      "La base de datos configurada no es la base aislada de la demo.",
    );
  }
}

/** True when the email belongs to the shared demo admin account. */
export function isDemoAdminEmail(email: string | null | undefined): boolean {
  const demo = getDemoAdminCredentials();
  return Boolean(
    demo &&
      typeof email === "string" &&
      email.trim().toLowerCase() === demo.email,
  );
}

/**
 * Demo-only guard for Staff saves. Visitors may not create/promote owners or
 * alter the shared admin's credentials, active status or bookable flags.
 * Fail-closed: with DEMO_MODE=true but missing/invalid demo credentials every
 * staff change is rejected instead of allowing owner escalation.
 */
export function demoStaffChangeError(input: {
  isDemoAdminTarget: boolean;
  desiredRole: string | null;
  staffEmail: string;
  active?: unknown;
  publiclyBookable?: unknown;
}): string | null {
  if (!isDemoMode()) return null;
  const demo = getDemoAdminCredentials();
  if (!demo) {
    return "La demo pública no tiene credenciales de administrador válidas; los cambios de personal están bloqueados.";
  }

  if (!input.isDemoAdminTarget && input.desiredRole === "owner") {
    return "En la demo pública no se pueden crear ni ascender administradores.";
  }
  if (
    !input.isDemoAdminTarget &&
    input.desiredRole &&
    !["owner", "receptionist", "staff"].includes(input.desiredRole)
  ) {
    return "En la demo pública no se pueden asignar roles personalizados.";
  }
  if (input.isDemoAdminTarget) {
    if (input.desiredRole !== "owner") {
      return "La cuenta de administrador de la demo no se puede modificar.";
    }
    if (input.staffEmail.trim().toLowerCase() !== demo.email) {
      return "La cuenta de administrador de la demo no se puede modificar.";
    }
    if (input.active === true || input.publiclyBookable === true) {
      return "La ficha del administrador de la demo no puede figurar como profesional activo.";
    }
  }
  return null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
