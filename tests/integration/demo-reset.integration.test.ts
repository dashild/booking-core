import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";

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

test("reset demo: base aislada, datos representativos, reset atómico con sesiones activas", { timeout: 120_000 }, async () => {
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
    const { prisma } = await import("../../src/lib/prisma");
    prismaClient = prisma;

    // Rechaza bases no autorizadas antes de tocar datos.
    process.env.DEMO_ALLOWED_DB_HOSTS = "example.invalid";
    await assert.rejects(() => resetDemoData(), /base aislada de la demo/);
    assert.equal(await prisma.user.count(), 0);
    assert.equal(await prisma.businessSettings.count(), 0);

    process.env.DEMO_ALLOWED_DB_HOSTS = targetUrl.hostname;
    const first = await resetDemoData();
    assert.equal(first.ok, true);
    assert.equal(first.demoEmail, demoEmail);

    const settings = await prisma.businessSettings.findUniqueOrThrow({ where: { id: 1 } });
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

    const customers = await prisma.customer.findMany({ select: { phone: true, email: true } });
    assert.equal(customers.length, 20);
    assert.ok(customers.every((customer) => customer.phone.startsWith("+340000")));
    assert.ok(customers.every((customer) => !customer.email || customer.email.endsWith(".test")));

    const bookings = await prisma.booking.findMany({
      select: { staffId: true, serviceId: true, status: true, startsAt: true },
    });
    assert.equal(bookings.length, 23);
    const now = Date.now();
    assert.ok(bookings.some((booking) => booking.startsAt.getTime() < now));
    assert.ok(bookings.some((booking) => booking.startsAt.getTime() > now));
    assert.deepEqual(
      new Set(bookings.map((booking) => booking.status)),
      new Set(["pending", "confirmed", "in_progress", "completed", "cancelled", "no_show"]),
    );
    assert.equal(new Set(bookings.map((booking) => booking.staffId)).size, 3);
    assert.equal(new Set(bookings.map((booking) => booking.serviceId)).size, 6);
    const localTimes = new Set(
      bookings.map((booking) =>
        new Intl.DateTimeFormat("es-ES", {
          timeZone: "Europe/Madrid",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(booking.startsAt),
      ),
    );
    assert.ok(localTimes.size >= 8, `horarios variados: ${localTimes.size}`);
    assert.ok(
      bookings.every(
        (booking) =>
          booking.startsAt.getTime() > now - 10 * 86_400_000 &&
          booking.startsAt.getTime() < now + 30 * 86_400_000,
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
        phone: `+3460${String(Math.floor(1000000 + Math.random() * 8999999))}`,
      },
    });

    const second = await resetDemoData();
    assert.equal(second.ok, true);
    assert.equal(await prisma.session.count(), 0);
    const usersAfter = await prisma.user.findMany({ select: { id: true, email: true } });
    assert.deepEqual(usersAfter.map((user) => user.email), [demoEmail]);
    assert.equal(await prisma.customer.count(), 20);
    assert.equal(await prisma.booking.count(), 23);
    const staffAfter = await prisma.staff.findMany({ select: { active: true, userId: true } });
    assert.equal(staffAfter.filter((member) => member.active).length, 3);
    assert.equal(
      staffAfter.find((member) => member.userId === usersAfter[0]?.id)?.active,
      false,
    );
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
