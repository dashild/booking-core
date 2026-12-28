import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Prisma } from "@prisma/client";

import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  NotificationTemplateError,
  ensureDefaultTemplates,
  listNotificationTemplates,
  previewNotificationTemplate,
  restoreNotificationTemplate,
  saveNotificationTemplate,
} from "../../src/domain/notification-templates";
import {
  isNotificationEnabled,
  resolveRecipientLocale,
  setNotificationPreference,
  updateCustomerNotificationPreferences,
} from "../../src/domain/notification-preferences";
import {
  createNotificationReminderRule,
  deleteNotificationReminderRule,
  ensureDefaultReminderRules,
  updateNotificationReminderRule,
} from "../../src/domain/notification-reminders";
import { PermissionDeniedError } from "../../src/domain/rbac";
import {
  deliverPendingNotifications,
  notifyBookingCreated,
  processDueBookingReminders,
  queueBookingNotification,
} from "../../src/lib/booking-notifications";
import {
  countUnread,
  createInternalNotification,
  dismissInternalNotification,
  listInternalNotifications,
  markAllRead,
  markInternalNotificationRead,
} from "../../src/lib/notification-internal";
import { prisma } from "../../src/lib/prisma";

async function createUser(role: "owner" | "staff" | "customer", label: string) {
  const suffix = randomUUID().slice(0, 8);
  return prisma.user.create({
    data: {
      id: randomUUID(),
      name: `${label} ${suffix}`,
      email: `${label.toLowerCase()}-${suffix}@example.test`,
      emailVerified: true,
      role,
    },
    select: { id: true, role: true, email: true },
  });
}

