import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { verifyPassword } from "better-auth/crypto";

import { deriveBookingDisplayStatus } from "../../src/domain/booking-status-view";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) throw new Error("Falta DATABASE_URL para el test de reset demo.");

const testDatabase = `booking_core_demo_it_${randomUUID().slice(0, 8)}`;
const targetUrl = new URL(baseUrl);
targetUrl.pathname = `/${testDatabase}`;
const target = targetUrl.toString();
const demoEmail = "demo-integration@nortebarberia.test";
const demoPassword = "Demo-Panel-2026!";

const envKeys = [
  "DATABASE_URL",
  "DIRECT_URL",
  "DEMO_MODE",
  "DEMO_ADMIN_EMAIL",
  "DEMO_ADMIN_PASSWORD",
  "DEMO_ALLOWED_DB_HOSTS",
  "DEMO_ALLOWED_DB_NAMES",
  "DEMO_TEMPLATE_SLUG",
] as const;
const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

function migrate() {
  const result = spawnSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: target, DIRECT_URL: target },
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    throw new Error(`migrate deploy falló: ${result.stderr || result.stdout}`);
  }
}

test("reset demo: Norte y Centro de estética en base aislada, atómicos e idempotentes", { timeout: 180_000 }, async () => {
  const admin = new Client({ connectionString: baseUrl });
  await admin.connect();
  let prismaClient: { $disconnect: () => Promise<void> } | null = null;
  try {
    await admin.query(`CREATE DATABASE "${testDatabase}"`);
    migrate();

    process.env.DATABASE_URL = target;
    process.env.DIRECT_URL = target;
    process.env.DEMO_MODE = "true";
    process.env.DEMO_ADMIN_EMAIL = demoEmail;
    process.env.DEMO_ADMIN_PASSWORD = demoPassword;

    const { resetDemoData } = await import("../../src/domain/demo-reset");
    const { cleanupDemoData, demoCleanupExpected } = await import(
      "../../src/domain/demo-cleanup"
    );
    const { prisma } = await import("../../src/lib/prisma");
    const { getDemoAdminCredentials } = await import("../../src/lib/demo");
    prismaClient = prisma;

    // Rechaza configuración ausente o base no autorizada antes de tocar datos,
    // incluso con plantilla Centro. M8: exige host Y nombre de base.
    process.env.DEMO_TEMPLATE_SLUG = "centro-estetica";
    delete process.env.DEMO_ALLOWED_DB_HOSTS;
    delete process.env.DEMO_ALLOWED_DB_NAMES;
    await assert.rejects(() => resetDemoData(), /DEMO_ALLOWED_DB_HOSTS/);
    process.env.DEMO_ALLOWED_DB_HOSTS = "example.invalid";
    await assert.rejects(() => resetDemoData(), /DEMO_ALLOWED_DB_NAMES/);
    process.env.DEMO_ALLOWED_DB_NAMES = testDatabase;
    await assert.rejects(() => resetDemoData(), /base aislada de la demo/);
    // Host correcto pero nombre de base incorrecto: falla cerrado.
    process.env.DEMO_ALLOWED_DB_HOSTS = targetUrl.hostname;
    process.env.DEMO_ALLOWED_DB_NAMES = `${testDatabase}_otra`;
    await assert.rejects(() => resetDemoData(), /base aislada de la demo/);
    assert.equal(await prisma.user.count(), 0);
    assert.equal(await prisma.businessSettings.count(), 0);

    // Host y base correctos: permite resetear la base aislada de la prueba.
    process.env.DEMO_ALLOWED_DB_NAMES = testDatabase;

    // --- Norte Barbería (plantilla por defecto) ---
    delete process.env.DEMO_TEMPLATE_SLUG;
    const first = await resetDemoData();
    assert.equal(first.ok, true);
    assert.equal(first.demoEmail, demoEmail);
    assert.equal(first.templateSlug, "norte-barberia");
    assert.deepEqual(getDemoAdminCredentials(), {
      email: demoEmail,
      password: demoPassword,
    });

    const settings = await prisma.businessSettings.findUniqueOrThrow({ where: { id: 1 } });
    assert.equal(settings.templateSlug, "norte-barberia");
    assert.equal(settings.name, "Norte Barbería");
    assert.equal(settings.phone, "");
    assert.equal(settings.whatsapp, "");
    assert.equal(settings.email, "hola@nortebarberia.test");
    assert.equal(settings.address, "Calle de la Demostración 0");
    assert.equal(settings.city, "Ciudad Demo");
    assert.deepEqual(settings.social, {});

    const users = await prisma.user.findMany({ select: { id: true, email: true, role: true } });
    assert.equal(users.length, 1);
    assert.equal(users[0]?.email, demoEmail);
    assert.equal(users[0]?.role, "owner");
    const adminAccount = await prisma.account.findFirst({
      where: { userId: users[0]!.id, providerId: "credential" },
      select: { password: true },
    });
    assert.ok(adminAccount?.password);
    assert.equal(
      await verifyPassword({ hash: adminAccount.password, password: demoPassword }),
      true,
    );

    const staff = await prisma.staff.findMany({
      select: { id: true, userId: true, active: true, publiclyBookable: true, panelRole: true, phone: true },
    });
    assert.equal(staff.length, 4);
    const adminStaff = staff.find((member) => member.userId === users[0]?.id);
    assert.ok(adminStaff);
    assert.equal(adminStaff.panelRole, "owner");
    assert.equal(adminStaff.active, false);
    assert.equal(adminStaff.publiclyBookable, false);
    assert.equal(staff.filter((member) => member.active).length, 3);
    assert.ok(staff.every((member) => member.phone === null));

    const customers = await prisma.customer.findMany({
      select: { contacts: { select: { type: true, value: true, isPrimary: true } } },
    });
    assert.equal(customers.length, 20);
    assert.ok(
      customers.every((customer) =>
        customer.contacts.some(
          (contact) =>
            contact.type === "phone" &&
            contact.isPrimary &&
            contact.value.startsWith("+340000"),
        ),
      ),
    );
    assert.ok(
      customers.every((customer) =>
        customer.contacts
          .filter((contact) => contact.type === "email")
          .every((contact) => contact.value.endsWith(".test")),
      ),
    );

    const bookings = await prisma.booking.findMany({
      select: {
        commercialStatus: true,
        fulfillmentStatus: true,
        items: {
          select: { staffId: true, serviceId: true, startsAt: true },
        },
      },
    });
    assert.equal(bookings.length, 23);
    const now = Date.now();
    const bookingItems = bookings.flatMap((booking) => booking.items);
    assert.ok(bookings.some((booking) => booking.items.some((item) => item.startsAt.getTime() < now)));
    assert.ok(bookings.some((booking) => booking.items.some((item) => item.startsAt.getTime() > now)));
    assert.deepEqual(
      new Set(bookings.map((booking) => deriveBookingDisplayStatus(booking))),
      new Set(["pending", "confirmed", "in_progress", "completed", "cancelled", "no_show"]),
    );
    assert.equal(new Set(bookingItems.map((item) => item.staffId)).size, 3);
    assert.equal(new Set(bookingItems.map((item) => item.serviceId)).size, 6);
    const localTimes = new Set(
      bookingItems.map((item) =>
        new Intl.DateTimeFormat("es-ES", {
          timeZone: "Europe/Madrid",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(item.startsAt),
      ),
    );
    assert.ok(localTimes.size >= 8, `horarios variados: ${localTimes.size}`);
    assert.ok(
      bookingItems.every(
        (item) =>
          item.startsAt.getTime() > now - 10 * 86_400_000 &&
          item.startsAt.getTime() < now + 30 * 86_400_000,
      ),
    );

    // Simula un visitante con sesión activa y datos propios antes del reinicio.
    const visitorId = randomUUID();
    await prisma.user.create({
      data: {
        id: visitorId,
        name: "Visitante Demo",
        email: `visitante-${randomUUID().slice(0, 8)}@example.test`,
        role: "receptionist",
      },
    });
    await prisma.session.create({
      data: {
        id: randomUUID(),
        token: `session-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        userId: visitorId,
      },
    });
    await prisma.customer.create({
      data: {
        firstName: "Extra",
        lastName: "Visitante",
      },
    });

    const second = await resetDemoData();
    assert.equal(second.ok, true);
    assert.equal(second.templateSlug, "norte-barberia");
    assert.equal(await prisma.session.count(), 0);
    const usersAfter = await prisma.user.findMany({ select: { id: true, email: true } });
    assert.deepEqual(usersAfter.map((user) => user.email), [demoEmail]);
    assert.equal(await prisma.customer.count(), 20);
    assert.equal(await prisma.booking.count(), 23);
    const settingsAfter = await prisma.businessSettings.findUniqueOrThrow({ where: { id: 1 } });
    assert.equal(settingsAfter.templateSlug, "norte-barberia");
    const staffAfter = await prisma.staff.findMany({ select: { active: true, userId: true } });
    assert.equal(staffAfter.filter((member) => member.active).length, 3);
    assert.equal(
      staffAfter.find((member) => member.userId === usersAfter[0]?.id)?.active,
      false,
    );

    // Slug desconocido falla cerrado sin tocar los datos existentes.
    await assert.rejects(
      () => resetDemoData({ templateSlug: "plantilla-inexistente" }),
      /Plantilla de demo no válida/,
    );
    assert.equal(await prisma.user.count(), 1);
    assert.equal(await prisma.customer.count(), 20);
    assert.equal(
      (await prisma.businessSettings.findUniqueOrThrow({ where: { id: 1 } })).templateSlug,
      "norte-barberia",
    );

    // Limpieza de Norte: borra solo sus datos ficticios y conserva la configuración.
    const norteOnlyCleanup = await prisma.$transaction((tx) =>
      cleanupDemoData(tx, ["norte-barberia"]),
    );
    assert.deepEqual(norteOnlyCleanup.templates, ["norte-barberia"]);
    assert.deepEqual(norteOnlyCleanup.skipped, []);
    assert.equal(norteOnlyCleanup.bookings, 23);
    assert.equal(norteOnlyCleanup.customers, 20);
    assert.equal(norteOnlyCleanup.staff, 3);
    assert.equal(norteOnlyCleanup.services, 6);
    assert.equal(norteOnlyCleanup.absences, 1);
    assert.equal(norteOnlyCleanup.blocks, 1);
    assert.equal(norteOnlyCleanup.resources, 0);
    assert.equal(await prisma.booking.count(), 0);
    assert.equal(await prisma.customer.count(), 0);
    assert.equal(await prisma.service.count(), 0);
    assert.equal(await prisma.staff.count(), 1); // cuenta demo compartida intacta
    assert.equal(
      (await prisma.businessSettings.findUniqueOrThrow({ where: { id: 1 } })).templateSlug,
      "norte-barberia",
    );

    // --- Centro de estética (selección por DEMO_TEMPLATE_SLUG) ---
    process.env.DEMO_TEMPLATE_SLUG = "centro-estetica";
    const centroFirst = await resetDemoData();
    assert.equal(centroFirst.ok, true);
    assert.equal(centroFirst.demoEmail, demoEmail);
    assert.equal(centroFirst.templateSlug, "centro-estetica");

    const centroSettings = await prisma.businessSettings.findUniqueOrThrow({ where: { id: 1 } });
    assert.equal(centroSettings.templateSlug, "centro-estetica");
    assert.equal(centroSettings.name, "Centro de Estética Lienzo");
    assert.equal(centroSettings.phone, "");
    assert.equal(centroSettings.whatsapp, "");
    assert.equal(centroSettings.email, "hola@centroestetica.test");
    assert.equal(centroSettings.address, "Calle de la Demostración 0");
    assert.equal(centroSettings.city, "Ciudad Demo");
    assert.deepEqual(centroSettings.social, {});
    assert.equal(centroSettings.locale, "es-ES");
    assert.equal(centroSettings.currency, "EUR");

    const centroUsers = await prisma.user.findMany({
      select: { id: true, email: true, role: true },
    });
    assert.equal(centroUsers.length, 1);
    assert.equal(centroUsers[0]?.email, demoEmail);
    assert.equal(centroUsers[0]?.role, "owner");
    const centroAdminAccount = await prisma.account.findFirst({
      where: { userId: centroUsers[0]!.id, providerId: "credential" },
      select: { password: true },
    });
    assert.ok(centroAdminAccount?.password);
    assert.equal(
      await verifyPassword({ hash: centroAdminAccount.password, password: demoPassword }),
      true,
    );

    const centroStaff = await prisma.staff.findMany({
      select: {
        id: true,
        userId: true,
        active: true,
        publiclyBookable: true,
        panelRole: true,
        phone: true,
        email: true,
      },
    });
    assert.equal(centroStaff.length, 4);
    const centroAdminStaff = centroStaff.find((member) => member.userId === centroUsers[0]?.id);
    assert.ok(centroAdminStaff);
    assert.equal(centroAdminStaff.panelRole, "owner");
    assert.equal(centroAdminStaff.active, false);
    assert.equal(centroAdminStaff.publiclyBookable, false);
    assert.equal(centroStaff.filter((member) => member.active).length, 3);
    assert.ok(centroStaff.every((member) => member.phone === null));
    assert.ok(
      centroStaff.every(
        (member) => !member.email || member.email.endsWith(".test"),
      ),
    );

    const centroCustomers = await prisma.customer.findMany({
      select: {
        id: true,
        internalNotes: true,
        contacts: { select: { type: true, value: true, isPrimary: true } },
      },
    });
    assert.equal(centroCustomers.length, 20);
    assert.ok(
      centroCustomers.every((customer) =>
        customer.contacts.some(
          (contact) =>
            contact.type === "phone" &&
            contact.isPrimary &&
            contact.value.startsWith("+340000"),
        ),
      ),
    );
    assert.ok(
      centroCustomers.every((customer) =>
        customer.contacts
          .filter((contact) => contact.type === "email")
          .every((contact) => contact.value.endsWith("@centroestetica.test")),
      ),
    );
    assert.ok(
      centroCustomers.every((customer) =>
        (customer.internalNotes ?? "").includes("ficticio"),
      ),
    );

    const contacts = await prisma.customerContact.findMany({
      select: { type: true, value: true },
    });
    assert.ok(contacts.length >= 35);
    assert.ok(
      contacts.every((contact) =>
        contact.type === "phone"
          ? contact.value.startsWith("+340000")
          : contact.value.endsWith("@centroestetica.test"),
      ),
    );
    assert.ok((await prisma.consentDefinition.count()) >= 2);
    assert.ok((await prisma.customerConsent.count()) >= 20);
    assert.equal(await prisma.customerPreference.count(), 20);

    const centroServices = await prisma.service.findMany({
      select: { slug: true, bufferAfterMinutes: true, bufferBeforeMinutes: true },
    });
    const serviceSlugs = new Set(centroServices.map((service) => service.slug));
    for (const slug of [
      "limpieza-facial",
      "manicura",
      "depilacion",
      "masaje-relajante",
      "alquiler-cabina",
      "taller-automaquillaje",
    ]) {
      assert.ok(serviceSlugs.has(slug), `falta servicio ${slug}`);
    }
    assert.ok(
      centroServices.some(
        (service) =>
          service.slug === "limpieza-facial" &&
          service.bufferBeforeMinutes > 0 &&
          service.bufferAfterMinutes > 0,
      ),
    );
    assert.ok((await prisma.serviceVariant.count()) >= 8);
    const centroPack = await prisma.pack.findUnique({
      where: { slug: "pack-facial-manicura" },
      include: { items: true },
    });
    assert.ok(centroPack);
    assert.equal(centroPack.pricingMode, "fixed");
    assert.equal(centroPack.divisible, true);
    assert.equal(centroPack.items.length, 2);

    const centroResources = await prisma.resource.findMany({
      select: { id: true, slug: true, kind: true, capacity: true },
    });
    assert.ok(centroResources.some((resource) => resource.slug === "cabina-facial-1" && resource.kind === "exclusive"));
    assert.ok(centroResources.some((resource) => resource.slug === "lampara-led" && resource.kind === "shared" && resource.capacity === 2));
    assert.ok(centroResources.some((resource) => resource.slug === "lavabo" && resource.kind === "shared" && resource.capacity === 2));
    const cabinGroup = await prisma.resourceGroup.findUnique({
      where: { slug: "cabinas-faciales" },
      include: { members: true },
    });
    assert.ok(cabinGroup);
    assert.equal(cabinGroup.members.length, 2);
    const requirements = await prisma.serviceResourceRequirement.findMany({
      include: { service: true, resource: true, group: true },
    });
    assert.ok(requirements.length >= 6);
    assert.ok(
      requirements.some(
        (requirement) =>
          requirement.service.slug === "limpieza-facial" &&
          requirement.group?.slug === "cabinas-faciales",
      ),
    );
    assert.ok(
      requirements.some(
        (requirement) =>
          requirement.service.slug === "limpieza-facial" &&
          requirement.resource?.slug === "lampara-led",
      ),
    );
    assert.ok(
      requirements.some(
        (requirement) =>
          requirement.service.slug === "alquiler-cabina" &&
          requirement.group?.slug === "cabinas-faciales",
      ),
    );
    assert.ok((await prisma.businessHour.count()) >= 11);
    assert.equal(await prisma.staffHour.count(), 33);

    const centroBookings = await prisma.booking.findMany({
      select: {
        id: true,
        commercialStatus: true,
        fulfillmentStatus: true,
        seriesId: true,
        items: {
          orderBy: { order: "asc" },
          select: { staffId: true, serviceId: true, startsAt: true },
        },
      },
    });
    assert.ok(centroBookings.length >= 20);
    const centroBookingItems = centroBookings.flatMap((booking) => booking.items);
    assert.ok(centroBookingItems.some((item) => item.startsAt.getTime() < now));
    assert.ok(centroBookingItems.some((item) => item.startsAt.getTime() > now));
    assert.deepEqual(
      new Set(centroBookings.map((booking) => deriveBookingDisplayStatus(booking))),
      new Set(["pending", "confirmed", "in_progress", "completed", "cancelled", "no_show"]),
    );
    assert.ok(new Set(centroBookingItems.map((item) => item.serviceId)).size >= 5);
    assert.ok(
      centroBookings.some(
        (booking) =>
          booking.items.length > 0 &&
          booking.items.every((item) => item.staffId === null),
      ),
    );
    assert.ok(centroBookings.filter((booking) => booking.seriesId).length >= 3);
    assert.ok(
      centroBookingItems.every(
        (item) =>
          item.startsAt.getTime() > now - 10 * 86_400_000 &&
          item.startsAt.getTime() < now + 60 * 86_400_000,
      ),
    );
    const centroBookingIds = centroBookings.map((booking) => booking.id);
    const centroItems = await prisma.bookingItem.findMany({
      where: { bookingId: { in: centroBookingIds } },
      select: { id: true, variantId: true, staffId: true, bookingId: true },
    });
    assert.ok(
      centroItems.length >= centroBookings.length,
      "El pack multi-item debe generar más items que reservas.",
    );
    const packBooking = await prisma.booking.findFirst({
      where: { reference: "DEMO-BK-CT-PACK" },
      select: { _count: { select: { items: true } } },
    });
    assert.ok(packBooking);
    assert.equal(packBooking._count.items, 2);
    assert.ok(centroItems.some((item) => item.variantId !== null));
    assert.equal(
      await prisma.bookingEnvelope.count({
        where: { bookingId: { in: centroBookingIds } },
      }),
      centroBookings.length,
    );
    const centroBookingsWithStaff = centroBookings.filter((booking) =>
      booking.items.some((item) => item.staffId !== null),
    );
    assert.ok(
      (await prisma.staffAllocation.count({
        where: { bookingId: { in: centroBookingIds } },
      })) >= centroBookingsWithStaff.length,
    );
    assert.ok(
      (await prisma.bookingEvent.count({
        where: { bookingId: { in: centroBookingIds } },
      })) >= centroBookings.length + 5,
    );
    assert.ok(
      (await prisma.resourceExclusiveAllocation.count({
        where: { bookingId: { in: centroBookingIds } },
      })) >= 5,
    );
    assert.ok(
      (await prisma.resourceSharedUsage.count({
        where: { bookingId: { in: centroBookingIds } },
      })) >= 5,
    );
    const resourceOnlyBooking = centroBookings.find(
      (booking) =>
        booking.items.length > 0 &&
        booking.items.every((item) => item.staffId === null),
    );
    assert.ok(resourceOnlyBooking);
    assert.ok(
      await prisma.resourceExclusiveAllocation.findFirst({
        where: { bookingId: resourceOnlyBooking.id, releasedAt: null },
      }),
    );

    const groupSessions = await prisma.groupSession.findMany({
      include: { seats: true, enrollments: true },
    });
    assert.ok(groupSessions.length >= 2);
    const groupSeats = await prisma.groupSessionSeat.findMany({
      where: { sessionId: { in: groupSessions.map((session) => session.id) } },
      select: { status: true },
    });
    assert.ok(groupSeats.some((seat) => seat.status === "booked"));
    assert.ok(groupSeats.some((seat) => seat.status === "held"));
    assert.ok(
      groupSessions.some((session) => session.capacityMax > session.seats.length),
    );

    const series = await prisma.series.findMany({
      where: { customerId: { in: centroCustomers.map((customer) => customer.id) } },
      include: { bookings: true },
    });
    const centroSeries = series.find((row) => row.id === "demo-centro-series-1");
    assert.ok(centroSeries);
    assert.equal(centroSeries.status, "active");
    assert.equal(centroSeries.frequency, "biweekly");
    assert.equal(centroSeries.bookings.length, 3);
    assert.equal(
      new Set(centroSeries.bookings.map((booking) => booking.occurrenceKey)).size,
      3,
    );

    const waitlistEntries = await prisma.waitlistEntry.findMany({
      select: { targetType: true, status: true, guestEmail: true },
    });
    assert.ok(waitlistEntries.length >= 3);
    assert.deepEqual(
      new Set(waitlistEntries.map((entry) => entry.targetType)),
      new Set(["service", "resource", "group_session"]),
    );
    assert.ok(waitlistEntries.some((entry) => entry.status === "waiting"));
    assert.ok(waitlistEntries.some((entry) => entry.status === "offered"));
    assert.ok(
      waitlistEntries.every(
        (entry) => !entry.guestEmail || entry.guestEmail.endsWith("@centroestetica.test"),
      ),
    );
    assert.ok((await prisma.waitlistOffer.count({ where: { status: "active" } })) >= 1);

    const centroSummary = async () => ({
      settings: (await prisma.businessSettings.findUniqueOrThrow({ where: { id: 1 } })).templateSlug,
      users: await prisma.user.count(),
      staff: await prisma.staff.count(),
      customers: await prisma.customer.count(),
      contacts: await prisma.customerContact.count(),
      consents: await prisma.customerConsent.count(),
      preferences: await prisma.customerPreference.count(),
      services: await prisma.service.count(),
      variants: await prisma.serviceVariant.count(),
      packs: await prisma.pack.count(),
      resources: await prisma.resource.count(),
      requirements: await prisma.serviceResourceRequirement.count(),
      businessHours: await prisma.businessHour.count(),
      staffHours: await prisma.staffHour.count(),
      bookings: await prisma.booking.count(),
      items: await prisma.bookingItem.count(),
      envelopes: await prisma.bookingEnvelope.count(),
      allocations: await prisma.staffAllocation.count(),
      exclusive: await prisma.resourceExclusiveAllocation.count(),
      shared: await prisma.resourceSharedUsage.count(),
      groupSessions: await prisma.groupSession.count(),
      groupSeats: await prisma.groupSessionSeat.count(),
      series: await prisma.series.count(),
      waitlistEntries: await prisma.waitlistEntry.count(),
      waitlistOffers: await prisma.waitlistOffer.count(),
    });
    const firstCentroSummary = await centroSummary();

    // Simula visitante y datos propios; el segundo reset usa input explícito
    // (prevalece sobre DEMO_TEMPLATE_SLUG) y deja el mismo estado limpio.
    const centroVisitorId = randomUUID();
    await prisma.user.create({
      data: {
        id: centroVisitorId,
        name: "Visitante Centro",
        email: `visitante-centro-${randomUUID().slice(0, 8)}@example.test`,
        role: "receptionist",
      },
    });
    await prisma.session.create({
      data: {
        id: randomUUID(),
        token: `session-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 3_600_000),
        userId: centroVisitorId,
      },
    });
    await prisma.customer.create({
      data: {
        firstName: "Extra",
        lastName: "Centro",
      },
    });

    process.env.DEMO_TEMPLATE_SLUG = "norte-barberia";
    const centroSecond = await resetDemoData({ templateSlug: "centro-estetica" });
    assert.equal(centroSecond.ok, true);
    assert.equal(centroSecond.templateSlug, "centro-estetica");
    assert.equal(await prisma.session.count(), 0);
    const centroUsersAfter = await prisma.user.findMany({ select: { email: true } });
    assert.deepEqual(centroUsersAfter.map((user) => user.email), [demoEmail]);
    assert.deepEqual(await centroSummary(), firstCentroSummary);

    // --- Limpieza demo consciente de plantilla ---

    // Limpiar solo Norte no toca los datos de Centro (separación de plantillas).
    const norteCleanup = await prisma.$transaction((tx) =>
      cleanupDemoData(tx, ["norte-barberia"]),
    );
    assert.deepEqual(norteCleanup.skipped, ["norte-barberia"]);
    assert.equal(norteCleanup.bookings, 0);
    assert.equal(norteCleanup.customers, 0);
    assert.equal(norteCleanup.staff, 0);
    assert.equal(norteCleanup.services, 0);
    assert.equal(norteCleanup.resources, 0);
    assert.equal(norteCleanup.packs, 0);
    assert.equal(await prisma.customer.count(), 20);
    assert.equal(await prisma.booking.count(), firstCentroSummary.bookings);

    // El script de limpieza con base no autorizada falla cerrado y no borra nada.
    const deniedCleanup = spawnSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", "scripts/cleanup-demo.ts", "--template", "centro-estetica"],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATABASE_URL: target,
          DIRECT_URL: target,
          DEMO_CLEANUP: "true",
          DEMO_MODE: "true",
          DEMO_ALLOWED_DB_HOSTS: "example.invalid",
          DEMO_ALLOWED_DB_NAMES: testDatabase,
          DEMO_TEMPLATE_SLUG: "centro-estetica",
        },
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    assert.notEqual(deniedCleanup.status, 0);
    assert.match(
      `${deniedCleanup.stderr}\n${deniedCleanup.stdout}`,
      /base aislada de la demo/,
    );
    assert.equal(await prisma.customer.count(), 20);
    assert.equal(await prisma.booking.count(), firstCentroSummary.bookings);

    // Host correcto pero nombre de base incorrecto: cleanup también falla cerrado.
    const deniedCleanupByName = spawnSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", "scripts/cleanup-demo.ts", "--template", "centro-estetica"],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATABASE_URL: target,
          DIRECT_URL: target,
          DEMO_CLEANUP: "true",
          DEMO_MODE: "true",
          DEMO_ALLOWED_DB_HOSTS: targetUrl.hostname,
          DEMO_ALLOWED_DB_NAMES: `${testDatabase}_otra`,
          DEMO_TEMPLATE_SLUG: "centro-estetica",
        },
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    assert.notEqual(deniedCleanupByName.status, 0);
    assert.match(
      `${deniedCleanupByName.stderr}\n${deniedCleanupByName.stdout}`,
      /base aislada de la demo/,
    );
    assert.equal(await prisma.customer.count(), 20);
    assert.equal(await prisma.booking.count(), firstCentroSummary.bookings);

    // BusinessSettings sin marcadores demo (negocio real) no permite borrar por slug.
    const centroSettingsForCleanup = await prisma.businessSettings.findUniqueOrThrow({
      where: { id: 1 },
    });
    await prisma.businessSettings.update({
      where: { id: 1 },
      data: {
        name: "Negocio Real",
        email: "hola@negocio-real.es",
        address: "Calle Real 1",
        taxId: "B99999999",
      },
    });
    const skippedBySettings = await prisma.$transaction((tx) =>
      cleanupDemoData(tx, ["centro-estetica"]),
    );
    assert.deepEqual(skippedBySettings.skipped, ["centro-estetica"]);
    assert.equal(skippedBySettings.bookings, 0);
    assert.equal(skippedBySettings.services, 0);
    assert.equal(await prisma.booking.count(), firstCentroSummary.bookings);
    assert.equal(await prisma.service.count(), 6);
    await prisma.businessSettings.update({
      where: { id: 1 },
      data: {
        name: centroSettingsForCleanup.name,
        email: centroSettingsForCleanup.email,
        address: centroSettingsForCleanup.address,
        taxId: centroSettingsForCleanup.taxId,
        templateSlug: centroSettingsForCleanup.templateSlug,
      },
    });

    // Datos reales que deben sobrevivir a una limpieza de la demo Centro.
    const realCustomer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: "Real",
      },
      select: { id: true },
    });
    await prisma.customerContact.createMany({
      data: [
        {
          customerId: realCustomer.id,
          type: "phone",
          value: "+34600111222",
          isPrimary: true,
        },
        {
          customerId: realCustomer.id,
          type: "email",
          value: "cliente-real@negocio.example",
          isPrimary: true,
        },
      ],
    });
    const realService = await prisma.service.create({
      data: {
        name: "Servicio real del negocio",
        slug: "servicio-real-negocio",
        priceCents: 2500,
        durationMinutes: 30,
      },
      select: { id: true },
    });
    const realStaff = await prisma.staff.create({
      data: {
        firstName: "Profesional",
        lastName: "Real",
      },
      select: { id: true },
    });
    await prisma.staffService.create({
      data: { staffId: realStaff.id, serviceId: realService.id },
    });
    const realResource = await prisma.resource.create({
      data: {
        name: "Cabina real del negocio",
        slug: "cabina-real-negocio",
      },
      select: { id: true },
    });

    const centroCleanup = await prisma.$transaction((tx) =>
      cleanupDemoData(tx, ["centro-estetica"]),
    );
    assert.deepEqual(centroCleanup.templates, ["centro-estetica"]);
    assert.deepEqual(centroCleanup.skipped, []);
    assert.equal(centroCleanup.bookings, firstCentroSummary.bookings);
    assert.equal(centroCleanup.customers, 20);
    assert.equal(centroCleanup.staff, 3);
    assert.equal(centroCleanup.services, 6);
    assert.equal(centroCleanup.resources, 5);
    assert.equal(centroCleanup.resourceGroups, 1);
    assert.equal(centroCleanup.resourceBlocks, 1);
    assert.equal(centroCleanup.packs, 1);
    assert.equal(centroCleanup.categories, 3);
    assert.equal(centroCleanup.series, 1);
    assert.equal(centroCleanup.groupSessions, 2);
    assert.equal(centroCleanup.waitlistEntries, 3);
    assert.equal(centroCleanup.absences, 1);
    assert.equal(centroCleanup.blocks, 1);
    assert.deepEqual(demoCleanupExpected(["centro-estetica"]), {
      staff: 3,
      services: 6,
      resources: 5,
      packs: 1,
      resourceGroups: 1,
      categories: 3,
    });

    assert.equal(await prisma.booking.count(), 0);
    assert.equal(await prisma.bookingItem.count(), 0);
    assert.equal(await prisma.bookingEnvelope.count(), 0);
    assert.equal(await prisma.staffAllocation.count(), 0);
    assert.equal(await prisma.resourceExclusiveAllocation.count(), 0);
    assert.equal(await prisma.resourceSharedUsage.count(), 0);
    assert.equal(await prisma.groupSession.count(), 0);
    assert.equal(await prisma.groupSessionEnrollment.count(), 0);
    assert.equal(await prisma.groupSessionSeat.count(), 0);
    assert.equal(await prisma.series.count(), 0);
    assert.equal(await prisma.waitlistEntry.count(), 0);
    assert.equal(await prisma.waitlistOffer.count(), 0);
    assert.equal(await prisma.resourceGroup.count(), 0);
    assert.equal(await prisma.pack.count(), 0);
    assert.equal(await prisma.serviceCategory.count(), 0);
    assert.equal(await prisma.resourceBlock.count(), 0);
    assert.equal(await prisma.staffAbsence.count(), 0);
    assert.equal(await prisma.manualBlock.count(), 0);
    assert.equal(await prisma.customer.count(), 1);
    const remainingContacts = await prisma.customerContact.findMany({
      select: { customerId: true },
    });
    assert.ok(
      remainingContacts.every((contact) => contact.customerId === realCustomer.id),
    );
    assert.equal(
      await prisma.customerContact.count({
        where: { customerId: { startsWith: "demo-customer-centro-" } },
      }),
      0,
    );
    assert.equal(await prisma.customerConsent.count(), 0);
    assert.equal(await prisma.customerPreference.count(), 0);
    assert.equal(await prisma.service.count(), 1);
    assert.equal(await prisma.staff.count(), 2);

    // La configuración, la cuenta demo y los datos reales permanecen intactos.
    const settingsAfterCleanup = await prisma.businessSettings.findUniqueOrThrow({
      where: { id: 1 },
    });
    assert.equal(settingsAfterCleanup.templateSlug, "centro-estetica");
    assert.ok(await prisma.user.findFirst({ where: { email: demoEmail } }));
    assert.ok(await prisma.customer.findUnique({ where: { id: realCustomer.id } }));
    assert.ok(await prisma.service.findUnique({ where: { id: realService.id } }));
    assert.ok(await prisma.staff.findUnique({ where: { id: realStaff.id } }));
    assert.ok(await prisma.resource.findUnique({ where: { id: realResource.id } }));
  } finally {
    if (prismaClient) await prismaClient.$disconnect().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS "${testDatabase}" WITH (FORCE)`).catch(() => undefined);
    await admin.end();
    for (const key of envKeys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
