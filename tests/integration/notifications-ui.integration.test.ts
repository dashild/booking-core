import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { parse as parseEnv } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import {
  createNotificationReminderRule,
  deleteNotificationReminderRule,
  listNotificationReminderRules,
  updateNotificationReminderRule,
} from "../../src/domain/notification-reminders";
import {
  NotificationTemplateError,
  listNotificationTemplates,
  previewNotificationTemplate,
  restoreNotificationTemplate,
  saveNotificationTemplate,
} from "../../src/domain/notification-templates";
import {
  listNotificationPreferences,
  setNotificationPreference,
  updateCustomerNotificationPreferences,
} from "../../src/domain/notification-preferences";
import { PermissionDeniedError } from "../../src/domain/rbac";
import {
  dismissOwnerNotification,
  listOwnerNotificationsWithCount,
  markAllOwnerNotificationsRead,
  markOwnerNotificationRead,
} from "../../src/lib/notification-center";
import {
  createInternalNotification,
  listInternalNotifications,
} from "../../src/lib/notification-internal";
import { queueBookingNotification } from "../../src/lib/booking-notifications";
import { prisma } from "../../src/lib/prisma";

let isolatedAdminUrl = "";
let isolatedDatabaseName = "";

before(async () => {
  let fileEnv: Record<string, string> = {};
  try {
    fileEnv = parseEnv(
      readFileSync(join(process.cwd(), ".env.development.local"), "utf8"),
    );
  } catch {
    // .env.development.local es opcional en CI y clones limpios.
  }
  process.env.BETTER_AUTH_SECRET ??= fileEnv.BETTER_AUTH_SECRET ?? "test-secret";
  const baseUrl = process.env.DATABASE_URL ?? fileEnv.DATABASE_URL;
  if (!baseUrl) throw new Error("Falta DATABASE_URL para los tests de notificaciones.");
  if (process.env.NODE_ENV === "production") {
    throw new Error("No se ejecutan pruebas de integración con NODE_ENV=production.");
  }
  const parsedBase = new URL(baseUrl);
  const baseHost = parsedBase.hostname.replace(/^\[|\]$/g, "");
  if (!["127.0.0.1", "localhost", "::1"].includes(baseHost)) {
    throw new Error(`Host de base no autorizado para pruebas: ${baseHost}`);
  }
  const allowedParams = new Set(["sslmode"]);
  for (const key of parsedBase.searchParams.keys()) {
    if (!allowedParams.has(key)) {
      throw new Error(`Parámetro de conexión no permitido en DATABASE_URL: ${key}`);
    }
  }
  const baseDbName = decodeURIComponent(
    parsedBase.pathname.replace(/^\/+/, ""),
  );
  isolatedDatabaseName = `${baseDbName}_notifui`;
  if (!/^booking_core_testing_[a-z0-9_]+$/.test(isolatedDatabaseName)) {
    throw new Error(`Nombre de base aislada no autorizado: ${isolatedDatabaseName}`);
  }
  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = "/postgres";
  isolatedAdminUrl = adminUrl.toString();
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const exists = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [isolatedDatabaseName],
    );
    if ((exists.rowCount ?? 0) === 0) {
      await admin.query(`CREATE DATABASE "${isolatedDatabaseName}"`);
    }
  } finally {
    await admin.end();
  }
  const isolated = new URL(baseUrl);
  isolated.pathname = `/${isolatedDatabaseName}`;
  const isolatedUrl = isolated.toString();
  const deploy = spawnSync("pnpm", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: isolatedUrl,
      DIRECT_URL: isolatedUrl,
    },
    encoding: "utf8",
  });
  if (deploy.status !== 0) {
    throw new Error(
      `No se pudo migrar ${isolatedDatabaseName}: ${deploy.stderr || deploy.stdout}`,
    );
  }
  process.env.DATABASE_URL = isolatedUrl;
  process.env.DIRECT_URL = isolatedUrl;
});

after(async () => {
  await prisma.$disconnect();
  if (
    isolatedAdminUrl &&
    /^booking_core_testing_[a-z0-9_]+$/.test(isolatedDatabaseName)
  ) {
    const admin = new Client({ connectionString: isolatedAdminUrl });
    await admin.connect();
    try {
      await admin.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [isolatedDatabaseName],
      );
      await admin.query(
        `DROP DATABASE IF EXISTS "${isolatedDatabaseName}" WITH (FORCE)`,
      );
    } finally {
      await admin.end();
    }
  }
});

function suffix(): string {
  return randomUUID().replace(/-/g, "").slice(0, 8);
}