async function createTestCustomer(input: {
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

async function createFixture() {
  const suffix = randomUUID().slice(0, 8);
  const service = await prisma.service.create({
    data: {
      name: `Notif H4 servicio ${suffix}`,
      slug: `notif-h4-${suffix}`,
      priceCents: 2000,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Staff",
      lastName: suffix,
    },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id, enabled: true },
  });
  const customer = await createTestCustomer({
    firstName: "Cliente",
    lastName: suffix,
    phone: `+3463${Math.floor(1000000 + Math.random() * 8999999)}`,
    email: `h4-${suffix}@example.test`,
  });
  return { suffix, service, staff, customer };
}

async function createBooking(input: {
  serviceId: string;
  staffId: string;
  customerId: string;
  startsAt: Date;
  createdAt?: Date;
  status?: "pending" | "confirmed";
  priceCents?: number;
}) {
  const endsAt = new Date(input.startsAt.getTime() + 30 * 60_000);
  const status = input.status ?? "confirmed";
  const pair =
    status === "pending"
      ? { commercialStatus: "pending" as const, fulfillmentStatus: "scheduled" as const }
      : { commercialStatus: "confirmed" as const, fulfillmentStatus: "scheduled" as const };
  return prisma.booking.create({
    data: {
      reference: `H4-${randomUUID().slice(0, 10).toUpperCase()}`,
      customerId: input.customerId,
      currency: "EUR",
      policySnapshot: {},
      priceCents: input.priceCents ?? 2000,
      source: "manual",
      commercialStatus: pair.commercialStatus,
      fulfillmentStatus: pair.fulfillmentStatus,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      items: {
        create: {
          serviceId: input.serviceId,
          staffId: input.staffId,
          order: 1,
          startsAt: input.startsAt,
          endsAt,
          durationMinutes: 30,
          priceCents: input.priceCents ?? 2000,
          currency: "EUR",
          policySnapshot: {},
          fulfillment: pair.fulfillmentStatus,
          serviceNameSnapshot: "Servicio H4",
          staffNameSnapshot: "Staff H4",
        },
      },
    },
  });
}

test("H4 plantillas versionadas, permisos, auditoría, preferencias e internas", async () => {
  const owner = await createUser("owner", "notif-owner");
  const customerUser = await createUser("customer", "notif-customer");
  const suffix = randomUUID().slice(0, 8);
  const customerEmail = `prefs-${suffix}@example.test`;
  const customerPhone = "+346100000001";
  const customer = await createTestCustomer({
    firstName: "Lucía",
    lastName: suffix,
    phone: customerPhone,
    email: customerEmail,
    locale: "en",
    userId: customerUser.id,
  });
  const customerFallback = await createTestCustomer({
    firstName: "Sin",
    lastName: "Locale",
    phone: "+346100000002",
    email: `fallback-${suffix}@example.test`,
    locale: null,
  });
  try {
    const firstSeed = await ensureDefaultTemplates();
    const secondSeed = await ensureDefaultTemplates();
    assert.ok(firstSeed.created + firstSeed.existing >= 10);
    assert.equal(secondSeed.created, 0);
    assert.equal(
      await prisma.notificationTemplate.count({ where: { channel: "email" } }),
      10,
    );

    const templates = await listNotificationTemplates({ actorUserId: owner.id });
    assert.equal(templates.length, 10);
    await assert.rejects(
      () => listNotificationTemplates({ actorUserId: customerUser.id }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );

    // Guardar crea una nueva versión atómica y audita sin PII.
    const saved = await saveNotificationTemplate({
      actorUserId: owner.id,
      key: "booking_confirmed",
      locale: "es-ES",
      subject: "Confirmada {{reference}} · {{customerName}}",
      bodyText: "Hola {{customerName}}\n\nTu reserva {{reference}} está lista.",
    });
    assert.equal(saved.version, 2);
    assert.equal(saved.locale, "es");
    const savedVersion = await prisma.notificationTemplateVersion.findUnique({
      where: {
        templateKey_locale_channel_version: {
          templateKey: "booking_confirmed",
          locale: "es",
          channel: "email",
          version: 2,
        },
      },
    });
    assert.ok(savedVersion);
    assert.equal(savedVersion.subject, "Confirmada {{reference}} · {{customerName}}");

    await assert.rejects(
      () =>
        saveNotificationTemplate({
          actorUserId: owner.id,
          key: "booking_confirmed",
          locale: "es",
          subject: "Hola {{password}}",
          bodyText: "Cuerpo",
        }),
      (error: unknown) => error instanceof NotificationTemplateError,
    );

    const preview = await previewNotificationTemplate({
      actorUserId: owner.id,
      key: "booking_confirmed",
      locale: "es",
      variables: { customerName: "<b>Ana</b>", reference: "R&1" },
    });
    assert.ok(preview.html.includes("&lt;b&gt;Ana&lt;/b&gt;"));
    assert.ok(preview.html.includes("R&amp;1"));
    assert.ok(preview.html.includes("<p>"));
    assert.ok(preview.subject.includes("R&1"));

    const restoredVersion = await restoreNotificationTemplate({
      actorUserId: owner.id,
      key: "booking_confirmed",
      locale: "es",
      version: 1,
    });
    assert.equal(restoredVersion.version, 3);
    const v1 = await prisma.notificationTemplateVersion.findUniqueOrThrow({
      where: {
        templateKey_locale_channel_version: {
          templateKey: "booking_confirmed",
          locale: "es",
          channel: "email",
          version: 1,
        },
      },
    });
    assert.equal(restoredVersion.subject, v1.subject);
    const restoredDefault = await restoreNotificationTemplate({
      actorUserId: owner.id,
      key: "booking_confirmed",
      locale: "es",
      restoreDefault: true,
    });
    assert.equal(restoredDefault.version, 4);
    assert.equal(
      restoredDefault.subject,
      DEFAULT_NOTIFICATION_TEMPLATES.booking_confirmed!.es.subject,
    );
    const templateAudits = await prisma.auditEvent.findMany({
      where: {
        entityId: saved.id,
        eventType: {
          in: ["notification.template_updated", "notification.template_restored"],
        },
      },
    });
    assert.ok(templateAudits.length >= 2);
    const templateAuditJson = JSON.stringify(templateAudits);
    assert.equal(templateAuditJson.includes(customerEmail), false);
    assert.equal(templateAuditJson.includes("Hola {{customerName}}"), false);

    // Locale del destinatario independiente del panel/negocio.
    assert.equal(
      await resolveRecipientLocale({
        customerId: customer.id,
        businessLocale: "es-ES",
      }),
      "en",
    );
    assert.equal(
      await resolveRecipientLocale({
        customerId: customerFallback.id,
        businessLocale: "en-US",
      }),
      "en",
    );
    assert.equal(
      await resolveRecipientLocale({
        customerId: customerFallback.id,
        businessLocale: "es-ES",
      }),
      "es",
    );

    // Preferencias: defaults, opt-out, esencial y auditoría sin PII.
    assert.equal(
      await isNotificationEnabled({
        customerId: customer.id,
        category: "service",
        channel: "email",
      }),
      true,
    );
    assert.equal(
      await isNotificationEnabled({
        customerId: customer.id,
        category: "security",
        channel: "in_app",
      }),
      true,
    );
    assert.equal(
      await isNotificationEnabled({
        customerId: customer.id,
        category: "marketing",
        channel: "email",
      }),
      false,
    );
    await setNotificationPreference({
      customerId: customer.id,
      category: "service",
      channel: "email",
      enabled: false,
      actorUserId: owner.id,
    });
    assert.equal(
      await isNotificationEnabled({
        customerId: customer.id,
        category: "service",
        channel: "email",
      }),
      false,
    );
    assert.equal(
      await isNotificationEnabled({
        customerId: customer.id,
        category: "service",
        channel: "email",
        essential: true,
      }),
      true,
    );
    const updatesBefore = await prisma.auditEvent.count({
      where: { eventType: "notification.preference_updated" },
    });
    await updateCustomerNotificationPreferences({
      customerId: customer.id,
      actorUserId: owner.id,
      changes: [
        { category: "marketing", channel: "email", enabled: true },
        { category: "service", channel: "in_app", enabled: false },
      ],
    });
    assert.equal(
      await prisma.auditEvent.count({
        where: { eventType: "notification.preference_updated" },
      }),
      updatesBefore + 1,
    );
    const prefAudit = await prisma.auditEvent.findFirstOrThrow({
      where: { eventType: "notification.preference_updated" },
      orderBy: { createdAt: "desc" },
    });
    const prefAuditJson = JSON.stringify(prefAudit);
    assert.equal(prefAuditJson.includes(customerEmail), false);
    assert.equal(prefAuditJson.includes(customerPhone), false);
    assert.equal(
      await isNotificationEnabled({
        customerId: customer.id,
        category: "marketing",
        channel: "email",
      }),
      true,
    );

    // Notificaciones internas: dedupe, lectura, contador y descarte.
    const dedupeKey = `internal-test:${suffix}`;
    const notificationId = await createInternalNotification({
      customerId: customer.id,
      kind: "test",
      title: "Aviso",
      body: "Contenido de prueba",
      dedupeKey,
    });
    assert.ok(notificationId);
    assert.equal(
      await createInternalNotification({
        customerId: customer.id,
        kind: "test",
        title: "Aviso",
        body: "Duplicado",
        dedupeKey,
      }),
      null,
    );
    await assert.rejects(() =>
      createInternalNotification({
        customerId: customer.id,
        kind: "test",
        title: "Token",
        body: "https://x/reserva/abcdefghijklmnopqrstuvwxyz?token=123",
      }),
    );
    assert.equal(
      (await listInternalNotifications({ customerId: customer.id }, { limit: 10 }))
        .length,
      1,
    );
    assert.equal(await countUnread({ customerId: customer.id }), 1);
    const readOk = await markInternalNotificationRead({
      id: notificationId!,
      customerId: customer.id,
      actorUserId: owner.id,
    });
    assert.equal(readOk, true);
    assert.equal(await countUnread({ customerId: customer.id }), 0);
    const secondId = await createInternalNotification({
      customerId: customer.id,
      kind: "test",
      title: "Aviso 2",
      body: "Otro contenido",
      dedupeKey: `internal-test-2:${suffix}`,
    });
    const thirdId = await createInternalNotification({
      customerId: customer.id,
      kind: "test",
      title: "Aviso 3",
      body: "Tercer contenido",
      dedupeKey: `internal-test-3:${suffix}`,
    });
    assert.ok(secondId && thirdId);
    assert.equal(await countUnread({ customerId: customer.id }), 2);
    assert.equal(await markAllRead({ customerId: customer.id }), 2);
    assert.equal(
      await markInternalNotificationRead({
        id: secondId!,
        customerId: "otro-cliente",
      }),
      false,
    );
    assert.equal(
      await dismissInternalNotification({
        id: thirdId!,
        customerId: customer.id,
      }),
      true,
    );
    assert.equal(
      (
        await listInternalNotifications(
          { customerId: customer.id },
          { includeDismissed: false, limit: 20 },
        )
      ).length,
      2,
    );
    assert.equal(
      (
        await listInternalNotifications(
          { customerId: customer.id },
          { includeDismissed: true, limit: 20 },
        )
      ).length,
      3,
    );
    assert.ok(
      await prisma.auditEvent.findFirst({
        where: { eventType: "notification.in_app_read" },
      }),
    );
  } finally {
    await prisma.customer.deleteMany({
      where: { id: { in: [customer.id, customerFallback.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, customerUser.id] } },
    });
    await prisma.notificationTemplate.deleteMany({
      where: { key: { in: Object.keys(DEFAULT_NOTIFICATION_TEMPLATES) } },
    });
  }
});

test("H4 email localizado ES/EN, outbox y avisos internos de reserva", async () => {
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
  const outbox = mkdtempSync(join(tmpdir(), "notif-h4-outbox-"));
  const owner = await createUser("owner", "mail-owner");
  const staffUser = await createUser("staff", "mail-staff");
  const fixture = await createFixture();
  const suffix = randomUUID().slice(0, 8);
  const customerEs = await createTestCustomer({
    firstName: "Elena",
    lastName: suffix,
    phone: "+346200000001",
    email: `es-${suffix}@example.test`,
    locale: "es",
  });
  const customerEn = await createTestCustomer({
    firstName: "Emma",
    lastName: suffix,
    phone: "+346200000002",
    email: `en-${suffix}@example.test`,
    locale: null,
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Staff",
      lastName: "Mail",
      email: `staff-mail-${suffix}@example.test`,
      userId: staffUser.id,
    },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: fixture.service.id, enabled: true },
  });
  const bookings: string[] = [];
  try {
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: {
        name: "Mail Business",
        locale: "en-US",
        timezone: "Europe/Madrid",
        currency: "EUR",
        email: "alertas@example.test",
      },
      create: {
        id: 1,
        name: "Mail Business",
        locale: "en-US",
        timezone: "Europe/Madrid",
        currency: "EUR",
        email: "alertas@example.test",
      },
    });
    process.env.EMAIL_OUTBOX = outbox;
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_URL;

    const now = new Date();
    const starts = new Date(now.getTime() + 5 * 86_400_000);
    const bookingEs = await createBooking({
      serviceId: fixture.service.id,
      staffId: staff.id,
      customerId: customerEs.id,
      startsAt: starts,
      createdAt: now,
    });
    const bookingEn = await createBooking({
      serviceId: fixture.service.id,
      staffId: staff.id,
      customerId: customerEn.id,
      startsAt: new Date(starts.getTime() + 60 * 60_000),
      createdAt: now,
    });
    bookings.push(bookingEs.id, bookingEn.id);

    assert.ok(await notifyBookingCreated(bookingEs.id, now));
    assert.ok(await notifyBookingCreated(bookingEn.id, now));
    assert.equal(
      await deliverPendingNotifications(50, { now: new Date(now.getTime() + 1_000) }),
      2,
    );
    const files = readdirSync(outbox).filter((name) => name.endsWith(".json"));
    assert.equal(files.length, 2);
    const messages = files.map(
      (name) =>
        JSON.parse(readFileSync(join(outbox, name), "utf8")) as {
          to: string;
          subject: string;
          text: string;
        },
    );
    const esMessage = messages.find((message) => message.to === customerEs.email);
    const enMessage = messages.find((message) => message.to === customerEn.email);
    assert.ok(esMessage && enMessage);
    assert.match(esMessage.subject, /Reserva confirmada/);
    assert.match(esMessage.text, /Hola Elena/);
    assert.match(enMessage.subject, /Booking confirmed/);
    assert.match(enMessage.text, /Hi Emma/);

    // Avisos internos al staff vinculado y supersesión al cancelar.
    const staffNotifications = await listInternalNotifications(
      { userId: staffUser.id },
      { limit: 20 },
    );
    assert.ok(
      staffNotifications.filter((row) => row.kind === "booking_created").length >= 2,
    );
    assert.ok((await countUnread({ userId: staffUser.id })) >= 2);

    assert.ok(
      await queueBookingNotification(bookingEs.id, "booking_cancelled", {
        reason: "Cambio de planes",
        now: new Date(now.getTime() + 2_000),
      }),
    );
    const bookingInternal = await prisma.internalNotification.findMany({
      where: { bookingId: bookingEs.id },
    });
    assert.ok(bookingInternal.some((row) => row.kind === "booking_cancelled"));
    const createdInternal = bookingInternal.find(
      (row) => row.kind === "booking_created",
    );
    assert.ok(createdInternal?.dismissedAt);
    const cancelledOutbox = await prisma.notificationMessage.findFirstOrThrow({
      where: { bookingId: bookingEs.id, kind: "booking_cancelled" },
    });
    assert.equal(cancelledOutbox.status, "pending");
    assert.ok(cancelledOutbox.subject.includes("cancelada"));
  } finally {
    if (bookings.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: bookings } } });
    }
    await prisma.staff.deleteMany({ where: { id: { in: [staff.id, fixture.staff.id] } } });
    await prisma.service.deleteMany({ where: { id: fixture.service.id } });
    await prisma.customer.deleteMany({
      where: { id: { in: [fixture.customer.id, customerEs.id, customerEn.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, staffUser.id] } },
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

test("H4 recordatorios múltiples, precondición, dedupe, CRUD y preferencias", async () => {
  const owner = await createUser("owner", "rem-owner");
  const customerUser = await createUser("customer", "rem-customer");
  const fixture = await createFixture();
  const customer = await createTestCustomer({
    firstName: "Rem",
    lastName: fixture.suffix,
    phone: "+346300000001",
    email: `rem-${fixture.suffix}@example.test`,
  });
  const bookings: string[] = [];
  try {
    const defaults1 = await ensureDefaultReminderRules();
    const defaults2 = await ensureDefaultReminderRules();
    assert.equal(defaults2.created, 0);
    assert.equal(defaults1.created + defaults1.existing, 2);
    assert.equal(
      await prisma.notificationReminderRule.count({
        where: { scope: "business", serviceId: null },
      }),
      2,
    );

    // CRUD con permiso y auditoría.
    await assert.rejects(
      () =>
        createNotificationReminderRule({
          actorUserId: customerUser.id,
          scope: "service",
          serviceId: fixture.service.id,
          offsetMinutes: 45,
        }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    const tempRule = await createNotificationReminderRule({
      actorUserId: owner.id,
      scope: "service",
      serviceId: fixture.service.id,
      offsetMinutes: 60,
      essential: false,
    });
    await updateNotificationReminderRule({
      actorUserId: owner.id,
      id: tempRule.id,
      offsetMinutes: 55,
      enabled: false,
      essential: true,
    });
    await deleteNotificationReminderRule({
      actorUserId: owner.id,
      id: tempRule.id,
    });
    assert.ok(
      (await prisma.auditEvent.count({
        where: { eventType: "notification.reminder_rule_updated" },
      })) >= 3,
    );

    // Escenario A: defaults 30/1440, ventana de recuperación y precondición.
    const base = new Date("2027-06-01T10:00:00.000Z");
    const due30StartsAt = new Date(base.getTime() + 20 * 60_000);
    const due30 = await createBooking({
      serviceId: fixture.service.id,
      staffId: fixture.staff.id,
      customerId: customer.id,
      startsAt: due30StartsAt,
      createdAt: new Date(base.getTime() - 10 * 86_400_000),
    });
    bookings.push(due30.id);
    const runA = await processDueBookingReminders(base);
    assert.equal(runA.remindersQueued, 1);
    const reminderA = await prisma.notificationMessage.findFirstOrThrow({
      where: { bookingId: due30.id, kind: "booking_reminder" },
    });
    assert.equal(
      reminderA.dedupeKey,
      `${due30.id}:reminder:${due30StartsAt.toISOString()}`,
    );
    assert.equal((await processDueBookingReminders(base)).remindersQueued, 0);

    const base2 = new Date(base.getTime() + 2 * 60 * 60_000);
    const createdAtBoundary = new Date(
      base2.getTime() + 20 * 60_000 - 30 * 60_000,
    );
    const recent = await createBooking({
      serviceId: fixture.service.id,
      staffId: fixture.staff.id,
      customerId: customer.id,
      startsAt: new Date(base2.getTime() + 20 * 60_000),
      createdAt: createdAtBoundary,
    });
    bookings.push(recent.id);
    assert.equal((await processDueBookingReminders(base2)).remindersQueued, 1);
    assert.equal(
      await prisma.notificationMessage.count({
        where: { bookingId: recent.id, kind: "booking_reminder" },
      }),
      1,
    );

    const rule45 = await createNotificationReminderRule({
      actorUserId: owner.id,
      scope: "service",
      serviceId: fixture.service.id,
      offsetMinutes: 45,
      essential: false,
    });
    assert.ok(rule45.id);

    // Escenario B: múltiples offsets con dedupe independiente (30 y 45).
    const base3 = new Date(base.getTime() + 4 * 60 * 60_000);
    const multi = await createBooking({
      serviceId: fixture.service.id,
      staffId: fixture.staff.id,
      customerId: customer.id,
      startsAt: new Date(base3.getTime() + 40 * 60_000),
      createdAt: new Date(base3.getTime() - 86_400_000),
    });
    bookings.push(multi.id);
    assert.equal((await processDueBookingReminders(base3)).remindersQueued, 1);
    const firstOffset = await prisma.notificationMessage.findFirstOrThrow({
      where: { bookingId: multi.id, kind: "booking_reminder" },
    });
    assert.match(firstOffset.dedupeKey, /:45:/);
    assert.equal(
      (await processDueBookingReminders(new Date(base3.getTime() + 15 * 60_000)))
        .remindersQueued,
      1,
    );
    assert.equal(
      (await processDueBookingReminders(new Date(base3.getTime() + 15 * 60_000)))
        .remindersQueued,
      0,
    );
    const multiRows = await prisma.notificationMessage.findMany({
      where: { bookingId: multi.id, kind: "booking_reminder" },
    });
    assert.equal(multiRows.length, 2);
    assert.equal(new Set(multiRows.map((row) => row.dedupeKey)).size, 2);

    // Escenario C: preferencia no esencial desactivable; esencial siempre pasa.
    await createNotificationReminderRule({
      actorUserId: owner.id,
      scope: "service",
      serviceId: fixture.service.id,
      offsetMinutes: 15,
      essential: false,
    });
    await createNotificationReminderRule({
      actorUserId: owner.id,
      scope: "service",
      serviceId: fixture.service.id,
      offsetMinutes: 10,
      essential: true,
    });
    await setNotificationPreference({
      customerId: customer.id,
      category: "service",
      channel: "email",
      enabled: false,
      actorUserId: owner.id,
    });
    const base4 = new Date(base.getTime() + 8 * 60 * 60_000);
    const essentialBooking = await createBooking({
      serviceId: fixture.service.id,
      staffId: fixture.staff.id,
      customerId: customer.id,
      startsAt: new Date(base4.getTime() + 5 * 60_000),
      createdAt: new Date(base4.getTime() - 86_400_000),
    });
    bookings.push(essentialBooking.id);
    assert.equal((await processDueBookingReminders(base4)).remindersQueued, 1);
    const essentialRows = await prisma.notificationMessage.findMany({
      where: { bookingId: essentialBooking.id, kind: "booking_reminder" },
    });
    assert.equal(essentialRows.length, 1);
    assert.match(essentialRows[0]!.dedupeKey, /:10:/);
  } finally {
    if (bookings.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: bookings } } });
    }
    await prisma.staff.deleteMany({
      where: { id: { in: [fixture.staff.id] } },
    });
    await prisma.service.deleteMany({ where: { id: fixture.service.id } });
    await prisma.customer.deleteMany({
      where: { id: { in: [fixture.customer.id, customer.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, customerUser.id] } },
    });
  }
});
