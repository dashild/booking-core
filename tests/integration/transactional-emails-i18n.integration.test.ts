import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Prisma } from "@prisma/client";

import {
  sendAccountMergeConfirmationEmail,
  sendCustomerClaimCodeEmail,
  sendCustomerInvitationMessage,
  sendPasswordResetMessage,
  sendTeamInvitationMessage,
  sendVerificationEmailMessage,
} from "../../src/lib/account-emails";
import {
  sendGuestAccessMessage,
  sendGuestVerificationMessage,
} from "../../src/lib/guest-emails";
import { sendBeneficiaryVerificationMessage } from "../../src/lib/beneficiary-emails";
import { prisma } from "../../src/lib/prisma";

interface OutboxMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

function readMessages(outbox: string): OutboxMessage[] {
  return readdirSync(outbox)
    .filter((name) => name.endsWith(".json"))
    .map((name) =>
      JSON.parse(readFileSync(join(outbox, name), "utf8")) as OutboxMessage,
    );
}

function messageFor(
  outbox: string,
  to: string,
  subjectPart: string,
): OutboxMessage {
  const found = readMessages(outbox).filter(
    (message) => message.to === to && message.subject.includes(subjectPart),
  );
  assert.equal(
    found.length,
    1,
    `Esperaba 1 correo para ${to} con asunto «${subjectPart}», encontrados ${found.length}`,
  );
  return found[0]!;
}

async function createCustomer(input: {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  locale?: string | null;
  userId?: string;
  preference?: { create: { locale: string } };
}) {
  const customer = await prisma.customer.create({
    data: {
      firstName: input.firstName,
      lastName: input.lastName,
      locale: input.locale ?? null,
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.preference ? { preference: input.preference } : {}),
    },
  });
  await prisma.customerContact.createMany({
    data: [
      {
        customerId: customer.id,
        type: "phone",
        value: input.phone,
        isPrimary: true,
      },
      {
        customerId: customer.id,
        type: "email",
        value: input.email,
        isPrimary: true,
      },
    ],
  });
  return { ...customer, email: input.email, phone: input.phone };
}

