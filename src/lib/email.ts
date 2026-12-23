interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Email sender.
 *
 * The local outbox is opt-in and keeps password reset URLs out of logs.
 */
export async function sendEmail(message: EmailMessage): Promise<void> {
  if (process.env.DEMO_MODE === "true") {
    // La demo pública no envía correos reales a direcciones arbitrarias.
    console.info("[demo] Correo omitido", { subject: message.subject });
    return;
  }
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (apiKey && from) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(5_000),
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

    if (!response.ok) {
      throw new Error(`El proveedor de correo respondió con HTTP ${response.status}.`);
    }
    return;
  }

  const outbox = process.env.EMAIL_OUTBOX;
  if (outbox) {
    await mkdir(outbox, { recursive: true, mode: 0o700 });
    await writeFile(join(outbox, `${randomUUID()}.json`), JSON.stringify(message), {
      mode: 0o600,
      flag: "wx",
    });
    return;
  }

  throw new Error(
    "Configura el proveedor de correo transaccional.",
  );
}
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

