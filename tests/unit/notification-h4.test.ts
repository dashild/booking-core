import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  ALLOWED_TEMPLATE_VARIABLES,
  DEFAULT_NOTIFICATION_TEMPLATES,
  NotificationTemplateError,
  normalizeNotificationLocale,
  renderNotificationTemplate,
  validateTemplatePlaceholders,
} from "../../src/domain/notification-templates";
import {
  defaultNotificationPreferenceEnabled,
} from "../../src/domain/notification-preferences";
import {
  DEFAULT_REMINDER_OFFSETS_MINUTES,
  isReminderDue,
  reminderDedupeKey,
} from "../../src/domain/notification-reminders";
import {
  EMAIL_DELIVERY_SEMANTICS,
  EMAIL_PROVIDER_TIMEOUT_MS,
  createOutboxEmailProvider,
  createResendEmailProvider,
  resolveEmailProvider,
} from "../../src/lib/email";

test("plantillas: locale normalizado, allowlist estricta y render ES/EN", () => {
  assert.equal(normalizeNotificationLocale("es-ES"), "es");
  assert.equal(normalizeNotificationLocale("en_US"), "en");
  assert.equal(normalizeNotificationLocale("fr-FR"), "es");
  assert.equal(normalizeNotificationLocale(null, "en"), "en");

  for (const key of Object.keys(DEFAULT_NOTIFICATION_TEMPLATES)) {
    for (const locale of ["es", "en"] as const) {
      const tpl = DEFAULT_NOTIFICATION_TEMPLATES[key]![locale]!;
      validateTemplatePlaceholders(tpl.subject);
      validateTemplatePlaceholders(tpl.bodyText);
      const rendered = renderNotificationTemplate(key, locale, {
        customerName: "Ana",
        serviceName: "Corte",
        staffName: "Leo",
        businessName: "Norte",
        date: "1/1/2027",
        time: "10:00–10:30",
        startTime: "10:00",
        reference: "REF-1",
        price: "25 €",
        duration: 30,
        reason: "Prueba",
        address: "Calle 1",
        phone: "600",
        email: "hola@example.test",
        url: "https://example.test",
      });
      assert.ok(rendered.subject.includes("REF-1"));
      assert.ok(rendered.text.includes("Ana"));
      assert.ok(rendered.html.startsWith("<p>"));
    }
  }

  const es = renderNotificationTemplate("booking_confirmed", "es", {
    reference: "R-1",
    customerName: "Ana",
  });
  assert.match(es.subject, /Reserva confirmada/);
  const en = renderNotificationTemplate("booking_confirmed", "en", {
    reference: "R-1",
    customerName: "Ana",
  });
  assert.match(en.subject, /Booking confirmed/);
});

