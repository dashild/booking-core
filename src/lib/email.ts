import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import nodemailer from "nodemailer";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export type EmailProviderName = "demo" | "resend" | "smtp" | "outbox";

export interface EmailSendResult {
  provider: EmailProviderName;
  /** Identificador asignado por el proveedor; nunca es un token de acceso. */
  providerMessageId?: string;
}

export interface EmailProvider {
  readonly name: EmailProviderName;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

/**
 * Semántica de entrega: at-least-once.
 *
 * Un envío puede completarse en el proveedor y el proceso caer antes de
 * marcarlo como `sent` en el outbox. Al expirar el lease otro worker reintenta
 * y el destinatario puede recibir un duplicado. Nunca se promete exactly-once.
 */
export const EMAIL_DELIVERY_SEMANTICS = "at-least-once" as const;

/** Tiempo máximo de una llamada al proveedor (Resend o SMTP). */
export const EMAIL_PROVIDER_TIMEOUT_MS = 15_000;

const RESEND_ENDPOINT = "https://api.resend.com/emails";

function isTruthyEnv(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true" || value?.trim() === "1";
}

function sanitizeErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError" ||
      /aborted due to timeout/i.test(error.message)
    ) {
      return "El proveedor de correo no respondió a tiempo.";
    }
    return error.message.trim().slice(0, 500) || fallback;
  }
  return fallback;
}

/** Bypass total en demo: no contacta con ningún proveedor. */
export function createDemoEmailProvider(): EmailProvider {
  return {
    name: "demo",
    async send(message) {
      console.info("[demo] Correo omitido", { subject: message.subject });
      return { provider: "demo" };
    },
  };
}

/** Resend HTTP API. El error solo expone el código HTTP, nunca la API key. */
export function createResendEmailProvider(
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = globalThis.fetch,
): EmailProvider {
  const apiKey = env.RESEND_API_KEY?.trim() ?? "";
  const from = env.EMAIL_FROM?.trim() ?? "";
  return {
    name: "resend",
    async send(message) {
      if (!apiKey || !from) {
        throw new Error("Configura el proveedor de correo transaccional.");
      }
      let response: Response;
      try {
        response = await fetchImpl(RESEND_ENDPOINT, {
          method: "POST",
          signal: AbortSignal.timeout(EMAIL_PROVIDER_TIMEOUT_MS),
          headers: {
            Authorization: "Bearer " + apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from,
            to: message.to,
            subject: message.subject,
            text: message.text,
            ...(message.html ? { html: message.html } : {}),
          }),
        });
      } catch (error) {
        throw new Error(
          sanitizeErrorMessage(error, "No se pudo contactar con Resend."),
        );
      }

      if (!response.ok) {
        throw new Error(
          `El proveedor de correo respondió con HTTP ${response.status}.`,
        );
      }
      let providerMessageId: string | undefined;
      try {
        const payload = (await response.json()) as { id?: unknown };
        if (typeof payload?.id === "string" && payload.id.trim()) {
          providerMessageId = payload.id.trim().slice(0, 200);
        }
      } catch {
        // La respuesta del proveedor puede no ser JSON; el envío ya fue aceptado.
      }
      return {
        provider: "resend",
        ...(providerMessageId ? { providerMessageId } : {}),
      };
    },
  };
}

interface SmtpEnv {
  SMTP_URL?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_SECURE?: string;
  SMTP_FROM?: string;
  EMAIL_FROM?: string;
}

export interface SmtpConfig {
  url?: string;
  host?: string;
  port?: number;
  secure: boolean;
  auth?: { user: string; pass: string };
  from: string;
}

