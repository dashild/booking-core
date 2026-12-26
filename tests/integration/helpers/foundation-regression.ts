import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";
import { Temporal } from "@js-temporal/polyfill";

import { localTimeToInstant } from "../../../src/domain/availability";

export interface Queryable {
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export const LEGACY_DATE = "2027-03-08";
export const LEGACY_TIMEZONE = "Europe/Madrid";
export const LEGACY_NOW = new Date("2026-12-26T07:00:00.000Z");

export interface LegacyFixture {
  suffix: string;
  date: string;
  nextDate: string;
  dayOfWeek: number;
  serviceId: string;
  service2Id: string;
  staffId: string;
  staff2Id: string;
  customerIds: { primary: string; shared: string; third: string };
  bookingIds: Record<string, string>;
  service1: {
    id: string;
    durationMinutes: number;
    bufferMinutes: number;
  };
  settings: {
    timezone: string;
    slotMinutes: number;
    minLeadMinutes: number;
    maxLeadDays: number;
    gapMinutes: number;
  };
  sharedPhone: string;
}

function iso(value: Date): string {
  return value.toISOString();
}

export async function seedLegacyFixture(
  db: Queryable,
  suffix = randomUUID().slice(0, 8),
): Promise<LegacyFixture> {
  const date = LEGACY_DATE;
  const nextDate = Temporal.PlainDate.from(date).add({ days: 1 }).toString();
  const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
  const serviceId = `svc1-${suffix}`;
  const service2Id = `svc2-${suffix}`;
  const staffId = `stf1-${suffix}`;
  const staff2Id = `stf2-${suffix}`;
  const customerPrimary = `cus1-${suffix}`;
  const customerShared = `cus2-${suffix}`;
  const customerThird = `cus3-${suffix}`;
  const sharedPhone = `+34600111${suffix.slice(0, 3)}`;
  const createdAt = new Date("2026-12-01T09:00:00.000Z");

  await db.query(
    `INSERT INTO "BusinessSettings"
      ("id","name","timezone","currency","slotMinutes","minLeadMinutes",
       "maxLeadDays","gapMinutes","autoConfirm","allowCancellation",
       "allowRescheduling","cancellationMinutes","reschedulingMinutes",
       "updatedAt")
     VALUES (1,$1,$2,'EUR',15,60,365,5,true,true,true,60,60,$3)`,
    ["Fixture legacy", LEGACY_TIMEZONE, createdAt],
  );
  await db.query(
    `INSERT INTO "BusinessHour" ("id","dayOfWeek","opensMinute","closesMinute")
     VALUES ($1,$2,540,1080)`,
    [`bh-${suffix}`, dayOfWeek],
  );

  await db.query(
    `INSERT INTO "Service"
      ("id","name","slug","priceCents","durationMinutes","bufferMinutes",
       "active","displayOrder","updatedAt")
     VALUES
      ($1,'Corte legacy',$2,2500,40,10,true,1,$4),
      ($3,'Color legacy',$5,6000,90,15,true,2,$4)`,
    [
      serviceId,
      `legacy-corte-${suffix}`,
      service2Id,
      createdAt,
      `legacy-color-${suffix}`,
    ],
  );
  await db.query(
    `INSERT INTO "Staff"
      ("id","firstName","lastName","active","publiclyBookable","updatedAt")
     VALUES
      ($1,'Ana','Legacy',true,true,$3),
      ($2,'Luis','Legacy',true,true,$3)`,
    [staffId, staff2Id, createdAt],
  );
  await db.query(
    `INSERT INTO "_ServiceToStaff" ("A","B") VALUES ($1,$2), ($3,$2), ($1,$4)`,
    [serviceId, staffId, service2Id, staff2Id],
  );
  await db.query(
    `INSERT INTO "StaffHour" ("id","staffId","dayOfWeek","opensMinute","closesMinute")
     VALUES ($1,$2,$3,600,840)`,
    [`sh-${suffix}`, staffId, dayOfWeek],
  );
  await db.query(
    `INSERT INTO "Customer"
      ("id","firstName","lastName","phone","email","updatedAt")
     VALUES
      ($1,'Cliente','Uno',$4,$5,$7),
      ($2,'Cliente','Dos',$4,NULL,$7),
      ($3,'Cliente','Tres',$6,$8,$7)`,
    [
      customerPrimary,
      customerShared,
      customerThird,
      sharedPhone,
      `legacy1-${suffix}@example.test`,
      `+34600113${suffix.slice(0, 3)}`,
      createdAt,
      `legacy3-${suffix}@example.test`,
    ],
  );

  const nextStart = localTimeToInstant(nextDate, 9 * 60 + 30, LEGACY_TIMEZONE);
  await db.query(
    `INSERT INTO "StaffAbsence" ("id","staffId","kind","startsAt","endsAt","notes")
     VALUES ($1,$2,'absence',$3,$4,'Fixture legacy')`,
    [
      `abs-${suffix}`,
      staffId,
      iso(nextStart),
      iso(new Date(nextStart.getTime() + 60 * 60_000)),
    ],
  );
  const nextBlock = localTimeToInstant(nextDate, 11 * 60, LEGACY_TIMEZONE);
  await db.query(
    `INSERT INTO "ManualBlock" ("id","staffId","startsAt","endsAt","reason")
     VALUES ($1,$2,$3,$4,'Fixture legacy')`,
    [
      `blk-${suffix}`,
      staffId,
      iso(nextBlock),
      iso(new Date(nextBlock.getTime() + 60 * 60_000)),
    ],
  );
  const nextClosure = localTimeToInstant(nextDate, 13 * 60, LEGACY_TIMEZONE);
  await db.query(
    `INSERT INTO "BusinessClosure" ("id","startsAt","endsAt","reason")
     VALUES ($1,$2,$3,'Fixture legacy')`,
    [
      `cls-${suffix}`,
      iso(nextClosure),
      iso(new Date(nextClosure.getTime() + 60 * 60_000)),
    ],
  );

  const bookingSpecs = [
    {
      key: "pending",
      start: 10 * 60,
      duration: 40,
      buffer: 10,
      price: 2500,
      status: "pending",
      source: "online",
      staffId,
      serviceId,
      customerId: customerPrimary,
      notes: { customer: "Nota cliente", internal: null as string | null },
    },
    {
      key: "confirmed",
      start: 11 * 60,
      duration: 40,
      buffer: 10,
      price: 2500,
      status: "confirmed",
      source: "manual",
      staffId,
      serviceId,
      customerId: customerShared,
      notes: { customer: null as string | null, internal: "Nota interna" },
    },
    {
      key: "inProgress",
      start: 12 * 60,
      duration: 40,
      buffer: 10,
      price: 2500,
      status: "in_progress",
      source: "manual",
      staffId,
      serviceId,
      customerId: customerThird,
      notes: { customer: null as string | null, internal: null as string | null },
    },
    {
      key: "cancelled",
      start: 13 * 60,
      duration: 40,
      buffer: 10,
      price: 2500,
      status: "cancelled",
      source: "online",
      staffId,
      serviceId,
      customerId: customerPrimary,
      notes: { customer: null as string | null, internal: null as string | null },
    },
    {
      key: "completed",
      start: 15 * 60,
      duration: 40,
      buffer: 10,
      price: 2500,
      status: "completed",
      source: "manual",
      staffId,
      serviceId,
      customerId: customerThird,
      notes: { customer: null as string | null, internal: null as string | null },
    },
    {
      key: "noShow",
      start: 16 * 60,
      duration: 40,
      buffer: 10,
      price: 2500,
      status: "no_show",
      source: "manual",
      staffId,
      serviceId,
      customerId: customerShared,
      notes: { customer: null as string | null, internal: null as string | null },
    },
    {
      key: "service2",
      start: 10 * 60,
      duration: 90,
      buffer: 15,
      price: 6000,
      status: "confirmed",
      source: "phone",
      staffId: staff2Id,
      serviceId: service2Id,
      customerId: customerShared,
      notes: { customer: null as string | null, internal: null as string | null },
    },
  ] as const;

  const bookingIds: Record<string, string> = {};
  for (const spec of bookingSpecs) {
    const id = `bk-${spec.key.toLowerCase()}-${suffix}`;
    bookingIds[spec.key] = id;
    const startsAt = localTimeToInstant(date, spec.start, LEGACY_TIMEZONE);
    const endsAt = new Date(startsAt.getTime() + spec.duration * 60_000);
    const occupiedUntil = new Date(
      endsAt.getTime() + spec.buffer * 60_000,
    );
    await db.query(
      `INSERT INTO "Booking"
        ("id","reference","customerId","staffId","serviceId","startsAt",
         "endsAt","occupiedUntil","durationMinutes","priceCents","bufferMinutes",
         "status","source","customerNotes","internalNotes","cancellationReason",
         "cancelledAt","createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [
        id,
        `LEG-${spec.key.toUpperCase()}-${suffix.toUpperCase()}`,
        spec.customerId,
        spec.staffId,
        spec.serviceId,
        iso(startsAt),
        iso(endsAt),
        iso(occupiedUntil),
        spec.duration,
        spec.price,
        spec.buffer,
        spec.status,
        spec.source,
        spec.notes.customer,
        spec.notes.internal,
        spec.key === "cancelled" ? "Prueba cancelación" : null,
        spec.key === "cancelled" ? iso(createdAt) : null,
        iso(createdAt),
        iso(createdAt),
      ],
    );
  }

  const confirmedStart = localTimeToInstant(date, 11 * 60, LEGACY_TIMEZONE);
  const cancelledStart = localTimeToInstant(date, 13 * 60, LEGACY_TIMEZONE);
  const pendingStart = localTimeToInstant(date, 10 * 60, LEGACY_TIMEZONE);
  const events = [
    {
      id: `evt-created-pending-${suffix}`,
      bookingId: bookingIds.pending,
      type: "created",
      actor: "system",
      toStartsAt: pendingStart,
      reason: null,
    },
    {
      id: `evt-created-confirmed-${suffix}`,
      bookingId: bookingIds.confirmed,
      type: "created",
      actor: "customer",
      toStartsAt: confirmedStart,
      reason: "Reserva online",
    },
    {
      id: `evt-confirmed-${suffix}`,
      bookingId: bookingIds.confirmed,
      type: "confirmed",
      actor: "admin",
      toStartsAt: confirmedStart,
      reason: "Confirmada",
    },
    {
      id: `evt-cancelled-${suffix}`,
      bookingId: bookingIds.cancelled,
      type: "cancelled",
      actor: "customer",
      toStartsAt: cancelledStart,
      reason: "Prueba cancelación",
    },
  ];
  for (const event of events) {
    await db.query(
      `INSERT INTO "BookingEvent"
        ("id","bookingId","type","actor","toStartsAt","reason","createdAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        event.id,
        event.bookingId,
        event.type,
        event.actor,
        iso(event.toStartsAt),
        event.reason,
        iso(createdAt),
      ],
    );
  }
  await db.query(
    `INSERT INTO "NotificationMessage"
      ("id","bookingId","kind","dedupeKey","recipient","subject","text",
       "status","scheduledFor","createdAt","updatedAt")
     VALUES ($1,$2,'booking_created',$3,$4,'Reserva confirmada',
             'Contenido de prueba','pending',$5,$5,$5)`,
    [
      `notif-${suffix}`,
      bookingIds.confirmed,
      `legacy-notif-${suffix}`,
      `legacy1-${suffix}@example.test`,
      iso(createdAt),
    ],
  );

  return {
    suffix,
    date,
    nextDate,
    dayOfWeek,
    serviceId,
    service2Id,
    staffId,
    staff2Id,
    customerIds: {
      primary: customerPrimary,
      shared: customerShared,
      third: customerThird,
    },
    bookingIds,
    service1: { id: serviceId, durationMinutes: 40, bufferMinutes: 10 },
    settings: {
      timezone: LEGACY_TIMEZONE,
      slotMinutes: 15,
      minLeadMinutes: 60,
      maxLeadDays: 365,
      gapMinutes: 5,
    },
    sharedPhone,
  };
}

const ALL_COLUMN_TABLES = [
  "BusinessHour",
  "StaffHour",
  "StaffAbsence",
  "BusinessClosure",
  "ManualBlock",
  "Customer",
  "CustomerContact",
  "BookingEvent",
  "NotificationMessage",
];

const EXPLICIT_COLUMNS: Record<
  string,
  { columns: string[]; orderBy: string }
> = {
  BusinessSettings: {
    columns: [
      "id",
      "name",
      "legalName",
      "taxId",
      "businessType",
      "shortDescription",
      "longDescription",
      "logoUrl",
      "faviconUrl",
      "phone",
      "whatsapp",
      "email",
      "address",
      "postalCode",
      "city",
      "province",
      "country",
      "latitude",
      "longitude",
      "timezone",
      "locale",
      "currency",
      "labels",
      "appearance",
      "social",
      "onlineBooking",
      "allowGuests",
      "publicRegistration",
      "autoConfirm",
      "allowStaffSelection",
      "allowStaffAssignment",
      "allowCancellation",
      "allowRescheduling",
      "cancellationMinutes",
      "reschedulingMinutes",
      "slotMinutes",
      "minLeadMinutes",
      "maxLeadDays",
      "gapMinutes",
      "confirmationMessage",
      "seo",
      "legal",
      "createdAt",
      "updatedAt",
      "requireGuestVerification",
      "guestVerificationMethod",
      "allowStaffOtherAgendas",
    ],
    orderBy: '"id"',
  },
  Service: {
    columns: [
      "id",
      "name",
      "slug",
      "description",
      "priceCents",
      "durationMinutes",
      "bufferMinutes",
      "imageUrl",
      "color",
      "active",
      "displayOrder",
      "createdAt",
      "updatedAt",
    ],
    orderBy: '"id"',
  },
  Staff: {
    columns: [
      "id",
      "firstName",
      "lastName",
      "photoUrl",
      "phone",
      "email",
      "specialty",
      "bio",
      "color",
      "active",
      "publiclyBookable",
      "displayOrder",
      "userId",
      "panelRole",
      "createdAt",
      "updatedAt",
    ],
    orderBy: '"id"',
  },
  Booking: {
    columns: [
      "id",
      "reference",
      "customerId",
      "staffId",
      "serviceId",
      "startsAt",
      "endsAt",
      "occupiedUntil",
      "durationMinutes",
      "priceCents",
      "bufferMinutes",
      "status",
      "source",
      "customerNotes",
      "internalNotes",
      "cancellationReason",
      "cancelledAt",
      "createdAt",
      "updatedAt",
      "guestVerificationRequired",
      "guestEmailVerifiedAt",
      "guestVerificationExpiresAt",
    ],
    orderBy: '"id"',
  },
  Customer: {
    columns: [
      "id",
      "firstName",
      "lastName",
      "phone",
      "email",
      "internalNotes",
      "active",
      "onlineBookingBlocked",
      "onlineBookingBlockedUntil",
      "onlineBookingBlockReason",
      "onlineBookingBlockedAt",
      "onlineBookingBlockedById",
      "userId",
      "identityStatus",
      "mergedIntoId",
      "mergedAt",
      "createdAt",
      "updatedAt",
    ],
    orderBy: '"id"',
  },
  _ServiceToStaff: {
    columns: ["A", "B"],
    orderBy: '"A", "B"',
  },
};

export const LEGACY_TABLES = [
  ...ALL_COLUMN_TABLES,
  "BusinessSettings",
  "Service",
  "Staff",
  "Booking",
  "_ServiceToStaff",
];

export interface LegacySnapshot {
  counts: Record<string, number>;
  sums: {
    bookingPriceCents: number;
    bookingDurationMinutes: number;
  };
  fingerprints: Record<string, string>;
}

export async function snapshotLegacy(
  db: Queryable,
): Promise<LegacySnapshot> {
  const counts: Record<string, number> = {};
  const fingerprints: Record<string, string> = {};
  for (const table of LEGACY_TABLES) {
    const countResult = await db.query(
      `SELECT count(*)::int AS count FROM "${table}"`,
    );
    counts[table] = Number(countResult.rows[0]?.count ?? 0);
    const explicit = EXPLICIT_COLUMNS[table];
    const orderBy = explicit
      ? explicit.orderBy
          .split(",")
          .map((part) => `t.${part.trim()}`)
          .join(", ")
      : `t."id"`;
    const expression = explicit
      ? `jsonb_agg(jsonb_build_array(${explicit.columns
          .map((column) => `t."${column}"`)
          .join(", ")}) ORDER BY ${orderBy})`
      : `jsonb_agg(to_jsonb(t) ORDER BY ${orderBy})`;
    const fp = await db.query(
      `SELECT md5(COALESCE(${expression}, '[]'::jsonb)::text) AS fp FROM "${table}" t`,
    );
    fingerprints[table] = String(fp.rows[0]?.fp ?? "");
  }
  const sumsResult = await db.query(
    `SELECT
       COALESCE(SUM("priceCents"), 0)::bigint AS price,
       COALESCE(SUM("durationMinutes"), 0)::bigint AS duration
     FROM "Booking"`,
  );
  return {
    counts,
    sums: {
      bookingPriceCents: Number(sumsResult.rows[0]?.price ?? 0),
      bookingDurationMinutes: Number(sumsResult.rows[0]?.duration ?? 0),
    },
    fingerprints,
  };
}

export interface WeeklyRange {
  dayOfWeek: number;
  opensMinute: number;
  closesMinute: number;
}

export interface LegacyAvailabilityInput {
  date: string;
  timezone: string;
  slotMinutes: number;
  minLeadMinutes: number;
  maxLeadDays: number;
  gapMinutes: number;
  service: { id: string; durationMinutes: number; bufferMinutes: number };
  staff: { id: string; weeklyHours?: WeeklyRange[] };
  businessHours: WeeklyRange[];
  now: Date;
  bookings: Array<{
    staffId: string;
    startsAt: Date;
    endsAt: Date;
    status: string;
  }>;
  absences: Array<{ staffId: string; startsAt: Date; endsAt: Date }>;
  blocks: Array<{
    staffId: string | null;
    startsAt: Date;
    endsAt: Date;
  }>;
  closures: Array<{ startsAt: Date; endsAt: Date }>;
}

export async function loadLegacyAvailabilityInput(
  db: Queryable,
  fixture: LegacyFixture,
): Promise<LegacyAvailabilityInput> {
  const dayStart = localTimeToInstant(fixture.date, 0, LEGACY_TIMEZONE);
  const dayEnd = localTimeToInstant(fixture.nextDate, 0, LEGACY_TIMEZONE);
  const businessHours = await db.query(
    `SELECT "dayOfWeek","opensMinute","closesMinute"
     FROM "BusinessHour" ORDER BY "dayOfWeek","opensMinute","closesMinute"`,
  );
  const staffHours = await db.query(
    `SELECT "dayOfWeek","opensMinute","closesMinute"
     FROM "StaffHour" WHERE "staffId" = $1 ORDER BY "dayOfWeek","opensMinute"`,
    [fixture.staffId],
  );
  const bookings = await db.query(
    `SELECT "staffId","startsAt","occupiedUntil" AS "endsAt","status"::text AS status
     FROM "Booking"
     WHERE "staffId" = $1 AND "startsAt" < $3 AND "occupiedUntil" > $2
     ORDER BY "startsAt"`,
    [fixture.staffId, dayStart, dayEnd],
  );
  const absences = await db.query(
    `SELECT "staffId","startsAt","endsAt"
     FROM "StaffAbsence"
     WHERE "staffId" = $1 AND "startsAt" < $3 AND "endsAt" > $2`,
    [fixture.staffId, dayStart, dayEnd],
  );
  const blocks = await db.query(
    `SELECT "staffId","startsAt","endsAt"
     FROM "ManualBlock"
     WHERE ("staffId" IS NULL OR "staffId" = $1) AND "startsAt" < $3 AND "endsAt" > $2`,
    [fixture.staffId, dayStart, dayEnd],
  );
  const closures = await db.query(
    `SELECT "startsAt","endsAt"
     FROM "BusinessClosure"
     WHERE "startsAt" < $2 AND "endsAt" > $1`,
    [dayStart, dayEnd],
  );

  return {
    date: fixture.date,
    timezone: fixture.settings.timezone,
    slotMinutes: fixture.settings.slotMinutes,
    minLeadMinutes: fixture.settings.minLeadMinutes,
    maxLeadDays: fixture.settings.maxLeadDays,
    gapMinutes: fixture.settings.gapMinutes,
    service: fixture.service1,
    staff: {
      id: fixture.staffId,
      weeklyHours:
        staffHours.rows.length > 0
          ? staffHours.rows.map((row) => ({
              dayOfWeek: Number(row.dayOfWeek),
              opensMinute: Number(row.opensMinute),
              closesMinute: Number(row.closesMinute),
            }))
          : undefined,
    },
    businessHours: businessHours.rows.map((row) => ({
      dayOfWeek: Number(row.dayOfWeek),
      opensMinute: Number(row.opensMinute),
      closesMinute: Number(row.closesMinute),
    })),
    now: LEGACY_NOW,
    bookings: bookings.rows.map((row) => ({
      staffId: String(row.staffId),
      startsAt: row.startsAt as Date,
      endsAt: row.endsAt as Date,
      status: String(row.status),
    })),
    absences: absences.rows.map((row) => ({
      staffId: String(row.staffId),
      startsAt: row.startsAt as Date,
      endsAt: row.endsAt as Date,
    })),
    blocks: blocks.rows.map((row) => ({
      staffId: row.staffId === null ? null : String(row.staffId),
      startsAt: row.startsAt as Date,
      endsAt: row.endsAt as Date,
    })),
    closures: closures.rows.map((row) => ({
      startsAt: row.startsAt as Date,
      endsAt: row.endsAt as Date,
    })),
  };
}

/**
 * Cálculo de disponibilidad previo a BC-FND-03 conservado en la suite como
 * oráculo de equivalencia para datos legacy (sin tocar el motor actual).
 */
export function legacyAvailability(input: LegacyAvailabilityInput): Array<{
  staffId: string;
  startsAt: string;
  endsAt: string;
  occupiedUntil: string;
}> {
  const weekday = Temporal.PlainDate.from(input.date).dayOfWeek % 7;
  const dayBusiness = input.businessHours.filter(
    (range) => range.dayOfWeek === weekday,
  );
  if (dayBusiness.length === 0) return [];
  const localWindows = dayBusiness.map((range) => ({
    start: localTimeToInstant(
      input.date,
      range.opensMinute,
      input.timezone,
    ).getTime(),
    end: localTimeToInstant(
      input.date,
      range.closesMinute,
      input.timezone,
    ).getTime(),
  }));
  const earliest = input.now.getTime() + input.minLeadMinutes * 60_000;
  const latest = input.now.getTime() + input.maxLeadDays * 86_400_000;
  const extra = input.service.bufferMinutes + input.gapMinutes;
  const slots: Array<{
    staffId: string;
    startsAt: string;
    endsAt: string;
    occupiedUntil: string;
  }> = [];
  const member = input.staff;
  if (!input.staff.id) return [];
  const staffDay = (member.weeklyHours ?? []).filter(
    (range) => range.dayOfWeek === weekday,
  );
  const staffWindows =
    (member.weeklyHours?.length ?? 0) > 0
      ? staffDay.map((range) => ({
          start: localTimeToInstant(
            input.date,
            range.opensMinute,
            input.timezone,
          ).getTime(),
          end: localTimeToInstant(
            input.date,
            range.closesMinute,
            input.timezone,
          ).getTime(),
        }))
      : localWindows;
  const windows = Array.from(
    new Map(
      staffWindows
        .flatMap((staffWindow) =>
          localWindows
            .map((businessWindow) => ({
              start: Math.max(staffWindow.start, businessWindow.start),
              end: Math.min(staffWindow.end, businessWindow.end),
            }))
            .filter((window) => window.start < window.end),
        )
        .map((window) => [`${window.start}-${window.end}`, window]),
    ).values(),
  );
  const occupied: Array<{ start: number; end: number }> = [];
  for (const booking of input.bookings) {
    if (booking.staffId === member.id && booking.status !== "cancelled") {
      occupied.push({
        start: booking.startsAt.getTime(),
        end: booking.endsAt.getTime(),
      });
    }
  }
  for (const absence of input.absences) {
    if (absence.staffId === member.id) {
      occupied.push({
        start: absence.startsAt.getTime(),
        end: absence.endsAt.getTime(),
      });
    }
  }
  for (const block of input.blocks) {
    if (block.staffId === null || block.staffId === member.id) {
      occupied.push({
        start: block.startsAt.getTime(),
        end: block.endsAt.getTime(),
      });
    }
  }
  for (const closure of input.closures) {
    occupied.push({
      start: closure.startsAt.getTime(),
      end: closure.endsAt.getTime(),
    });
  }
  for (const window of windows) {
    for (
      let start = window.start;
      start + input.service.durationMinutes * 60_000 <= window.end;
      start += input.slotMinutes * 60_000
    ) {
      const occupancyEnd = start + (input.service.durationMinutes + extra) * 60_000;
      if (occupancyEnd > window.end) continue;
      if (start < earliest || start > latest) continue;
      if (
        occupied.some(
          (busy) =>
            start < busy.end && occupancyEnd > busy.start,
        )
      ) {
        continue;
      }
      const end = start + input.service.durationMinutes * 60_000;
      slots.push({
        staffId: member.id,
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(end).toISOString(),
        occupiedUntil: new Date(occupancyEnd).toISOString(),
      });
    }
  }
  return slots.sort(
    (left, right) =>
      Date.parse(left.startsAt) - Date.parse(right.startsAt) ||
      left.staffId.localeCompare(right.staffId),
  );
}

export function databaseUrlFor(baseUrl: string, databaseName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function adminUrlFor(baseUrl: string): string {
  return databaseUrlFor(baseUrl, "postgres");
}

function safeIdentifier(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error(`Nombre de base temporal no válido: ${name}`);
  }
  return name;
}

export async function createTempDatabase(
  baseUrl: string,
  databaseName: string,
): Promise<string> {
  const name = safeIdentifier(databaseName);
  const admin = new Client({ connectionString: adminUrlFor(baseUrl) });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  return databaseUrlFor(baseUrl, name);
}

export async function dropTempDatabase(
  baseUrl: string,
  databaseName: string,
): Promise<void> {
  const name = safeIdentifier(databaseName);
  const admin = new Client({ connectionString: adminUrlFor(baseUrl) });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

export function dumpDatabase(databaseUrl: string, file: string): void {
  const result = spawnSync(
    "pg_dump",
    [
      "--dbname",
      databaseUrl,
      "--format=custom",
      "--no-owner",
      "--no-privileges",
      "--file",
      file,
    ],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`pg_dump falló: ${result.stderr || result.stdout}`);
  }
}

export function restoreDatabase(databaseUrl: string, file: string): void {
  const result = spawnSync(
    "pg_restore",
    ["--dbname", databaseUrl, "--no-owner", "--no-privileges", file],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const stderr = result.stderr || "";
    // `pg_dump` 18 contra PostgreSQL 16 incluye SET transaction_timeout=0, que
    // PostgreSQL 16 no reconoce (ver docs/operations.md). Es el único error
    // tolerado; cualquier otro fallo de restauración aborta.
    const unexpectedErrors = stderr
      .split(/\r?\n/)
      .filter((line) => /error:/i.test(line) && !/transaction_timeout/.test(line));
    if (unexpectedErrors.length > 0 || !/transaction_timeout/.test(stderr)) {
      throw new Error(`pg_restore falló: ${stderr || result.stdout}`);
    }
  }
}