test("emails de cuenta ES/EN: precedencia de locale, lang, escapes y sin tokens en logs/auditoría", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
  });
  const previousEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    EMAIL_OUTBOX: process.env.EMAIL_OUTBOX,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_URL: process.env.SMTP_URL,
  };
  const outbox = mkdtempSync(join(tmpdir(), "tx-account-emails-"));
  const suffix = randomUUID().slice(0, 8);
  const createdCustomers: string[] = [];
  const createdUsers: string[] = [];
  const originalConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
  };
  const capturedLogs: string[] = [];
  for (const method of ["log", "info", "warn", "error"] as const) {
    console[method] = (...args: unknown[]) => {
      capturedLogs.push(args.map((arg) => String(arg)).join(" "));
    };
  }
  const tokenValues = [
    "SECRET_RESET_TOKEN",
    "SECRET_VERIFY_TOKEN",
    "SECRET_INVITE_TOKEN",
    "SECRET_TEAM_TOKEN",
    "SECRET_CLAIM_CODE",
    "SECRET_MERGE_CODE",
  ];

  try {
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: {
        name: "Norte Test",
        locale: "es-ES",
        timezone: "Europe/Madrid",
        currency: "EUR",
      },
      create: {
        id: 1,
        name: "Norte Test",
        locale: "es-ES",
        timezone: "Europe/Madrid",
        currency: "EUR",
      },
    });
    process.env.EMAIL_OUTBOX = outbox;
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_URL;

    const englishUser = await prisma.user.create({
      data: {
        id: randomUUID(),
        name: "Ana English",
        email: `en-user-${suffix}@example.test`,
        emailVerified: true,
        role: "customer",
        // Customer.locale debe ganar a este locale del usuario.
        locale: "es",
      },
    });
    createdUsers.push(englishUser.id);
    const englishCustomer = await createCustomer({
      firstName: "Ana",
      lastName: "English",
      phone: "+346100001001",
      email: `en-customer-${suffix}@example.test`,
      locale: "en",
      userId: englishUser.id,
    });
    createdCustomers.push(englishCustomer.id);

    const staffUser = await prisma.user.create({
      data: {
        id: randomUUID(),
        name: "Sam Staff",
        email: `staff-en-${suffix}@example.test`,
        emailVerified: false,
        role: "staff",
        locale: "en",
      },
    });
    createdUsers.push(staffUser.id);

    const prefCustomer = await createCustomer({
      firstName: "Pref",
      lastName: "English",
      phone: "+346100001002",
      email: `pref-en-${suffix}@example.test`,
      locale: null,
      preference: { create: { locale: "en" } },
    });
    createdCustomers.push(prefCustomer.id);

    const spanishUser = await prisma.user.create({
      data: {
        id: randomUUID(),
        name: "Elena Spanish",
        email: `es-user-${suffix}@example.test`,
        emailVerified: true,
        role: "customer",
        locale: "es",
      },
    });
    createdUsers.push(spanishUser.id);
    const spanishCustomer = await createCustomer({
      firstName: "Elena",
      lastName: "Spanish",
      phone: "+346100001003",
      email: `es-customer-${suffix}@example.test`,
      locale: "es",
      userId: spanishUser.id,
    });
    createdCustomers.push(spanishCustomer.id);

    const auditBefore = await prisma.auditEvent.count();

    // --- Inglés por Customer.locale (aunque User.locale sea es y negocio es-ES)
    await sendPasswordResetMessage(
      { email: englishCustomer.email!, name: "Ana", id: englishUser.id },
      "https://example.test/reset?token=SECRET_RESET_TOKEN",
    );
    const resetEn = messageFor(outbox, englishCustomer.email!, "Reset your password");
    assert.match(resetEn.subject, /Reset your password · Norte Test/);
    assert.match(resetEn.text, /Hello Ana:/);
    assert.match(resetEn.text, /We received a request to reset the password/);
    assert.ok(resetEn.html?.includes('lang="en"'));
    assert.ok(resetEn.html?.includes("Choose a new password"));

    await sendVerificationEmailMessage(
      { email: englishCustomer.email!, name: "Ana" },
      "https://example.test/verify?token=SECRET_VERIFY_TOKEN",
    );
    const verifyEn = messageFor(outbox, englishCustomer.email!, "Verify your email");
    assert.match(verifyEn.subject, /Verify your email · Norte Test/);
    assert.match(verifyEn.text, /Confirm your email to activate your account/);
    assert.ok(verifyEn.html?.includes('lang="en"'));

    await sendCustomerInvitationMessage(
      { email: englishCustomer.email!, name: "Ana" },
      "https://example.test/accept?token=SECRET_INVITE_TOKEN",
    );
    const inviteEn = messageFor(outbox, englishCustomer.email!, "Activate your account");
    assert.match(inviteEn.subject, /Activate your account · Norte Test/);
    assert.match(inviteEn.text, /has created an account for you/);
    assert.ok(inviteEn.html?.includes('lang="en"'));
    assert.ok(inviteEn.html?.includes("Create my password"));

    // --- Equipo en inglés por User.locale (sin Customer)
    await sendTeamInvitationMessage(
      { email: staffUser.email, name: "Sam", userId: staffUser.id },
      "https://example.test/accept?token=SECRET_TEAM_TOKEN",
      "staff",
    );
    const teamEn = messageFor(outbox, staffUser.email, "Activate your team account");
    assert.match(teamEn.subject, /Activate your team account · Norte Test/);
    assert.match(teamEn.text, /panel access as Professional/);
    assert.ok(teamEn.html?.includes('lang="en"'));

    // --- Preferencia del cliente (CustomerPreference.locale) gana al negocio
    await sendVerificationEmailMessage(
      { email: prefCustomer.email!, name: "Pref" },
      "https://example.test/verify?token=pref",
    );
    const prefMessage = messageFor(outbox, prefCustomer.email!, "Verify your email");
    assert.match(prefMessage.text, /Hello Pref:/);

    // --- Español exacto para destinatario es
    await sendVerificationEmailMessage(
      { email: spanishCustomer.email!, name: "Elena" },
      "https://example.test/verify?token=es",
    );
    const verifyEs = messageFor(outbox, spanishCustomer.email!, "Verifica tu correo");
    assert.equal(verifyEs.subject, "Verifica tu correo · Norte Test");
    assert.match(verifyEs.text, /^Hola Elena:/);
    assert.ok(verifyEs.text.includes("Confirma tu correo para activar tu cuenta en Norte Test."));
    assert.ok(verifyEs.html?.includes('lang="es"'));

    await sendCustomerInvitationMessage(
      { email: spanishCustomer.email!, name: "Elena" },
      "https://example.test/aceptar?token=es",
    );
    const inviteEs = messageFor(outbox, spanishCustomer.email!, "Activa tu cuenta · Norte Test");
    assert.equal(inviteEs.subject, "Activa tu cuenta · Norte Test");
    assert.ok(inviteEs.text.includes("te ha creado una cuenta para reservar y gestionar tus citas."));

    await sendTeamInvitationMessage(
      { email: spanishCustomer.email!, name: "Elena" },
      "https://example.test/aceptar?token=team-es",
      "receptionist",
    );
    const teamEs = messageFor(outbox, spanishCustomer.email!, "Activa tu cuenta de equipo");
    assert.equal(teamEs.subject, "Activa tu cuenta de equipo · Norte Test");
    assert.match(teamEs.text, /acceso al panel como Recepción/);

    await sendPasswordResetMessage(
      { email: spanishCustomer.email!, name: "Elena" },
      "https://example.test/reset?token=es",
    );
    const resetEs = messageFor(outbox, spanishCustomer.email!, "Restablece tu contraseña");
    assert.equal(resetEs.subject, "Restablece tu contraseña · Norte Test");
    assert.ok(resetEs.text.includes("Hemos recibido una solicitud para restablecer la contraseña"));

    // --- Códigos de claim/merge: ES y EN, escapado HTML y URLs con query
    await sendCustomerClaimCodeEmail({
      email: spanishCustomer.email!,
      name: "<b>Elena</b>",
      code: "SECRET_CLAIM_CODE",
      expiresMinutes: 15,
    });
    const claimEs = messageFor(outbox, spanishCustomer.email!, "Código para reclamar tu historial");
    assert.equal(claimEs.subject, "Código para reclamar tu historial · Norte Test");
    assert.ok(claimEs.text.includes("Código: SECRET_CLAIM_CODE"));
    assert.ok(claimEs.html?.includes("&lt;b&gt;Elena&lt;/b&gt;"));
    assert.equal(claimEs.html?.includes("<b>Elena</b>"), false);
    assert.ok(claimEs.html?.includes('lang="es"'));

    await sendAccountMergeConfirmationEmail({
      email: englishCustomer.email!,
      name: "Ana",
      code: "SECRET_MERGE_CODE",
      verificationId: "verif-1",
      expiresMinutes: 20,
    });
    const mergeEn = messageFor(outbox, englishCustomer.email!, "Confirm the account merge");
    assert.equal(mergeEn.subject, "Confirm the account merge · Norte Test");
    assert.ok(mergeEn.text.includes("Code: SECRET_MERGE_CODE"));
    assert.ok(mergeEn.html?.includes("verificationId=verif-1"));
    assert.ok(mergeEn.html?.includes('lang="en"'));

    // Override explícito de locale para un destinatario español.
    await sendVerificationEmailMessage(
      { email: spanishCustomer.email!, name: "Elena" },
      "https://example.test/verify?token=override",
      "en",
    );
    const overrideEn = messageFor(outbox, spanishCustomer.email!, "Verify your email");
    assert.match(overrideEn.text, /Hello Elena:/);

    // Ningún email transaccional debe escribir auditoría ni volcar tokens a logs.
    assert.equal(await prisma.auditEvent.count(), auditBefore);
    for (const token of tokenValues) {
      assert.equal(
        capturedLogs.some((line) => line.includes(token)),
        false,
        `El token ${token} apareció en logs`,
      );
    }
  } finally {
    for (const method of ["log", "info", "warn", "error"] as const) {
      console[method] = originalConsole[method];
    }
    await prisma.customer.deleteMany({
      where: { id: { in: createdCustomers } },
    });
    await prisma.user.deleteMany({ where: { id: { in: createdUsers } } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(outbox, { recursive: true, force: true });
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: restore as Prisma.BusinessSettingsUncheckedUpdateInput,
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
});

test("emails de invitado ES/EN: negocio como fallback, lang, enlace/OTP y escapes", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
  });
  const previousEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    EMAIL_OUTBOX: process.env.EMAIL_OUTBOX,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_URL: process.env.SMTP_URL,
  };
  const outbox = mkdtempSync(join(tmpdir(), "tx-guest-emails-"));
  const suffix = randomUUID().slice(0, 8);
  const createdCustomers: string[] = [];
  try {
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: {
        name: "Norte Guest",
        locale: "en-US",
        timezone: "Europe/Madrid",
        currency: "EUR",
      },
      create: {
        id: 1,
        name: "Norte Guest",
        locale: "en-US",
        timezone: "Europe/Madrid",
        currency: "EUR",
      },
    });
    process.env.EMAIL_OUTBOX = outbox;
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_URL;

    const guestEn = await createCustomer({
      firstName: "Guest",
      lastName: "EN",
      phone: "+346100002001",
      email: `guest-en-${suffix}@example.test`,
      locale: null,
    });
    createdCustomers.push(guestEn.id);
    const guestEs = await createCustomer({
      firstName: "Guest",
      lastName: "ES",
      phone: "+346100002002",
      email: `guest-es-${suffix}@example.test`,
      locale: "es",
    });
    createdCustomers.push(guestEs.id);
    const guestLinkEn = await createCustomer({
      firstName: "Guest",
      lastName: "LinkEN",
      phone: "+346100002003",
      email: `guest-link-en-${suffix}@example.test`,
      locale: "en",
    });
    createdCustomers.push(guestLinkEn.id);

    // Acceso invitado EN por fallback del negocio (en-US).
    await sendGuestAccessMessage({
      email: guestEn.email!,
      name: "Guest <EN>",
      reference: "REF-EN",
      accessToken: "SECRET_GUEST_TOKEN_EN",
    });
    const accessEn = messageFor(outbox, guestEn.email!, "Manage your booking");
    assert.match(accessEn.subject, /Manage your booking · Norte Guest/);
    assert.match(accessEn.text, /^Hello Guest <EN>:/);
    assert.ok(accessEn.text.includes("Your booking REF-EN is registered."));
    assert.ok(accessEn.html?.includes('lang="en"'));
    assert.ok(accessEn.html?.includes("Guest &lt;EN&gt;"));
    assert.ok(accessEn.html?.includes("Manage my booking"));

    // Verificación EN por enlace, escapes y lang.
    await sendGuestVerificationMessage({
      email: guestLinkEn.email!,
      name: "Link <Guest>",
      reference: "REF-LINK",
      method: "link",
      verificationToken: "SECRET_VERIFY_LINK",
      accessToken: "SECRET_ACCESS_LINK",
    });
    const verifyLinkEn = messageFor(outbox, guestLinkEn.email!, "Verify your booking");
    assert.match(verifyLinkEn.subject, /Verify your booking · Norte Guest/);
    assert.ok(verifyLinkEn.text.includes("Open this temporary link (expires in 30 minutes):"));
    assert.ok(verifyLinkEn.html?.includes("verification link"));
    assert.ok(verifyLinkEn.html?.includes("Link &lt;Guest&gt;"));
    assert.ok(verifyLinkEn.html?.includes('lang="en"'));

    // Verificación ES por OTP con literales exactos.
    await sendGuestVerificationMessage({
      email: guestEs.email!,
      name: "Invitada",
      reference: "REF-ES",
      method: "otp",
      code: "123456",
      accessToken: "SECRET_ACCESS_ES",
    });
    const verifyOtpEs = messageFor(outbox, guestEs.email!, "Verifica tu reserva");
    assert.equal(verifyOtpEs.subject, "Verifica tu reserva · Norte Guest");
    assert.ok(verifyOtpEs.text.startsWith("Hola Invitada:"));
    assert.ok(verifyOtpEs.text.includes("Tu código de verificación es: 123456"));
    assert.ok(verifyOtpEs.text.includes("Introduce el código aquí (caduca en 30 minutos):"));
    assert.ok(verifyOtpEs.html?.includes('lang="es"'));
    assert.ok(verifyOtpEs.html?.includes("Tu código de verificación es <strong>123456</strong>"));

    // Acceso invitado ES exacto.
    await sendGuestAccessMessage({
      email: guestEs.email!,
      name: "Invitada",
      reference: "REF-ES",
      accessToken: "SECRET_GUEST_TOKEN_ES",
    });
    const accessEs = messageFor(outbox, guestEs.email!, "Gestiona tu reserva");
    assert.equal(accessEs.subject, "Gestiona tu reserva · Norte Guest");
    assert.ok(accessEs.text.startsWith("Hola Invitada:"));
    assert.ok(accessEs.text.includes("Tu reserva REF-ES está registrada."));
    assert.ok(accessEs.html?.includes("Gestionar mi reserva"));
    assert.ok(accessEs.html?.includes('lang="es"'));

    // Verificación OTP EN.
    await sendGuestVerificationMessage({
      email: guestEn.email!,
      name: "Guest",
      reference: "REF-OTP-EN",
      method: "otp",
      code: "654321",
      accessToken: "SECRET_ACCESS_EN_OTP",
    });
    const verifyOtpEn = messageFor(outbox, guestEn.email!, "Verify your booking");
    assert.ok(verifyOtpEn.text.includes("Your verification code is: 654321"));
    assert.ok(verifyOtpEn.text.includes("Enter the code here (expires in 30 minutes):"));
    assert.ok(verifyOtpEn.html?.includes('lang="en"'));
  } finally {
    await prisma.customer.deleteMany({
      where: { id: { in: createdCustomers } },
    });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(outbox, { recursive: true, force: true });
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: restore as Prisma.BusinessSettingsUncheckedUpdateInput,
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
});

