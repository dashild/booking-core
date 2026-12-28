import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { PDFDocument } from "pdf-lib";
import { config } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { localTimeToInstant } from "../../src/domain/time";

config({ path: ".env.development.local", quiet: true });

const sourceUrl = process.env.DATABASE_URL;
if (!sourceUrl) throw new Error("Falta DATABASE_URL para el test de informes.");
const testDatabase = `booking_core_reports_it_${randomUUID().slice(0, 8)}`;
const targetUrl = new URL(sourceUrl);
targetUrl.pathname = `/${testDatabase}`;
const target = targetUrl.toString();

const TZ = "Europe/Madrid";
const DAY = "2027-03-28";

function at(hour: number, minute = 0, date = DAY): Date {
  return localTimeToInstant(date, hour * 60 + minute, TZ);
}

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
    throw new Error(
      `prisma migrate deploy falló: ${result.stderr || result.stdout}`,
    );
  }
}

function uniquePhone(): string {
  return `+346${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
}

test(
  "BC-REP-01: informes, permisos/scope, filtros, export CSV/PDF y auditoría sin PII",
  { timeout: 240_000 },
  async () => {
    const maintenance = new URL(sourceUrl!);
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
      const reports = await import("../../src/domain/reports");
      const { BUILT_IN_ROLE_PERMISSIONS } = await import("../../src/domain/rbac");
      const { AUDIT_EVENT_LABELS, AUDIT_EVENT_TYPES } = await import(
        "../../src/domain/audit"
      );
      const {
        getReportData,
        getReportCsv,
        getReportPdf,
        getReportFormOptions,
        listReportDefinitions,
        resolveReportAccess,
        ReportError,
      } = reports;

      assert.equal(AUDIT_EVENT_TYPES.reportViewed, "report.viewed");
      assert.equal(AUDIT_EVENT_TYPES.reportExported, "report.exported");
      assert.equal(AUDIT_EVENT_LABELS["report.viewed"], "Informe consultado");
      assert.equal(AUDIT_EVENT_LABELS["report.exported"], "Informe exportado");

      await prisma.businessSettings.create({
        data: {
          id: 1,
          name: "Informes IT",
          legalName: "Informes IT S.L.",
          taxId: "B12345678",
          timezone: TZ,
          locale: "es-ES",
          currency: "EUR",
        },
      });
      await prisma.businessHour.create({
        data: { dayOfWeek: 0, opensMinute: 9 * 60, closesMinute: 17 * 60 },
      });
      await prisma.businessClosure.create({
        data: { startsAt: at(15), endsAt: at(16), reason: "Cierre IT" },
      });

      const suffix = randomUUID().slice(0, 8);
      async function createUser(role: string, label: string) {
        return prisma!.user.create({
          data: {
            id: randomUUID(),
            name: `${label} ${suffix}`,
            email: `${label}-${suffix}@example.test`,
            emailVerified: true,
            role,
          },
          select: { id: true, role: true },
        });
      }
      const owner = await createUser("owner", "rep-owner");
      const receptionist = await createUser("receptionist", "rep-reception");
      const staffUserA = await createUser("staff", "rep-staff-a");
      const staffUserB = await createUser("staff", "rep-staff-b");
      const orphanStaffUser = await createUser("staff", "rep-staff-orphan");
      const customerUser = await createUser("customer", "rep-customer");

      const category1 = await prisma.serviceCategory.create({
        data: { name: "Corte", slug: `cat-corte-${suffix}` },
        select: { id: true },
      });
      const category2 = await prisma.serviceCategory.create({
        data: { name: "Color", slug: `cat-color-${suffix}` },
        select: { id: true },
      });
      const service1 = await prisma.service.create({
        data: {
          name: "Corte",
          slug: `corte-${suffix}`,
          priceCents: 2500,
          durationMinutes: 30,
          categoryId: category1.id,
        },
        select: { id: true },
      });
      const service2 = await prisma.service.create({
        data: {
          name: "Peinado",
          slug: `peinado-${suffix}`,
          priceCents: 4000,
          durationMinutes: 30,
          categoryId: category2.id,
        },
        select: { id: true },
      });
      const variant1 = await prisma.serviceVariant.create({
        data: { serviceId: service1.id, name: "Corto", slug: `corto-${suffix}` },
        select: { id: true },
      });
      const pack1 = await prisma.pack.create({
        data: {
          name: "Pack dúo",
          slug: `pack-duo-${suffix}`,
          pricingMode: "fixed",
          fixedPriceCents: 5000,
        },
        select: { id: true },
      });
      const staffA = await prisma.staff.create({
        data: {
          firstName: "Ana",
          lastName: "Informes",
          userId: staffUserA.id,
        },
        select: { id: true },
      });
      const staffB = await prisma.staff.create({
        data: {
          firstName: "Luis",
          lastName: "Informes",
          userId: staffUserB.id,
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
      await prisma.staffAbsence.create({
        data: {
          staffId: staffA.id,
          kind: "absence",
          startsAt: at(10),
          endsAt: at(11),
          notes: "Ausencia IT",
        },
      });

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
        lastName: "Informe",
        phone: uniquePhone(),
        email: `nueva-${suffix}@example.test`,
      });
      const customerRecurring = await createCustomer({
        firstName: "Recurrente",
        lastName: "Informe",
        phone: uniquePhone(),
        email: `recurrente-${suffix}@example.test`,
      });
      const customerMerged = await createCustomer({
        firstName: "Fusionada",
        lastName: "Tombstone",
        phone: uniquePhone(),
        mergedIntoId: customerNew.id,
        mergedAt: new Date(),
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
          startsAt?: Date;
          endsAt?: Date;
        }>;
      }) {
        const durationMinutes = Math.round(
          (input.endsAt.getTime() - input.startsAt.getTime()) / 60_000,
        );
        const itemCount = input.items.length;
        const pair = statusPairs[input.status];
        return prisma!.booking.create({
          data: {
            reference: `REP-${randomUUID().slice(0, 10).toUpperCase()}`,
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
                const itemDuration = Math.max(
                  1,
                  Math.round(durationMinutes / itemCount),
                );
                const itemStart =
                  item.startsAt ??
                  new Date(
                    input.startsAt.getTime() + itemDuration * index * 60_000,
                  );
                const itemEnd =
                  item.endsAt ??
                  new Date(itemStart.getTime() + itemDuration * 60_000);
                return {
                  serviceId: item.serviceId,
                  variantId: item.variantId ?? null,
                  staffId: input.staffId,
                  order: index + 1,
                  startsAt: itemStart,
                  endsAt: itemEnd,
                  durationMinutes: Math.round(
                    (itemEnd.getTime() - itemStart.getTime()) / 60_000,
                  ),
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
            startsAt: at(9),
            endsAt: at(9, 30),
          },
          {
            serviceId: service2.id,
            priceCents: 4000,
            fulfillment: "scheduled",
            serviceName: "Peinado",
            startsAt: at(9, 30),
            endsAt: at(10),
          },
        ],
      });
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
      const bookingD = await createBooking({
        customerId: customerMerged.id,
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
      const bookingE = await createBooking({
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

      const resourceShared = await prisma.resource.create({
        data: {
          name: "Sala compartida",
          slug: `sala-${suffix}`,
          kind: "shared",
          capacity: 2,
        },
        select: { id: true },
      });
      const resourceExclusive = await prisma.resource.create({
        data: {
          name: "Láser",
          slug: `laser-${suffix}`,
          kind: "exclusive",
          capacity: 1,
        },
        select: { id: true },
      });
      await prisma.resourceSharedUsage.createMany({
        data: [
          {
            resourceId: resourceShared.id,
            bookingId: bookingA.id,
            startsAt: at(9),
            endsAt: at(10),
            quantity: 1,
          },
          {
            resourceId: resourceShared.id,
            bookingId: bookingB.id,
            startsAt: at(9, 30),
            endsAt: at(10, 30),
            quantity: 1,
          },
          {
            resourceId: resourceShared.id,
            bookingId: bookingC.id,
            startsAt: at(16, 15),
            endsAt: at(16, 45),
            quantity: 1,
          },
        ],
      });
      await prisma.resourceExclusiveAllocation.createMany({
        data: [
          {
            resourceId: resourceExclusive.id,
            bookingId: bookingA.id,
            occupiedFrom: at(9),
            occupiedUntil: at(10),
          },
          {
            resourceId: resourceExclusive.id,
            bookingId: bookingB.id,
            occupiedFrom: at(10),
            occupiedUntil: at(11),
          },
        ],
      });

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
          {
            sessionId: session.id,
            enrollmentId: enrollment.id,
            seatNumber: 1,
            status: "booked",
          },
          {
            sessionId: session.id,
            enrollmentId: enrollment.id,
            seatNumber: 2,
            status: "attended",
          },
          {
            sessionId: session.id,
            enrollmentId: enrollment.id,
            seatNumber: 3,
            status: "cancelled",
          },
        ],
      });

      void priorBooking;
      void bookingD;
      void bookingE;
      void bookingF;

      const ownerActor = {
        id: owner.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner],
        role: owner.role,
        locale: "es",
      };
      const receptionActor = {
        id: receptionist.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.receptionist],
        role: receptionist.role,
        locale: "es",
      };
      const staffAActor = {
        id: staffUserA.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.staff],
        role: staffUserA.role,
        locale: "es",
      };
      const orphanActor = {
        id: orphanStaffUser.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.staff],
        role: orphanStaffUser.role,
        locale: "es",
      };
      const customerActor = {
        id: customerUser.id,
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.customer],
        role: customerUser.role,
        locale: "es",
      };

      assert.equal(
        resolveReportAccess(ownerActor).scope,
        "business",
      );
      assert.deepEqual(
        listReportDefinitions(receptionActor).map((definition) => definition.key),
        ["overview", "staff", "resources", "sessions", "catalog"],
      );
      assert.ok(
        listReportDefinitions(ownerActor).some(
          (definition) => definition.key === "financial",
        ),
      );

      const fixedNow = new Date("2027-04-02T09:00:00.000Z");
      const ownerOverview = await getReportData({
        reportKey: "overview",
        filters: { from: DAY, to: DAY, compare: "1" },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.equal(ownerOverview.scope, "business");
      assert.equal(ownerOverview.canViewFinancial, true);
      assert.equal(ownerOverview.period.fromDate, DAY);
      assert.equal(ownerOverview.period.toDate, DAY);
      assert.equal(ownerOverview.period.compare, true);
      assert.deepEqual(ownerOverview.period.previous, {
        fromDate: "2027-03-27",
        toDate: "2027-03-27",
      });
      const summaryTable = ownerOverview.tables.find((table) => table.key === "summary");
      assert.ok(summaryTable);
      assert.ok(summaryTable.columns.some((column) => column.key === "previous"));
      assert.ok(summaryTable.columns.some((column) => column.key === "variation"));
      const totalBookingsRow = summaryTable.rows.find(
        (row) => row.indicator === "Reservas totales",
      );
      assert.ok(totalBookingsRow);
      assert.equal(totalBookingsRow.value, 6);
      assert.equal(totalBookingsRow.previous, 1);
      const performedRow = summaryTable.rows.find(
        (row) => row.indicator === "Servicios realizados",
      );
      assert.equal(performedRow?.value, 2);
      const newCustomers = summaryTable.rows.find(
        (row) => row.indicator === "Clientes nuevos",
      );
      assert.equal(newCustomers?.value, 1);
      const recurringCustomers = summaryTable.rows.find(
        (row) => row.indicator === "Clientes recurrentes",
      );
      assert.equal(recurringCustomers?.value, 1);

      const amountsTable = ownerOverview.tables.find((table) => table.key === "amounts");
      assert.ok(amountsTable, "Owner con report.financial ve importes");
      const forecastRow = amountsTable.rows.find(
        (row) => row.concept === "Importe previsto",
      );
      const realizedRow = amountsTable.rows.find(
        (row) => row.concept === "Importe realizado",
      );
      const collectedRow = amountsTable.rows.find(
        (row) => row.concept === "Cobros registrados",
      );
      assert.equal(forecastRow?.amount, 105);
      assert.equal(realizedRow?.amount, 65);
      assert.equal(collectedRow?.amount, "—");

      const ownerViewedAudit = await prisma.auditEvent.findFirst({
        where: { id: ownerOverview.auditEventId },
      });
      assert.ok(ownerViewedAudit);
      assert.equal(ownerViewedAudit.eventType, AUDIT_EVENT_TYPES.reportViewed);
      assert.equal(ownerViewedAudit.entityType, "Report");
      assert.equal(ownerViewedAudit.entityId, "overview");
      assert.equal(ownerViewedAudit.actorUserId, owner.id);
      const viewedValues = ownerViewedAudit.newValues as Record<string, unknown>;
      assert.equal(viewedValues.reportKey, "overview");
      assert.equal(viewedValues.scope, "business");
      assert.equal(viewedValues.locale, "es");
      assert.equal(viewedValues.includesFinancial, true);
      assert.equal(typeof viewedValues.filterHash, "string");
      assert.match(String(viewedValues.filterHash), /^[0-9a-f]{64}$/);
      const viewedSerialized = JSON.stringify(viewedValues);
      assert.ok(!viewedSerialized.includes(`nueva-${suffix}@example.test`));
      assert.ok(!viewedSerialized.includes("Nueva"));

      const receptionOverview = await getReportData({
        reportKey: "overview",
        filters: { from: DAY, to: DAY },
        actor: receptionActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.equal(receptionOverview.canViewFinancial, false);
      assert.equal(
        receptionOverview.tables.some((table) => table.key === "amounts"),
        false,
      );
      assert.ok(
        !JSON.stringify(receptionOverview.tables).includes("Importe previsto"),
      );
      assert.ok(
        !JSON.stringify(receptionOverview.tables).includes("Cobros registrados"),
      );
      await assert.rejects(
        () =>
          getReportData({
            reportKey: "financial",
            filters: { from: DAY, to: DAY },
            actor: receptionActor,
            db: prisma!,
            now: fixedNow,
          }),
        (error: unknown) =>
          typeof error === "object" &&
          error !== null &&
          "name" in error &&
          (error as { name?: string }).name === "PermissionDeniedError",
      );

      const ownerFinancial = await getReportData({
        reportKey: "financial",
        filters: { from: DAY, to: DAY },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.equal(ownerFinancial.tables.length, 1);
      assert.equal(ownerFinancial.tables[0].key, "amounts");

      const staffOverview = await getReportData({
        reportKey: "overview",
        filters: { from: DAY, to: DAY },
        actor: staffAActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.equal(staffOverview.scope, "staff");
      assert.equal(staffOverview.canViewFinancial, false);
      const staffSummary = staffOverview.tables.find((table) => table.key === "summary");
      assert.ok(staffSummary);
      assert.equal(
        staffSummary.rows.find((row) => row.indicator === "Reservas totales")?.value,
        4,
      );
      assert.equal(
        staffSummary.rows.find((row) => row.indicator === "Servicios realizados")?.value,
        1,
      );
      assert.equal(
        staffSummary.rows.find((row) => row.indicator === "Clientes nuevos")?.value,
        1,
      );
      assert.equal(
        staffSummary.rows.find((row) => row.indicator === "Clientes recurrentes")?.value,
        0,
      );
      assert.equal(
        staffSummary.rows.find((row) => row.indicator === "Minutos disponibles")?.value,
        360,
      );
      assert.equal(
        staffSummary.rows.find((row) => row.indicator === "Minutos reservados")?.value,
        120,
      );
      assert.equal(
        staffOverview.tables.some((table) => table.key === "amounts"),
        false,
      );

      await assert.rejects(
        () =>
          getReportData({
            reportKey: "overview",
            filters: { from: DAY, to: DAY, staffId: staffB.id },
            actor: staffAActor,
            db: prisma!,
            now: fixedNow,
          }),
        (error: unknown) =>
          typeof error === "object" &&
          error !== null &&
          "name" in error &&
          (error as { name?: string }).name === "PermissionDeniedError",
      );

      const orphanOverview = await getReportData({
        reportKey: "overview",
        filters: { from: DAY, to: DAY },
        actor: orphanActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.equal(orphanOverview.scope, "staff");
      assert.ok(orphanOverview.tables.every((table) => table.rows.length === 0));

      await assert.rejects(
        () =>
          getReportData({
            reportKey: "overview",
            filters: { from: DAY, to: DAY },
            actor: customerActor,
            db: prisma!,
            now: fixedNow,
          }),
        (error: unknown) =>
          typeof error === "object" &&
          error !== null &&
          "name" in error &&
          (error as { name?: string }).name === "PermissionDeniedError",
      );

      await assert.rejects(
        () =>
          getReportData({
            reportKey: "overview",
            filters: { from: "2027-02-30", to: DAY },
            actor: ownerActor,
            db: prisma!,
            now: fixedNow,
          }),
        (error: unknown) =>
          error instanceof ReportError && error.code === "invalid_filters",
      );

      const ownerResources = await getReportData({
        reportKey: "resources",
        filters: { from: DAY, to: DAY },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      const resourcesTable = ownerResources.tables.find(
        (table) => table.key === "resources",
      );
      assert.ok(resourcesTable);
      const sharedRow = resourcesTable.rows.find(
        (row) => row.resource === "Sala compartida",
      );
      assert.ok(sharedRow);
      assert.equal(sharedRow.uses, 3);
      assert.equal(sharedRow.peak, 2);
      assert.equal(sharedRow.committedMinutes, 150);
      const exclusiveRow = resourcesTable.rows.find(
        (row) => row.resource === "Láser",
      );
      assert.ok(exclusiveRow);
      assert.equal(exclusiveRow.uses, 2);
      assert.equal(exclusiveRow.peak, 1);
      assert.equal(exclusiveRow.committedMinutes, 120);

      const resourceFiltered = await getReportData({
        reportKey: "resources",
        filters: { from: DAY, to: DAY, resourceId: resourceShared.id },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.equal(
        resourceFiltered.tables[0].rows.length,
        1,
      );
      assert.equal(resourceFiltered.tables[0].rows[0].resource, "Sala compartida");

      const staffFiltered = await getReportData({
        reportKey: "overview",
        filters: { from: DAY, to: DAY, staffId: staffB.id },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      const filteredSummary = staffFiltered.tables.find(
        (table) => table.key === "summary",
      );
      assert.equal(
        filteredSummary?.rows.find((row) => row.indicator === "Reservas totales")
          ?.value,
        2,
      );

      const categoryFiltered = await getReportData({
        reportKey: "overview",
        filters: { from: DAY, to: DAY, categoryId: category1.id },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.equal(
        categoryFiltered.tables
          .find((table) => table.key === "summary")
          ?.rows.find((row) => row.indicator === "Reservas totales")?.value,
        4,
      );

      const ownerStaffReport = await getReportData({
        reportKey: "staff",
        filters: { from: DAY, to: DAY },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      const ownerStaffTable = ownerStaffReport.tables.find(
        (table) => table.key === "staff",
      );
      assert.ok(ownerStaffTable);
      assert.ok(ownerStaffTable.columns.some((column) => column.key === "forecast"));
      assert.equal(ownerStaffTable.rows.length, 2);
      const anaRow = ownerStaffTable.rows.find((row) => row.staff === "Ana Informes");
      assert.ok(anaRow);
      assert.equal(anaRow.bookings, 4);
      assert.equal(anaRow.performed, 1);
      assert.equal(anaRow.cancelled, 1);
      assert.equal(anaRow.noShow, 0);
      assert.equal(anaRow.forecast, 105);
      assert.equal(anaRow.realized, 25);
      const luisRow = ownerStaffTable.rows.find((row) => row.staff === "Luis Informes");
      assert.ok(luisRow);
      assert.equal(luisRow.bookings, 2);
      assert.equal(luisRow.noShow, 1);
      assert.equal(luisRow.realized, 40);

      const staffOwnReport = await getReportData({
        reportKey: "staff",
        filters: { from: DAY, to: DAY },
        actor: staffAActor,
        db: prisma!,
        now: fixedNow,
      });
      const staffOwnTable = staffOwnReport.tables.find((table) => table.key === "staff");
      assert.equal(staffOwnTable?.rows.length, 1);
      assert.equal(staffOwnTable?.rows[0].staff, "Ana Informes");
      assert.ok(
        !staffOwnTable?.columns.some(
          (column) => column.key === "forecast" || column.key === "realized",
        ),
      );

      const receptionStaffReport = await getReportData({
        reportKey: "staff",
        filters: { from: DAY, to: DAY },
        actor: receptionActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.ok(
        !receptionStaffReport.tables[0].columns.some(
          (column) => column.key === "forecast" || column.key === "realized",
        ),
      );

      const sessionsReport = await getReportData({
        reportKey: "sessions",
        filters: { from: DAY, to: DAY },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      const sessionsDetail = sessionsReport.tables.find(
        (table) => table.key === "sessions-detail",
      );
      assert.ok(sessionsDetail);
      assert.equal(sessionsDetail.rows.length, 1);
      assert.equal(sessionsDetail.rows[0].name, "Clase IT");
      assert.equal(sessionsDetail.rows[0].occupied, 2);
      assert.equal(sessionsDetail.rows[0].available, 3);
      assert.equal(sessionsDetail.rows[0].belowMinimum, "Sí");
      assert.ok(!JSON.stringify(sessionsReport.tables).includes("Nueva"));

      const catalogReport = await getReportData({
        reportKey: "catalog",
        filters: { from: DAY, to: DAY },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      const servicesTable = catalogReport.tables.find((table) => table.key === "services");
      assert.ok(servicesTable);
      assert.equal(
        servicesTable.rows.find((row) => row.name === "Corte")?.booked,
        3,
      );
      const packsTable = catalogReport.tables.find((table) => table.key === "packs");
      assert.ok(packsTable);
      assert.equal(packsTable.rows.find((row) => row.name === "Pack dúo")?.booked, 2);

      const ownerCsv = await getReportCsv({
        reportKey: "overview",
        filters: { from: DAY, to: DAY },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
        channel: "panel",
      });
      assert.equal(ownerCsv.format, "csv");
      assert.ok(typeof ownerCsv.body === "string");
      assert.equal(ownerCsv.body.charCodeAt(0), 0xfeff);
      assert.ok(ownerCsv.body.includes("Resumen"));
      assert.ok(ownerCsv.body.includes("Cobros registrados"));
      assert.ok(ownerCsv.body.includes("—"));
      assert.ok(!ownerCsv.body.includes("nueva-"));
      assert.ok(!ownerCsv.body.includes("Recurrente"));
      assert.equal(ownerCsv.headers["Content-Type"], "text/csv; charset=utf-8");
      assert.match(ownerCsv.headers["Cache-Control"], /no-store/);
      assert.ok(ownerCsv.headers["Content-Disposition"].startsWith("attachment;"));
      assert.ok(!ownerCsv.headers["Content-Disposition"].includes(".."));

      const exportedAudit = await prisma.auditEvent.findFirst({
        where: {
          eventType: AUDIT_EVENT_TYPES.reportExported,
          entityId: "overview",
          actorUserId: owner.id,
        },
        orderBy: { createdAt: "desc" },
      });
      assert.ok(exportedAudit);
      const exportedValues = exportedAudit.newValues as Record<string, unknown>;
      assert.equal(exportedValues.reportKey, "overview");
      assert.equal(exportedValues.format, "csv");
      assert.equal(exportedValues.includesFinancial, true);
      assert.equal(exportedValues.rowCount, ownerCsv.rowCount);
      const exportedSerialized = JSON.stringify(exportedValues);
      assert.ok(!exportedSerialized.includes(`nueva-${suffix}@example.test`));
      assert.ok(!exportedSerialized.includes("Recurrente"));

      const receptionCsv = await getReportCsv({
        reportKey: "overview",
        filters: { from: DAY, to: DAY },
        actor: receptionActor,
        db: prisma!,
        now: fixedNow,
      });
      const receptionCsvContent = receptionCsv.body as string;
      assert.ok(!receptionCsvContent.includes("Importe previsto"));
      assert.ok(!receptionCsvContent.includes("Cobros registrados"));
      assert.ok(!receptionCsvContent.includes("Importes"));

      await assert.rejects(
        () =>
          getReportCsv({
            reportKey: "overview",
            filters: { from: DAY, to: DAY },
            actor: staffAActor,
            db: prisma!,
            now: fixedNow,
          }),
        (error: unknown) =>
          typeof error === "object" &&
          error !== null &&
          "name" in error &&
          (error as { name?: string }).name === "PermissionDeniedError",
      );

      const ownerPdf = await getReportPdf({
        reportKey: "overview",
        filters: { from: DAY, to: DAY },
        actor: ownerActor,
        db: prisma!,
        now: fixedNow,
      });
      assert.equal(ownerPdf.format, "pdf");
      assert.ok(ownerPdf.body instanceof Uint8Array);
      assert.equal(
        Buffer.from(ownerPdf.body).subarray(0, 5).toString("latin1"),
        "%PDF-",
      );
      assert.equal(ownerPdf.headers["Content-Type"], "application/pdf");
      assert.match(ownerPdf.headers["Cache-Control"], /no-store/);
      const loadedPdf = await PDFDocument.load(ownerPdf.body as Uint8Array);
      assert.equal(loadedPdf.getTitle(), "Resumen");
      assert.equal(loadedPdf.getAuthor(), "Informes IT");
      assert.ok(loadedPdf.getPageCount() >= 1);

      const ownerOptions = await getReportFormOptions({
        actor: ownerActor,
        db: prisma!,
      });
      assert.equal(ownerOptions.access.scope, "business");
      assert.equal(ownerOptions.staff.length, 2);
      assert.equal(ownerOptions.services.length, 2);
      assert.equal(ownerOptions.resources.length, 2);
      assert.equal(ownerOptions.categories.length, 2);
      const staffOptions = await getReportFormOptions({
        actor: staffAActor,
        db: prisma!,
      });
      assert.equal(staffOptions.access.scope, "staff");
      assert.equal(staffOptions.staff.length, 1);
      assert.equal(staffOptions.staff[0]?.id, staffA.id);
      assert.equal(
        staffOptions.reports.some((definition) => definition.key === "financial"),
        false,
      );

      // Ruta HTTP: sin sesión responde 401 JSON con no-store (sin PII).
      const { NextRequest } = await import("next/server");
      const { GET } = await import("../../src/app/api/reports/export/route");
      const unauthorized = await GET(
        new NextRequest(
          "http://localhost/api/reports/export?report=overview&format=csv",
        ),
      );
      assert.equal(unauthorized.status, 401);
      assert.match(unauthorized.headers.get("cache-control") ?? "", /no-store/);
      assert.match(
        unauthorized.headers.get("content-type") ?? "",
        /application\/json/,
      );
      const unauthorizedBody = await unauthorized.json();
      assert.equal(unauthorizedBody.ok, false);
    } finally {
      if (prisma) await prisma.$disconnect();
      await admin.end();
    }
  },
);