export function resolveSmtpConfig(env: SmtpEnv): SmtpConfig | null {
  const from =
    env.EMAIL_FROM?.trim() ||
    env.SMTP_FROM?.trim() ||
    "no-reply@localhost";
  const rawUrl = env.SMTP_URL?.trim();
  if (rawUrl) {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error("SMTP_URL no es una URL válida.");
    }
    if (parsed.protocol !== "smtp:" && parsed.protocol !== "smtps:") {
      throw new Error("SMTP_URL debe usar smtp:// o smtps://.");
    }
    const port = parsed.port
      ? Number(parsed.port)
      : parsed.protocol === "smtps:"
        ? 465
        : 587;
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error("SMTP_URL tiene un puerto no válido.");
    }
    const secure =
      env.SMTP_SECURE !== undefined
        ? isTruthyEnv(env.SMTP_SECURE)
        : parsed.protocol === "smtps:";
    const user = parsed.username
      ? decodeURIComponent(parsed.username)
      : env.SMTP_USER?.trim();
    const pass = parsed.password
      ? decodeURIComponent(parsed.password)
      : env.SMTP_PASS ?? "";
    return {
      host: parsed.hostname,
      port,
      secure,
      ...(user ? { auth: { user, pass } } : {}),
      from,
    };
  }
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;
  const secure = isTruthyEnv(env.SMTP_SECURE);
  const rawPort = env.SMTP_PORT?.trim();
  const parsedPort = rawPort ? Number(rawPort) : secure ? 465 : 587;
  if (!Number.isInteger(parsedPort) || parsedPort <= 0 || parsedPort > 65535) {
    throw new Error("SMTP_PORT no es un puerto válido.");
  }
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS ?? "";
  return {
    host,
    port: parsedPort,
    secure,
    ...(user ? { auth: { user, pass } } : {}),
    from,
  };
}

/**
 * SMTP con nodemailer. Los timeouts de conexión, saludo y socket están
 * acotados a ~15 s. No se registran credenciales ni el cuerpo del correo.
 */
export function createSmtpEmailProvider(config: SmtpConfig): EmailProvider {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.auth ? { auth: config.auth } : {}),
    connectionTimeout: EMAIL_PROVIDER_TIMEOUT_MS,
    greetingTimeout: EMAIL_PROVIDER_TIMEOUT_MS,
    socketTimeout: EMAIL_PROVIDER_TIMEOUT_MS,
  });
  return {
    name: "smtp",
    async send(message) {
      try {
        const info = await transporter.sendMail({
          from: config.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        });
        const providerMessageId =
          typeof info?.messageId === "string" && info.messageId.trim()
            ? info.messageId.trim().slice(0, 200)
            : undefined;
        return {
          provider: "smtp",
          ...(providerMessageId ? { providerMessageId } : {}),
        };
      } catch (error) {
        throw new Error(
          sanitizeErrorMessage(error, "El proveedor SMTP rechazó el correo."),
        );
      }
    },
  };
}

/** Outbox local en disco (desarrollo/tests). No envía correo real. */
export function createOutboxEmailProvider(outbox: string): EmailProvider {
  return {
    name: "outbox",
    async send(message) {
      await mkdir(outbox, { recursive: true, mode: 0o700 });
      const id = randomUUID();
      await writeFile(join(outbox, `${id}.json`), JSON.stringify(message), {
        mode: 0o600,
        flag: "wx",
      });
      return { provider: "outbox", providerMessageId: id };
    },
  };
}

/**
 * Selección de proveedor por entorno, en este orden:
 * 1. `DEMO_MODE=true` → bypass demo.
 * 2. `RESEND_API_KEY` + `EMAIL_FROM` → Resend.
 * 3. `SMTP_URL` o `SMTP_HOST` → SMTP (nodemailer).
 * 4. `EMAIL_OUTBOX` → outbox local (solo fuera de producción).
 * 5. Sin configuración → `null` (sendEmail lanza error).
 */
export function resolveEmailProvider(
  env: Record<string, string | undefined> = process.env,
): EmailProvider | null {
  if (env.DEMO_MODE === "true") {
    return createDemoEmailProvider();
  }
  if (env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim()) {
    return createResendEmailProvider(env);
  }
  const smtp = resolveSmtpConfig(env as SmtpEnv);
  if (smtp) {
    return createSmtpEmailProvider(smtp);
  }
  const outbox = env.EMAIL_OUTBOX?.trim();
  // The disk sink persists full messages (including access links), so it is
  // a development/test provider only: in production it requires an explicit
  // opt-in flag that production deployments must not set (the test harness
  // sets it for its throwaway E2E servers).
  if (
    outbox &&
    (env.NODE_ENV !== "production" ||
      env.EMAIL_OUTBOX_ALLOW_PRODUCTION === "true")
  ) {
    return createOutboxEmailProvider(outbox);
  }
  return null;
}

export function requireEmailProvider(
  env: Record<string, string | undefined> = process.env,
): EmailProvider {
  const provider = resolveEmailProvider(env);
  if (!provider) {
    throw new Error("Configura el proveedor de correo transaccional.");
  }
  return provider;
}

export async function sendEmail(
  message: EmailMessage,
  options: { provider?: EmailProvider; env?: Record<string, string | undefined> } = {},
): Promise<EmailSendResult> {
  const provider = options.provider ?? requireEmailProvider(options.env);
  return provider.send(message);
}