function uniquePhone(): string {
  return `+3464${Math.floor(10000000 + Math.random() * 89999999)}`.slice(0, 13);
}

async function createUser(role: "owner" | "customer" | "staff", label: string) {
  const s = suffix();
  return prisma.user.create({
    data: {
      id: randomUUID(),
      name: `${label} ${s}`,
      email: `${label}-${s}@example.test`,
      emailVerified: true,
      role,
    },
    select: { id: true, role: true },
  });
}

async function createCustomer(input: {
  label: string;
  userId?: string | null;
  locale?: string;
}) {
  const s = suffix();
  const email = `cust-${input.label}-${s}@example.test`;
  const customer = await prisma.customer.create({
    data: {
      firstName: "Cliente",
      lastName: input.label,
      locale: input.locale ?? "es",
      ...(input.userId ? { userId: input.userId } : {}),
    },
    select: { id: true },
  });
  await prisma.customerContact.createMany({
    data: [
      {
        customerId: customer.id,
        type: "phone",
        value: uniquePhone(),
        isPrimary: true,
      },
      {
        customerId: customer.id,
        type: "email",
        value: email,
        isPrimary: true,
      },
    ],
  });
  return { id: customer.id, email };
}

test("notificaciones UI: listar/filtrar, marcar leída/todas y descartar con aislamiento por propietario", async () => {
  const customerUser = await createUser("customer", "notif-ui-cust");
  const otherUser = await createUser("customer", "notif-ui-other");
  const customer = await createCustomer({ label: "ui", userId: customerUser.id });
  const otherCustomer = await createCustomer({ label: "other", userId: otherUser.id });
  const ownerUser = { userId: customerUser.id, customerId: customer.id };
  try {
    const firstId = await createInternalNotification({
      customerId: customer.id,
      kind: "test",
      title: "Aviso 1",
      body: "Cuerpo 1",
      dedupeKey: `ui-${suffix()}`,
      createdAt: new Date("2027-01-01T10:00:00.000Z"),
    });
    const secondId = await createInternalNotification({
      userId: customerUser.id,
      kind: "booking_created",
      title: "Aviso 2",
      body: "Cuerpo 2",
      dedupeKey: `ui-${suffix()}`,
      createdAt: new Date("2027-01-01T11:00:00.000Z"),
    });
    const otherId = await createInternalNotification({
      customerId: otherCustomer.id,
      kind: "test",
      title: "Ajeno",
      body: "No debe verse",
      dedupeKey: `ui-${suffix()}`,
    });
    assert.ok(firstId && secondId && otherId);

    const all = await listOwnerNotificationsWithCount(ownerUser, "all");
    assert.equal(all.unreadCount, 2);
    assert.deepEqual(
      all.notifications.map((row) => row.id),
      [secondId, firstId],
    );
    assert.equal(
      (await listOwnerNotificationsWithCount(ownerUser, "unread")).notifications.length,
      2,
    );
    assert.equal(
      (await listOwnerNotificationsWithCount(ownerUser, "read")).notifications.length,
      0,
    );

    // Un propietario distinto no puede marcar ni descartar avisos ajenos.
    assert.equal(
      await markOwnerNotificationRead(
        { userId: otherUser.id, customerId: otherCustomer.id },
        secondId,
      ),
      false,
    );
    assert.equal(
      await markOwnerNotificationRead(ownerUser, firstId, customerUser.id),
      true,
    );
    const afterOneRead = await listOwnerNotificationsWithCount(ownerUser, "read");
    assert.deepEqual(
      afterOneRead.notifications.map((row) => row.id),
      [firstId],
    );
    assert.equal(afterOneRead.unreadCount, 1);

    assert.equal(await markAllOwnerNotificationsRead(ownerUser), 1);
    assert.equal((await listOwnerNotificationsWithCount(ownerUser, "all")).unreadCount, 0);
    assert.equal(
      (await listOwnerNotificationsWithCount(ownerUser, "unread")).notifications.length,
      0,
    );

    assert.equal(await dismissOwnerNotification(ownerUser, secondId), true);
    assert.deepEqual(
      (await listOwnerNotificationsWithCount(ownerUser, "all")).notifications.map(
        (row) => row.id,
      ),
      [firstId],
    );
    const withDismissed = await listInternalNotifications(
      ownerUser,
      { includeDismissed: true, limit: 20 },
    );
    assert.ok(withDismissed.some((row) => row.id === secondId && row.dismissedAt));
  } finally {
    await prisma.customer.deleteMany({
      where: { id: { in: [customer.id, otherCustomer.id] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [customerUser.id, otherUser.id] } },
    });
  }
});

