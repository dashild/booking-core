import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { config } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { localTimeToInstant } from "../../src/domain/time";

config({ path: ".env.development.local", quiet: true });

const sourceUrl = process.env.DATABASE_URL;
if (!sourceUrl) throw new Error("Falta DATABASE_URL para el test de dashboard.");
const testDatabase = `booking_core_dash_it_${randomUUID().slice(0, 8)}`;
const targetUrl = new URL(sourceUrl);
targetUrl.pathname = `/${testDatabase}`;
const target = targetUrl.toString();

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
    throw new Error(`prisma migrate deploy falló: ${result.stderr || result.stdout}`);
  }
}

const TZ = "Europe/Madrid";
const DAY = "2027-03-28";

function at(hour: number, minute = 0, date = DAY): Date {
  return localTimeToInstant(date, hour * 60 + minute, TZ);
}

test(
  "BC-DASH-01: métricas, scope, permisos, capacidad y preferencias en base aislada",
  { timeout: 180_000 },
  async () => {
    const maintenance = new URL(sourceUrl);
    maintenance.pathname = "/postgres";
    let admin: InstanceType<typeof Client>;
    try {
      admin = new Client({ connectionString: maintenance.toString() });
      await admin.connect();
    } catch {
      admin = new Client({ connectionString: sourceUrl });
      await admin.connect();
    }
    process.env.DATABASE_URL = target;
    process.env.DIRECT_URL = target;
    let prisma: typeof import("../../src/lib/prisma").prisma | null = null;

    try {
      await admin.query(`CREATE DATABASE "${testDatabase}"`);
      migrate();

      const { prisma: client } = await import("../../src/lib/prisma");
      prisma = client;
      const { getMetricsSnapshot, getMetricsSnapshotForUser, resolveMetricsScope } =
        await import("../../src/domain/dashboard-metrics");
      const {
        parseWidgetPreferencesFormData,
        readUserWidgetPreferences,
        writeUserWidgetPreferences,
      } = await import("../../src/dashild/widgets/preferences");
      const { loadNotificationBellState } = await import(
        "../../src/dashild/widgets/notification-bell-data"
      );
      const { BUILT_IN_ROLE_PERMISSIONS } = await import("../../src/domain/rbac");

      await prisma.businessSettings.create({
        data: {
          id: 1,
          name: "Dashboard IT",
          timezone: TZ,
          currency: "EUR",
        },
      });

      async function createUser(role: "owner" | "staff", label: string) {
        const suffix = randomUUID().slice(0, 8);
        return prisma!.user.create({
          data: {
            id: randomUUID(),
            name: `${label} ${suffix}`,
            email: `${label}-${suffix}@example.test`,
            emailVerified: true,
            role,
          },
          select: { id: true, role: true, email: true },
        });
      }

      const owner = await createUser("owner", "dash-owner");
      const staffUserA = await createUser("staff", "dash-staff-a");
      await createUser("staff", "dash-staff-b");

      const service1 = await prisma.service.create({
        data: {
          name: "Corte",
          slug: `corte-${randomUUID().slice(0, 8)}`,
          priceCents: 2500,
          durationMinutes: 30,
        },
        select: { id: true },
      });
      const service2 = await prisma.service.create({
        data: {
          name: "Peinado",
          slug: `peinado-${randomUUID().slice(0, 8)}`,
          priceCents: 4000,
          durationMinutes: 30,
        },
        select: { id: true },
      });
      const variant1 = await prisma.serviceVariant.create({
        data: {
          serviceId: service1.id,
          name: "Corto",
          slug: "corto",
        },
        select: { id: true },
      });
      const pack1 = await prisma.pack.create({
        data: {
          name: "Pack dúo",
          slug: `pack-duo-${randomUUID().slice(0, 8)}`,
          pricingMode: "fixed",
          fixedPriceCents: 5000,
        },
        select: { id: true },
      });

      const staffA = await prisma.staff.create({
        data: {
          firstName: "Ana",
          lastName: "A",
          userId: staffUserA.id,
        },
        select: { id: true },
      });
      const staffB = await prisma.staff.create({
        data: {
          firstName: "Luis",
          lastName: "B",
        },
        select: { id: true },
      });
      await prisma.staffService.createMany({
        data: [
          { staffId: staffA.id, serviceId: service1.id, enabled: true },
          { staffId: staffA.id, serviceId: service2.id, enabled: true },
          { staffId: staffB.id, serviceId: service1.id, enabled: true },
          { staffId: staffB.id, serviceId: service2.id, enabled: true },
        ],
      });

      function uniquePhone(): string {
        return `+346${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
      }
      async function createCustomer(input: {
        firstName: string;
        lastName: string;
        phone?: string;
        email?: string;
        mergedIntoId?: string;
        mergedAt?: Date;
      }) {
        const customer = await prisma!.customer.create({
          data: {
            firstName: input.firstName,
            lastName: input.lastName,
            ...(input.mergedIntoId ? { mergedIntoId: input.mergedIntoId } : {}),
            ...(input.mergedAt ? { mergedAt: input.mergedAt } : {}),
          },
          select: { id: true },
        });
        const contacts = [
          ...(input.phone
            ? [{ type: "phone" as const, value: input.phone, isPrimary: true }]
            : []),
          ...(input.email
            ? [{ type: "email" as const, value: input.email, isPrimary: true }]
            : []),
        ];
        if (contacts.length > 0) {
          await prisma!.customerContact.createMany({
            data: contacts.map((contact) => ({
              customerId: customer.id,
              ...contact,
            })),
          });
        }
        return customer;
      }
      const customerNew = await createCustomer({
        firstName: "Nueva",
        lastName: "Cliente",
        phone: uniquePhone(),
        email: `nueva-${randomUUID().slice(0, 8)}@example.test`,
      });
      const customerRecurring = await createCustomer({
        firstName: "Recurrente",
        lastName: "Cliente",
        phone: uniquePhone(),
        email: `recurrente-${randomUUID().slice(0, 8)}@example.test`,
      });
      const customerMerged = await createCustomer({
        firstName: "Fusionada",
        lastName: "Tombstone",
        phone: uniquePhone(),
        mergedIntoId: customerNew.id,
        mergedAt: new Date(),
      });
      const customerCancelled = await createCustomer({
        firstName: "Cancelada",
        lastName: "Solamente",
        phone: uniquePhone(),
      });

      // Horario de negocio de 9:00 a 17:00 (8 h) el domingo 28, cierre 15-16.
      await prisma.businessHour.create({
        data: { dayOfWeek: 0, opensMinute: 9 * 60, closesMinute: 17 * 60 },
      });
      await prisma.businessClosure.create({
        data: { startsAt: at(15), endsAt: at(16), reason: "Cierre IT" },
      });
      // Ausencia de staffA 10-11: disponible staffA = 6 h, staffB = 7 h.
      await prisma.staffAbsence.create({
        data: {
          staffId: staffA.id,
          kind: "absence",
          startsAt: at(10),
          endsAt: at(11),
          notes: "Ausencia IT",
        },
      });

      const statusPairs = {
        pending: { commercialStatus: "pending", fulfillmentStatus: "scheduled" },
        confirmed: { commercialStatus: "confirmed", fulfillmentStatus: "scheduled" },
        completed: { commercialStatus: "confirmed", fulfillmentStatus: "completed" },
        cancelled: { commercialStatus: "cancelled", fulfillmentStatus: "cancelled" },
        no_show: { commercialStatus: "confirmed", fulfillmentStatus: "no_show" },
      } as const;

      async function createBooking(input: {
        customerId: string;
        staffId: string;
        serviceId: string;
        startsAt: Date;
        endsAt: Date;
        status: "pending" | "confirmed" | "completed" | "cancelled" | "no_show";
        priceCents: number;
        packId?: string | null;
        items: Array<{
          serviceId: string;
          variantId?: string | null;
          priceCents: number;
          fulfillment: "scheduled" | "completed" | "cancelled" | "no_show";
          serviceName?: string;
        }>;
      }) {
        const pair = statusPairs[input.status];
        return prisma!.booking.create({
          data: {
            reference: `DASH-${randomUUID().slice(0, 10).toUpperCase()}`,
            customerId: input.customerId,
            currency: "EUR",
            policySnapshot: {},
            priceCents: input.priceCents,
            source: "manual",
            packId: input.packId ?? null,
            commercialStatus: pair.commercialStatus,
            fulfillmentStatus: pair.fulfillmentStatus,
            items: {
              create: input.items.map((item, index) => {
                const itemDuration = Math.round(
                  (input.endsAt.getTime() - input.startsAt.getTime()) / 60_000 / input.items.length,
                );
                const itemStart = new Date(
                  input.startsAt.getTime() + itemDuration * index * 60_000,
                );
                const itemEnd = new Date(itemStart.getTime() + itemDuration * 60_000);
                return {
                  serviceId: item.serviceId,
                  variantId: item.variantId ?? null,
                  staffId: input.staffId,
                  order: index + 1,
                  startsAt: itemStart,
                  endsAt: itemEnd,
                  durationMinutes: itemDuration,
                  priceCents: item.priceCents,
                  currency: "EUR",
                  policySnapshot: {},
                  fulfillment: item.fulfillment,
                  ...(item.fulfillment === "cancelled"
                    ? { cancelledAt: itemEnd }
                    : {}),
                  serviceNameSnapshot: item.serviceName ?? "Servicio",
                  staffNameSnapshot: "Profesional",
                };
              }),
            },
          },
          select: { id: true },
        });
      }

      // Reserva previa (fuera del periodo) para que c2 sea recurrente.
      const priorBooking = await createBooking({
        customerId: customerRecurring.id,
        staffId: staffA.id,
        serviceId: service1.id,
        startsAt: at(10, 0, "2027-03-27"),
        endsAt: at(10, 30, "2027-03-27"),
        status: "completed",
        priceCents: 2500,
        items: [
          {
            serviceId: service1.id,
            priceCents: 2500,
            fulfillment: "completed",
            serviceName: "Corte",
          },
        ],
      });

      // bA: confirmada, 2 items (uno completado), pack1, staffA 9-10.
      const bookingA = await createBooking({
        customerId: customerNew.id,
        staffId: staffA.id,
        serviceId: service1.id,
        startsAt: at(9),
        endsAt: at(10),
        status: "confirmed",
        priceCents: 6500,
        packId: pack1.id,
        items: [
          {
            serviceId: service1.id,
            variantId: variant1.id,
            priceCents: 2500,
            fulfillment: "completed",
            serviceName: "Corte",
          },
          {
            serviceId: service2.id,
            priceCents: 4000,
            fulfillment: "scheduled",
            serviceName: "Peinado",
          },
        ],
      });
      // bB: completada, pack1, staffB 11-12.
      const bookingB = await createBooking({
        customerId: customerRecurring.id,
        staffId: staffB.id,
        serviceId: service2.id,
        startsAt: at(11),
        endsAt: at(12),
        status: "completed",
        priceCents: 4000,
        packId: pack1.id,
        items: [
          {
            serviceId: service2.id,
            priceCents: 4000,
            fulfillment: "completed",
            serviceName: "Peinado",
          },
        ],
      });
      // bC: pendiente, staffA 16:15-16:45 (después del cierre 15-16).
      const bookingC = await createBooking({
        customerId: customerNew.id,
        staffId: staffA.id,
        serviceId: service2.id,
        startsAt: at(16, 15),
        endsAt: at(16, 45),
        status: "pending",
        priceCents: 3000,
        items: [
          {
            serviceId: service2.id,
            priceCents: 3000,
            fulfillment: "scheduled",
            serviceName: "Peinado",
          },
        ],
      });
      // bD: cancelada, staffA 13-13:30.
      await createBooking({
        customerId: customerCancelled.id,
        staffId: staffA.id,
        serviceId: service1.id,
        startsAt: at(13),
        endsAt: at(13, 30),
        status: "cancelled",
        priceCents: 2000,
        items: [
          {
            serviceId: service1.id,
            priceCents: 2000,
            fulfillment: "cancelled",
            serviceName: "Corte",
          },
        ],
      });
      // bE: no presentada, staffB 12:15-12:45.
      await createBooking({
        customerId: customerNew.id,
        staffId: staffB.id,
        serviceId: service1.id,
        startsAt: at(12, 15),
        endsAt: at(12, 45),
        status: "no_show",
        priceCents: 2000,
        items: [
          {
            serviceId: service1.id,
            priceCents: 2000,
            fulfillment: "no_show",
            serviceName: "Corte",
          },
        ],
      });
      // bF: confirmada de ficha fusionada, staffA 14-14:30.
      const bookingF = await createBooking({
        customerId: customerMerged.id,
        staffId: staffA.id,
        serviceId: service1.id,
        startsAt: at(14),
        endsAt: at(14, 30),
        status: "confirmed",
        priceCents: 1000,
        items: [
          {
            serviceId: service1.id,
            priceCents: 1000,
            fulfillment: "scheduled",
            serviceName: "Corte",
          },
        ],
      });

      // Capacidad: recurso shared (pico 2 con 3 usos solapados) y exclusivo.
      const resourceShared = await prisma.resource.create({
        data: { name: "Sala", slug: `sala-${randomUUID().slice(0, 6)}`, kind: "shared", capacity: 2 },
        select: { id: true },
      });
      const resourceExclusive = await prisma.resource.create({
        data: { name: "Láser", slug: `laser-${randomUUID().slice(0, 6)}`, kind: "exclusive", capacity: 1 },
        select: { id: true },
      });
      await prisma.resourceSharedUsage.createMany({
        data: [
          { resourceId: resourceShared.id, bookingId: bookingA.id, startsAt: at(9), endsAt: at(10), quantity: 1 },
          { resourceId: resourceShared.id, bookingId: bookingB.id, startsAt: at(9, 30), endsAt: at(10, 30), quantity: 1 },
          { resourceId: resourceShared.id, bookingId: bookingC.id, startsAt: at(10), endsAt: at(10, 30), quantity: 1 },
        ],
      });
      await prisma.resourceExclusiveAllocation.createMany({
        data: [
          { resourceId: resourceExclusive.id, bookingId: bookingA.id, occupiedFrom: at(9), occupiedUntil: at(10) },
          { resourceId: resourceExclusive.id, bookingId: bookingB.id, occupiedFrom: at(10), occupiedUntil: at(11) },
        ],
      });

      // Sesión grupal con 2 plazas activas + 1 cancelada, mínimo 4.
      const session = await prisma.groupSession.create({
        data: {
          name: "Clase IT",
          serviceId: service1.id,
          staffId: staffA.id,
          startsAt: at(10),
          endsAt: at(11),
          capacityMax: 5,
          capacityMin: 4,
          priceMode: "fixed",
          priceCents: 5000,
        },
        select: { id: true },
      });
      const enrollment = await prisma.groupSessionEnrollment.create({
        data: {
          sessionId: session.id,
          customerId: customerNew.id,
          status: "confirmed",
          seatsCount: 3,
          totalPriceCents: 15000,
        },
        select: { id: true },
      });
      await prisma.groupSessionSeat.createMany({
        data: [
          { sessionId: session.id, enrollmentId: enrollment.id, seatNumber: 1, status: "booked" },
          { sessionId: session.id, enrollmentId: enrollment.id, seatNumber: 2, status: "attended" },
          { sessionId: session.id, enrollmentId: enrollment.id, seatNumber: 3, status: "cancelled" },
        ],
      });

      const businessScope = { kind: "business" as const };
      const snapshot = await getMetricsSnapshot(prisma, {
        from: DAY,
        to: DAY,
        timezone: TZ,
        scope: businessScope,
        includeFinancial: true,
        currency: "EUR",
        filters: { compare: "true" },
      });

      assert.equal(snapshot.period.fromDate, DAY);
      assert.equal(snapshot.period.toDate, DAY);
      assert.equal(snapshot.period.to.getTime() - snapshot.period.from.getTime(), 23 * 60 * 60_000);
      assert.equal(snapshot.bookings.total, 6);
      assert.equal(snapshot.bookings.byStatus.confirmed, 2);
      assert.equal(snapshot.bookings.byStatus.pending, 1);
      assert.equal(snapshot.bookings.byStatus.completed, 1);
      assert.equal(snapshot.bookings.byStatus.cancelled, 1);
      assert.equal(snapshot.bookings.byStatus.no_show, 1);
      assert.equal(snapshot.bookings.active, 4);

      assert.equal(snapshot.services.performed, 2);
      assert.equal(snapshot.services.completedItems, 2);
      assert.equal(snapshot.services.cancelledItems, 1);
      assert.equal(snapshot.services.noShowItems, 1);
      assert.equal(snapshot.services.scheduledItems, 3);
      assert.equal(snapshot.services.totalItems, 7);

      assert.equal(snapshot.cancellations.cancelled, 1);
      assert.equal(snapshot.cancellations.noShow, 1);
      assert.equal(snapshot.cancellations.cancellationRate, 1 / 3);
      assert.equal(snapshot.cancellations.noShowRate, 1 / 3);

      assert.deepEqual(snapshot.customers, {
        newCount: 1,
        recurringCount: 1,
        total: 2,
        excludedMerged: 1,
      });

      // Disponible: negocio 8h - cierre 1h = 7h; staffA - ausencia 1h = 6h; staffB 7h → 13h = 780 min.
      // Ocupado previsto: bA 60 + bB 60 + bC 30 + bF 30 = 180 min.
      assert.equal(snapshot.occupancy.availableMinutes, 780);
      assert.equal(snapshot.occupancy.bookedMinutes, 180);
      assert.equal(snapshot.occupancy.rate, 180 / 780);
      assert.equal(snapshot.occupancy.daily.length, 1);
      assert.equal(snapshot.occupancy.daily[0]?.bookings, 6);
      assert.equal(snapshot.occupancy.daily[0]?.availableMinutes, 780);
      assert.equal(snapshot.occupancy.daily[0]?.bookedMinutes, 180);

      const shared = snapshot.capacity.shared.find(
        (row) => row.resourceId === resourceShared.id,
      );
      assert.ok(shared);
      assert.equal(shared.peakConcurrent, 2);
      assert.equal(shared.capacity, 2);
      assert.equal(shared.overCapacity, false);
      assert.equal(shared.committedMinutes, 150);
      // Día DST (23 h = 1380 min): 150 / (capacidad 2 × 1380 min).
      assert.equal(shared.utilizationRate, 150 / (2 * 1380));

      const exclusive = snapshot.capacity.exclusive.find(
        (row) => row.resourceId === resourceExclusive.id,
      );
      assert.ok(exclusive);
      assert.equal(exclusive.allocationCount, 2);
      assert.equal(exclusive.peakConcurrent, 1);
      assert.equal(exclusive.conflict, false);
      assert.equal(exclusive.committedMinutes, 120);

      assert.equal(snapshot.groupSessions.count, 1);
      assert.equal(snapshot.groupSessions.capacityMax, 5);
      assert.equal(snapshot.groupSessions.capacityMin, 4);
      assert.equal(snapshot.groupSessions.seatsOccupied, 2);
      assert.equal(snapshot.groupSessions.seatsAvailable, 3);
      assert.equal(snapshot.groupSessions.belowMinimumCount, 1);
      assert.equal(snapshot.groupSessions.occupancyRate, 2 / 5);

      assert.equal(snapshot.top.services[0]?.name, "Corte");
      assert.equal(snapshot.top.services[0]?.booked, 3);
      assert.equal(snapshot.top.services[0]?.completed, 1);
      assert.equal(snapshot.top.services[1]?.name, "Peinado");
      assert.equal(snapshot.top.services[1]?.booked, 3);
      assert.equal(snapshot.top.variants[0]?.name, "Corto");
      assert.equal(snapshot.top.variants[0]?.booked, 1);
      assert.equal(snapshot.top.packs[0]?.name, "Pack dúo");
      assert.equal(snapshot.top.packs[0]?.sales, 2);
      assert.equal(snapshot.top.packs[0]?.completed, 1);

      assert.equal(snapshot.amounts.forecastCents, 10500);
      assert.equal(snapshot.amounts.realizedCents, 6500);
      assert.equal(snapshot.amounts.collectedCents, null);
      assert.equal(snapshot.amounts.collectedAvailable, false);

      // Comparación: día anterior 2027-03-27 solo tiene la reserva previa de c2.
      assert.equal(snapshot.compare, true);
      assert.ok(snapshot.comparison);
      assert.equal(snapshot.comparison.period.fromDate, "2027-03-27");
      assert.equal(snapshot.comparison.period.toDate, "2027-03-27");
      assert.equal(snapshot.comparison.bookings.total, 1);
      assert.equal(snapshot.comparison.services.performed, 1);
      assert.equal(snapshot.comparison.occupancy.bookedMinutes, 30);

      // Filtros opcionales seguros.
      const confirmedOnly = await getMetricsSnapshot(prisma, {
        from: DAY,
        to: DAY,
        timezone: TZ,
        scope: businessScope,
        filters: { status: "confirmed" },
      });
      assert.equal(confirmedOnly.bookings.total, 2);
      assert.equal(confirmedOnly.amounts.forecastCents, null);
      assert.equal(confirmedOnly.amounts.realizedCents, null);
      assert.equal(confirmedOnly.amounts.collectedCents, null);
      assert.equal(confirmedOnly.amounts.collectedAvailable, false);

      const serviceOnly = await getMetricsSnapshot(prisma, {
        from: DAY,
        to: DAY,
        timezone: TZ,
        scope: businessScope,
        filters: { serviceId: service1.id },
      });
      assert.equal(serviceOnly.bookings.total, 4);

      // Scope staff explícito (Staff.userId = user.id), sin permiso financiero.
      const staffAccess = await resolveMetricsScope(prisma, {
        id: staffUserA.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.staff],
      });
      assert.equal(staffAccess.access.canView, true);
      assert.equal(staffAccess.access.canViewFinancial, false);
      assert.deepEqual(staffAccess.scope, { kind: "staff", staffId: staffA.id });
      const staffSnapshot = await getMetricsSnapshot(prisma, {
        from: DAY,
        to: DAY,
        timezone: TZ,
        scope: staffAccess.scope!,
        includeFinancial: staffAccess.access.canViewFinancial,
      });
      assert.equal(staffSnapshot.bookings.total, 4);
      assert.equal(staffSnapshot.services.performed, 1);
      assert.deepEqual(staffSnapshot.customers, {
        newCount: 1,
        recurringCount: 0,
        total: 1,
        excludedMerged: 1,
      });
      assert.equal(staffSnapshot.occupancy.availableMinutes, 360);
      assert.equal(staffSnapshot.occupancy.bookedMinutes, 120);
      assert.equal(staffSnapshot.occupancy.rate, 120 / 360);
      assert.equal(staffSnapshot.amounts.forecastCents, null);
      assert.equal(staffSnapshot.amounts.realizedCents, null);
      const staffShared = staffSnapshot.capacity.shared.find(
        (row) => row.resourceId === resourceShared.id,
      );
      assert.ok(staffShared);
      assert.equal(staffShared.peakConcurrent, 1);
      assert.equal(staffShared.committedMinutes, 90);
      const staffExclusive = staffSnapshot.capacity.exclusive.find(
        (row) => row.resourceId === resourceExclusive.id,
      );
      assert.ok(staffExclusive);
      assert.equal(staffExclusive.allocationCount, 1);
      assert.equal(staffExclusive.committedMinutes, 60);

      // Staff sin ficha Staff: ámbito vacío, nunca datos de negocio.
      const orphan = await prisma.user.create({
        data: {
          id: randomUUID(),
          name: "Sin ficha",
          email: `orphan-${randomUUID().slice(0, 8)}@example.test`,
          emailVerified: true,
          role: "staff",
        },
        select: { id: true },
      });
      const orphanAccess = await resolveMetricsScope(prisma, {
        id: orphan.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.staff],
      });
      assert.deepEqual(orphanAccess.scope, { kind: "staff", staffId: null });
      const orphanSnapshot = await getMetricsSnapshot(prisma, {
        from: DAY,
        to: DAY,
        timezone: TZ,
        scope: orphanAccess.scope!,
      });
      assert.equal(orphanSnapshot.bookings.total, 0);
      assert.equal(orphanSnapshot.occupancy.bookedMinutes, 0);
      assert.equal(orphanSnapshot.capacity.shared.length, 0);

      // Owner/recepción ven negocio; owner tiene permiso financiero.
      const ownerAccess = await resolveMetricsScope(prisma, {
        id: owner.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner],
      });
      assert.equal(ownerAccess.access.canViewFinancial, true);
      assert.deepEqual(ownerAccess.scope, { kind: "business" });
      const receptionAccess = await resolveMetricsScope(prisma, {
        id: owner.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.receptionist],
      });
      assert.equal(receptionAccess.access.canViewFinancial, false);
      assert.deepEqual(receptionAccess.scope, { kind: "business" });

      const ownerSnapshot = await getMetricsSnapshotForUser(
        prisma,
        { id: owner.id, permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner] },
        { from: DAY, to: DAY, timezone: TZ },
      );
      assert.ok(ownerSnapshot);
      assert.equal(ownerSnapshot.amounts.forecastCents, 10500);
      assert.equal(ownerSnapshot.amounts.collectedCents, null);
      const staffSnapshotForUser = await getMetricsSnapshotForUser(
        prisma,
        { id: staffUserA.id, permissions: [...BUILT_IN_ROLE_PERMISSIONS.staff] },
        { from: DAY, to: DAY, timezone: TZ },
      );
      assert.ok(staffSnapshotForUser);
      assert.equal(staffSnapshotForUser.bookings.total, 4);
      assert.equal(staffSnapshotForUser.amounts.forecastCents, null);
      assert.equal(
        await getMetricsSnapshotForUser(
          prisma,
          { id: owner.id, permissions: [...BUILT_IN_ROLE_PERMISSIONS.customer] },
          { from: DAY, to: DAY, timezone: TZ },
        ),
        null,
      );

      // Preferencias persistentes en User.dashboardPreferences.
      const allowedIds = ["overview", "upcoming"];
      const preferences = {
        order: ["upcoming", "overview"],
        widths: { overview: "half" as const },
        hidden: ["upcoming"],
      };
      await writeUserWidgetPreferences(
        staffUserA.id,
        preferences,
        allowedIds,
        prisma,
      );
      const storedPreferences = await readUserWidgetPreferences(
        staffUserA.id,
        allowedIds,
        prisma,
      );
      assert.deepEqual(storedPreferences, preferences);
      const rawUser = await prisma.user.findUniqueOrThrow({
        where: { id: staffUserA.id },
        select: { dashboardPreferences: true },
      });
      assert.deepEqual(rawUser.dashboardPreferences, preferences);
      await assert.rejects(
        () =>
          writeUserWidgetPreferences(
            staffUserA.id,
            { widths: { overview: "giant" } },
            allowedIds,
            prisma!,
          ),
        /Preferencias de widgets no válidas/,
      );
      assert.equal(
        await readUserWidgetPreferences("usuario-inexistente", allowedIds, prisma),
        null,
      );
      const form = new FormData();
      form.set("widgetIds", JSON.stringify(allowedIds));
      form.set("order:upcoming", "0");
      form.set("order:overview", "1");
      form.set("width:overview", "two-thirds");
      const parsedForm = parseWidgetPreferencesFormData(form, allowedIds);
      assert.equal(parsedForm.ok, true);
      if (parsedForm.ok) {
        assert.deepEqual(parsedForm.value, {
          order: ["upcoming", "overview"],
          widths: { overview: "two-thirds" },
          hidden: [],
        });
      }

      // Campana: contador de no leídas por usuario, solo con notification.view.
      await prisma.internalNotification.createMany({
        data: [
          {
            userId: staffUserA.id,
            kind: "test",
            title: "Sin leer",
            body: "Cuerpo",
          },
          {
            userId: staffUserA.id,
            kind: "test",
            title: "Leída",
            body: "Cuerpo",
            readAt: new Date(),
          },
          {
            userId: staffUserA.id,
            kind: "test",
            title: "Descartada",
            body: "Cuerpo",
            dismissedAt: new Date(),
          },
        ],
      });
      assert.deepEqual(
        await loadNotificationBellState(prisma, {
          id: staffUserA.id,
          permissions: ["notification.view"],
        }),
        { unreadCount: 1 },
      );
      assert.equal(
        await loadNotificationBellState(prisma, {
          id: staffUserA.id,
          permissions: ["booking.view"],
        }),
        null,
      );
      assert.deepEqual(
        await loadNotificationBellState(prisma, {
          id: owner.id,
          permissions: ["notification.view"],
        }),
        { unreadCount: 0 },
      );

      // El booking previo existe y no se contabilizó en el periodo actual.
      assert.ok(priorBooking.id);
      assert.ok(bookingF.id);
    } finally {
      if (prisma) await prisma.$disconnect();
      await admin
        .query(`DROP DATABASE IF EXISTS "${testDatabase}" WITH (FORCE)`)
        .catch(() => undefined);
      await admin.end();
    }
  },
);