test("beneficiarios ES/EN: destinatario conocido, fallback de negocio, TTL y escapes", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousEnv = Object.fromEntries(
    ["RESEND_API_KEY", "EMAIL_FROM", "EMAIL_OUTBOX", "SMTP_HOST", "SMTP_URL", "BETTER_AUTH_URL"]
      .map((key) => [key, process.env[key]]),
  );
  const outbox = mkdtempSync(join(tmpdir(), "tx-beneficiary-emails-"));
  const suffix = randomUUID().slice(0, 8);
  const customers: string[] = [];
  try {
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: { name: "Negocio <&>", locale: "es-ES", timezone: "Europe/Madrid", currency: "EUR" },
      create: { id: 1, name: "Negocio <&>", locale: "es-ES", timezone: "Europe/Madrid", currency: "EUR" },
    });
    process.env.EMAIL_OUTBOX = outbox;
    process.env.BETTER_AUTH_URL = "https://example.test";
    for (const key of ["RESEND_API_KEY", "EMAIL_FROM", "SMTP_HOST", "SMTP_URL"]) delete process.env[key];

    const knownEn = await createCustomer({
      firstName: "Known", lastName: "English", phone: "+346100003001",
      email: `beneficiary-en-${suffix}@example.test`, locale: "en",
    });
    customers.push(knownEn.id);
    const knownEs = await createCustomer({
      firstName: "Known", lastName: "Spanish", phone: "+346100003002",
      email: `beneficiary-es-${suffix}@example.test`, locale: "es",
    });
    customers.push(knownEs.id);

    const send = async (email: string, locale?: string) => {
      await sendBeneficiaryVerificationMessage({
        email, firstName: `<Ana & "A">`, lastName: "O'Neil",
        reference: "REF<&\"'", token: "token/?&", locale,
      });
    };
    const check = (email: string, language: "es" | "en") => {
      const english = language === "en";
      const message = messageFor(outbox, email, english ? "Confirm your appointment" : "Confirma tu cita");
      assert.equal(message.subject, `${english ? "Confirm your appointment" : "Confirma tu cita"} · Negocio <&>`);
      assert.ok(message.text.includes(english ? 'Hello <Ana & "A"> O\'Neil:' : 'Hola <Ana & "A"> O\'Neil:'));
      assert.ok(message.text.includes(english ? "expires in 7 days, single use" : "caduca en 7 días, un solo uso"));
      assert.ok(message.text.includes("https://example.test/reservar/beneficiario/token%2F%3F%26"));
      assert.ok(message.html?.includes(`lang="${language}"`));
      assert.ok(message.html?.includes("&lt;Ana &amp; &quot;A&quot;&gt; O&#39;Neil"));
      assert.ok(message.html?.includes("Negocio &lt;&amp;&gt;"));
      assert.ok(message.html?.includes("REF&lt;&amp;&quot;&#39;"));
      assert.ok(message.html?.includes(english ? "expires in 7 days and can be used once" : "caduca en 7 días y solo puede usarse una vez"));
      assert.ok(message.html?.includes('href="https://example.test/reservar/beneficiario/token%2F%3F%26"'));
    };

    // Cliente EN prevalece sobre negocio ES; dirección desconocida usa negocio ES.
    await send(knownEn.email);
    check(knownEn.email, "en");
    const unknownEs = `beneficiary-unknown-es-${suffix}@example.test`;
    await send(unknownEs);
    check(unknownEs, "es");

    await prisma.businessSettings.update({ where: { id: 1 }, data: { locale: "en-US" } });
    // Cliente ES prevalece sobre negocio EN; dirección desconocida usa negocio EN.
    await send(knownEs.email);
    check(knownEs.email, "es");
    const unknownEn = `beneficiary-unknown-en-${suffix}@example.test`;
    await send(unknownEn);
    check(unknownEn, "en");
    const override = `beneficiary-override-${suffix}@example.test`;
    await send(override, "es");
    check(override, "es");
  } finally {
    await prisma.customer.deleteMany({ where: { id: { in: customers } } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(outbox, { recursive: true, force: true });
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id; void createdAt; void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 }, data: restore as Prisma.BusinessSettingsUncheckedUpdateInput,
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
});