test("renderNotificationTemplate: escape HTML, párrafos y variables no permitidas", () => {
  const rendered = renderNotificationTemplate(
    {
      subject: "Hola {{customerName}}",
      bodyText: "Hola {{customerName}}\n\nSegunda línea\nTercera {{reference}}",
    },
    {
      customerName: "<script>alert(1)</script>",
      reference: "R&1",
      password: "no-debe-salir",
    },
  );
  assert.equal(rendered.text.includes("no-debe-salir"), false);
  assert.equal(rendered.subject, "Hola <script>alert(1)</script>");
  assert.ok(rendered.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(rendered.html.includes("R&amp;1"));
  assert.ok(rendered.html.includes("<p>"));
  assert.ok(rendered.html.includes("<br>"));

  assert.throws(
    () =>
      renderNotificationTemplate(
        { subject: "Hola {{password}}", bodyText: "x" },
        { password: "secreto" },
      ),
    NotificationTemplateError,
  );
  assert.throws(
    () => validateTemplatePlaceholders("{{token}}"),
    NotificationTemplateError,
  );
  assert.ok(ALLOWED_TEMPLATE_VARIABLES.includes("reference"));
});

test("preferencias: defaults true en service/security y false en marketing", () => {
  assert.equal(defaultNotificationPreferenceEnabled("service", "email"), true);
  assert.equal(defaultNotificationPreferenceEnabled("security", "in_app"), true);
  assert.equal(defaultNotificationPreferenceEnabled("marketing", "email"), false);
  assert.equal(defaultNotificationPreferenceEnabled("marketing", "in_app"), false);
});

test("recordatorios: ventana, precondición de creación y dedupe por offset", () => {
  const now = new Date("2027-01-01T10:00:00.000Z");
  const startsSoon = new Date(now.getTime() + 20 * 60_000);
  const createdLongAgo = new Date(now.getTime() - 10 * 86_400_000);

  assert.equal(
    isReminderDue({
      startsAt: startsSoon,
      createdAt: createdLongAgo,
      offsetMinutes: 30,
      now,
    }),
    true,
  );
  // 1440 min antes sería 4 h atrás: fuera de la ventana de recuperación de 60 min.
  assert.equal(
    isReminderDue({
      startsAt: startsSoon,
      createdAt: createdLongAgo,
      offsetMinutes: 1440,
      now,
    }),
    false,
  );
  // Offset futuro aún no toca.
  assert.equal(
    isReminderDue({
      startsAt: startsSoon,
      createdAt: createdLongAgo,
      offsetMinutes: 10,
      now,
    }),
    false,
  );

  // Reserva creada 30 min antes: solo el offset 30 es válido; 1440 ya pasó.
  const starts = new Date(now.getTime() + 20 * 60_000);
  const createdAt = new Date(starts.getTime() - 30 * 60_000);
  assert.equal(
    isReminderDue({ startsAt: starts, createdAt, offsetMinutes: 30, now }),
    true,
  );
  assert.equal(
    isReminderDue({ startsAt: starts, createdAt, offsetMinutes: 1440, now }),
    false,
  );
  assert.deepEqual([...DEFAULT_REMINDER_OFFSETS_MINUTES], [1440, 30]);
  assert.equal(
    reminderDedupeKey({ id: "b1", startsAt: starts }, 30),
    `b1:reminder:${starts.toISOString()}`,
  );
  assert.notEqual(
    reminderDedupeKey({ id: "b1", startsAt: starts }, 45),
    reminderDedupeKey({ id: "b1", startsAt: starts }, 30),
  );
  assert.match(reminderDedupeKey({ id: "b1", startsAt: starts }, 45), /:45:/);
});

test("proveedor email: selección, demo, outbox y resultado sin tokens", async () => {
  assert.equal(EMAIL_PROVIDER_TIMEOUT_MS, 15_000);
  assert.equal(EMAIL_DELIVERY_SEMANTICS, "at-least-once");
  assert.equal(
    resolveEmailProvider({ DEMO_MODE: "true", RESEND_API_KEY: "x" })?.name,
    "demo",
  );
  assert.equal(
    resolveEmailProvider({
      RESEND_API_KEY: "re_test",
      EMAIL_FROM: "no-reply@example.test",
    })?.name,
    "resend",
  );
  assert.equal(
    resolveEmailProvider({
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "2525",
      SMTP_USER: "u",
      SMTP_PASS: "p",
    })?.name,
    "smtp",
  );
  assert.equal(
    resolveEmailProvider({ SMTP_URL: "smtps://u:p@smtp.example.test:465" })?.name,
    "smtp",
  );
  assert.equal(resolveEmailProvider({}), null);
  assert.equal(
    resolveEmailProvider({ EMAIL_OUTBOX: ".local-outbox" })?.name,
    "outbox",
  );
  assert.equal(
    resolveEmailProvider({ EMAIL_OUTBOX: ".local-outbox", NODE_ENV: "production" }),
    null,
  );
  assert.equal(
    resolveEmailProvider({
      EMAIL_OUTBOX: ".local-outbox",
      NODE_ENV: "production",
      EMAIL_OUTBOX_ALLOW_PRODUCTION: "true",
    })?.name,
    "outbox",
  );

  const dir = mkdtempSync(join(tmpdir(), "notif-email-unit-"));
  try {
    const provider = createOutboxEmailProvider(dir);
    const result = await provider.send({
      to: "x@example.test",
      subject: "Asunto",
      text: "Texto",
    });
    assert.equal(result.provider, "outbox");
    assert.ok(result.providerMessageId);
    const files = readdirSync(dir);
    assert.equal(files.length, 1);
    const saved = JSON.parse(readFileSync(join(dir, files[0]!), "utf8")) as {
      to: string;
    };
    assert.equal(saved.to, "x@example.test");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  let seenAuth = "";
  const resend = createResendEmailProvider(
    { RESEND_API_KEY: "re_secret_key", EMAIL_FROM: "no-reply@example.test" },
    (async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenAuth = new Headers(init?.headers).get("Authorization") ?? "";
      return new Response(JSON.stringify({ id: "mail-123" }), { status: 200 });
    }) as typeof fetch,
  );
  const resendResult = await resend.send({
    to: "x@example.test",
    subject: "Asunto",
    text: "Texto",
  });
  assert.equal(seenAuth, "Bearer re_secret_key");
  assert.deepEqual(resendResult, { provider: "resend", providerMessageId: "mail-123" });
  assert.equal(JSON.stringify(resendResult).includes("re_secret_key"), false);
  await assert.rejects(
    createResendEmailProvider(
      { RESEND_API_KEY: "re_secret_key", EMAIL_FROM: "no-reply@example.test" },
      (async () =>
        new Response("token=abc", { status: 500 })) as typeof fetch,
    ).send({ to: "x@example.test", subject: "x", text: "y" }),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes("HTTP 500") &&
      !error.message.includes("re_secret_key") &&
      !error.message.includes("token=abc"),
  );
});