test("notificaciones UI: reserva crea avisos internos de cliente y el opt-out de in_app se respeta", async () => {
  const s = suffix();
  const staffUser = await createUser("staff", "notif-ui-staff");
  const customerUser = await createUser("customer", "notif-ui-booking");
  const service = await prisma.service.create({
    data: {
      name: `Notif UI servicio ${s}`,
      slug: `notif-ui-${s}`,
      priceCents: 2000,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Staff",
      lastName: s,
      userId: staffUser.id,
    },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id, enabled: true },
  });
  const customer = await createCustomer({
    label: "booking",
    userId: customerUser.id,
    locale: "es",
  });
  const bookingIds: string[] = [];
  const createBooking = async (reference: string, startsAt: Date) => {
    const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
    const booking = await prisma.booking.create({
      data: {
        reference,
        customerId: customer.id,
        currency: "EUR",
        policySnapshot: {},
        priceCents: 2000,
        source: "manual",
        commercialStatus: "confirmed",
        fulfillmentStatus: "scheduled",
        items: {
          create: {
            serviceId: service.id,
            staffId: staff.id,
            order: 1,
            startsAt,
            endsAt,
            durationMinutes: 30,
            priceCents: 2000,
            currency: "EUR",
            policySnapshot: {},
            fulfillment: "scheduled",
            serviceNameSnapshot: "Servicio Notif UI",
            staffNameSnapshot: `Staff ${s}`,
          },
        },
      },
      select: { id: true },
    });
    bookingIds.push(booking.id);
    return booking;
  };
  try {
    const now = new Date("2027-02-01T10:00:00.000Z");
    const booking = await createBooking(`UI-${s.toUpperCase()}`, new Date(now.getTime() + 86_400_000));
    const owner = { userId: customerUser.id, customerId: customer.id };

    await queueBookingNotification(booking.id, "booking_created", { now });
    const created = await listOwnerNotificationsWithCount(owner, "all");
    const createdNotice = created.notifications.find(
      (row) => row.kind === "booking_created",
    );
    assert.ok(createdNotice);
    assert.equal(createdNotice.title, "Reserva confirmada");
    assert.ok(
      (await listInternalNotifications({ userId: staffUser.id }, { limit: 20 })).some(
        (row) => row.kind === "booking_created",
      ),
    );

    await queueBookingNotification(booking.id, "booking_modified", {
      now: new Date(now.getTime() + 1_000),
    });
    let rows = await listInternalNotifications(owner, { includeDismissed: true, limit: 50 });
    assert.ok(rows.some((row) => row.kind === "booking_created" && row.dismissedAt));
    assert.ok(rows.some((row) => row.kind === "booking_modified" && !row.dismissedAt));

    await queueBookingNotification(booking.id, "booking_cancelled", {
      now: new Date(now.getTime() + 2_000),
      reason: "Prueba",
    });
    rows = await listInternalNotifications(owner, { includeDismissed: true, limit: 50 });
    assert.ok(rows.some((row) => row.kind === "booking_modified" && row.dismissedAt));
    assert.ok(rows.some((row) => row.kind === "booking_cancelled" && !row.dismissedAt));

    const reminderBooking = await createBooking(
      `UIR-${s.toUpperCase()}`,
      new Date(now.getTime() + 2 * 86_400_000),
    );
    await queueBookingNotification(reminderBooking.id, "booking_reminder", {
      now: new Date(now.getTime() + 3_000),
      offsetMinutes: 30,
    });
    const reminderRows = await listInternalNotifications(owner, { limit: 50 });
    assert.ok(reminderRows.some((row) => row.kind === "booking_reminder"));

    // Si el cliente desactiva in_app para servicio, no se crea el aviso interno de cliente.
    await setNotificationPreference({
      customerId: customer.id,
      category: "service",
      channel: "in_app",
      enabled: false,
    });
    const optedOutBooking = await createBooking(
      `UIO-${s.toUpperCase()}`,
      new Date(now.getTime() + 3 * 86_400_000),
    );
    await queueBookingNotification(optedOutBooking.id, "booking_created", {
      now: new Date(now.getTime() + 4_000),
    });
    assert.equal(
      await prisma.internalNotification.count({
        where: {
          bookingId: optedOutBooking.id,
          customerId: customer.id,
        },
      }),
      0,
    );
  } finally {
    if (bookingIds.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: bookingIds } } });
    }
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({ where: { id: service.id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.user.deleteMany({
      where: { id: { in: [staffUser.id, customerUser.id] } },
    });
  }
});

test("notificaciones UI: preferencias de cliente, plantillas versionadas y reglas de recordatorio", async () => {
  const s = suffix();
  const owner = await createUser("owner", "notif-ui-owner");
  const customerUser = await createUser("customer", "notif-ui-prefs");
  const otherUser = await createUser("customer", "notif-ui-other-prefs");
  const customer = await createCustomer({ label: "prefs", userId: customerUser.id });
  const service = await prisma.service.create({
    data: {
      name: `Notif UI reglas ${s}`,
      slug: `notif-ui-reglas-${s}`,
      priceCents: 1500,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
  });
  const templateKey = `notif_ui_${s}`;
  try {
    const defaults = await listNotificationPreferences({ customerId: customer.id });
    assert.equal(
      defaults.find((row) => row.category === "service" && row.channel === "email")?.enabled,
      true,
    );
    assert.equal(
      defaults.find((row) => row.category === "marketing" && row.channel === "in_app")
        ?.enabled,
      false,
    );
    const saved = await updateCustomerNotificationPreferences({
      customerId: customer.id,
      actorUserId: owner.id,
      changes: [
        { category: "service", channel: "in_app", enabled: false },
        { category: "marketing", channel: "email", enabled: true },
      ],
    });
    assert.equal(saved.length, 2);
    const updated = await listNotificationPreferences({ customerId: customer.id });
    assert.equal(
      updated.find((row) => row.category === "service" && row.channel === "in_app")
        ?.enabled,
      false,
    );
    assert.equal(
      updated.find((row) => row.category === "marketing" && row.channel === "email")
        ?.enabled,
      true,
    );
    await assert.rejects(
      () =>
        updateCustomerNotificationPreferences({
          customerId: customer.id,
          actorUserId: otherUser.id,
          changes: [{ category: "service", channel: "email", enabled: false }],
        }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );

    const savedTemplate = await saveNotificationTemplate({
      actorUserId: owner.id,
      key: templateKey,
      locale: "es",
      subject: "Hola {{customerName}}",
      bodyText: "Cuerpo {{reference}}",
    });
    assert.equal(savedTemplate.version, 1);
    const preview = await previewNotificationTemplate({
      actorUserId: owner.id,
      key: templateKey,
      locale: "es",
      subject: "Hola {{customerName}}",
      bodyText: "Cuerpo {{reference}}",
    });
    assert.match(preview.subject, /Cliente de ejemplo/);
    assert.match(preview.html, /<p>/);
    await assert.rejects(
      () =>
        saveNotificationTemplate({
          actorUserId: owner.id,
          key: templateKey,
          locale: "es",
          subject: "Hola {{password}}",
          bodyText: "Cuerpo",
        }),
      (error: unknown) => error instanceof NotificationTemplateError,
    );
    const v2 = await saveNotificationTemplate({
      actorUserId: owner.id,
      key: templateKey,
      locale: "es",
      subject: "Hola de nuevo {{customerName}}",
      bodyText: "Cuerpo v2",
    });
    assert.equal(v2.version, 2);
    const listed = await listNotificationTemplates({
      actorUserId: owner.id,
      key: templateKey,
      includeVersions: true,
    });
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.versions?.length, 2);
    const restored = await restoreNotificationTemplate({
      actorUserId: owner.id,
      key: templateKey,
      locale: "es",
      version: 1,
    });
    assert.equal(restored.version, 3);
    assert.equal(restored.subject, "Hola {{customerName}}");

    const createdRule = await createNotificationReminderRule({
      actorUserId: owner.id,
      scope: "service",
      serviceId: service.id,
      offsetMinutes: 77,
      enabled: true,
      essential: true,
    });
    const rules = await listNotificationReminderRules({
      actorUserId: owner.id,
      serviceId: service.id,
    });
    assert.ok(rules.some((rule) => rule.id === createdRule.id));
    const updatedRule = await updateNotificationReminderRule({
      actorUserId: owner.id,
      id: createdRule.id,
      offsetMinutes: 88,
      enabled: false,
      essential: false,
    });
    assert.equal(updatedRule.offsetMinutes, 88);
    assert.equal(updatedRule.enabled, false);
    await deleteNotificationReminderRule({
      actorUserId: owner.id,
      id: createdRule.id,
    });
    assert.equal(
      await prisma.notificationReminderRule.count({ where: { id: createdRule.id } }),
      0,
    );
  } finally {
    await prisma.notificationTemplate.deleteMany({ where: { key: templateKey } });
    await prisma.notificationReminderRule.deleteMany({
      where: { serviceId: service.id },
    });
    await prisma.service.deleteMany({ where: { id: service.id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, customerUser.id, otherUser.id] } },
    });
  }
});
