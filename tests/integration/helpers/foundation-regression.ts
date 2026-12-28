import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Temporal } from "@js-temporal/polyfill";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { localTimeToInstant } from "../../../src/domain/availability";

export interface Queryable {
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export const BASELINE_MIGRATION = "20261228120000_bookingcore_1_0_baseline";
export const CLEAN_DATE = "2027-03-08";
export const CLEAN_TIMEZONE = "Europe/Madrid";
export const CLEAN_NOW = new Date("2026-12-26T07:00:00.000Z");

const FIXTURE_CREATED_AT = new Date("2026-12-01T09:00:00.000Z");
const FIXTURE_POLICY_SQL = `'{"fixture":true}'::jsonb`;

function iso(value: Date): string {
  return value.toISOString();
}

export interface CleanFixture {
  suffix: string;
  date: string;
  nextDate: string;
  dayOfWeek: number;
  serviceId: string;
  service2Id: string;
  variantId: string;
  packId: string;
  staffId: string;
  staff2Id: string;
  resourceExclusiveId: string;
  resourceSharedId: string;
  seriesId: string;
  groupSessionId: string;
  holdId: string;
  gapId: string;
  waitlistId: string;
  customerIds: { primary: string; shared: string; third: string };
  bookingIds: {
    simple: string;
    multi: string;
    pack: string;
    resourceOnly: string;
    resourceShared: string;
    series: string;
    cancelled: string;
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

/**
 * Semilla representativa del modelo definitivo 1.0: todas las modalidades
 * (simple, multi-item, pack, resource-only, recurso compartido, serie, grupo,
 * lista de espera, hold, gap y cancelada) cumplen las invariantes verificadas
 * por `verifyMigrationData`.
 */
export async function seedCleanFixture(
  db: Queryable,
  suffix = randomUUID().slice(0, 8),
): Promise<CleanFixture> {
  const date = CLEAN_DATE;
  const nextDate = Temporal.PlainDate.from(date).add({ days: 1 }).toString();
  const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
  const at = (day: string, minute: number) =>
    localTimeToInstant(day, minute, CLEAN_TIMEZONE);

  const serviceId = `svc1-${suffix}`;
  const service2Id = `svc2-${suffix}`;
  const variantId = `var1-${suffix}`;
  const packId = `pack1-${suffix}`;
  const staffId = `stf1-${suffix}`;
  const staff2Id = `stf2-${suffix}`;
  const staffService1Id = `ss1-${suffix}`;
  const staffService2Id = `ss2-${suffix}`;
  const staffService3Id = `ss3-${suffix}`;
  const staffServiceVariantId = `ssv1-${suffix}`;
  const resourceExclusiveId = `resx-${suffix}`;
  const resourceSharedId = `ress-${suffix}`;
  const customerPrimary = `cus1-${suffix}`;
  const customerShared = `cus2-${suffix}`;
  const customerThird = `cus3-${suffix}`;
  const sharedPhone = `+34600111${suffix.slice(0, 3)}`;
  const bookingIds = {
    simple: `bk-simple-${suffix}`,
    multi: `bk-multi-${suffix}`,
    pack: `bk-pack-${suffix}`,
    resourceOnly: `bk-res-${suffix}`,
    resourceShared: `bk-shared-${suffix}`,
    series: `bk-series-${suffix}`,
    cancelled: `bk-cancel-${suffix}`,
  };
  const seriesId = `ser-${suffix}`;
  const groupSessionId = `gs-${suffix}`;
  const groupEnrollmentId = `gse-${suffix}`;
  const holdId = `hold-${suffix}`;
  const gapId = `gap-${suffix}`;
  const waitlistId = `wait-${suffix}`;
  const createdAt = FIXTURE_CREATED_AT;

  await db.query(
    `INSERT INTO "BusinessSettings"
      ("id","name","timezone","currency","slotMinutes","minLeadMinutes",
       "maxLeadDays","gapMinutes","autoConfirm","allowCancellation",
       "allowRescheduling","cancellationMinutes","reschedulingMinutes",
       "seriesMaxOccurrences","pendingExpiryMinutes","waitlistOfferMinutes",
       "updatedAt")
     VALUES (1,'Fixture limpia 1.0',$1,'EUR',15,60,365,5,true,true,true,60,60,5,30,30,$2)`,
    [CLEAN_TIMEZONE, createdAt],
  );
  for (let day = 0; day < 7; day += 1) {
    await db.query(
      `INSERT INTO "BusinessHour" ("id","dayOfWeek","opensMinute","closesMinute")
       VALUES ($1,$2,480,1200)`,
      [`bh-${day}-${suffix}`, day],
    );
  }

  await db.query(
    `INSERT INTO "Service"
      ("id","name","slug","priceCents","durationMinutes","bufferBeforeMinutes",
       "bufferAfterMinutes","active","bookableOnline","displayOrder","translations","updatedAt")
     VALUES
      ($1,'Corte limpio',$2,2500,40,0,10,true,true,1,'{}'::jsonb,$5),
      ($3,'Color limpio',$4,6000,90,5,15,true,true,2,'{}'::jsonb,$5)`,
    [
      serviceId,
      `clean-corte-${suffix}`,
      service2Id,
      `clean-color-${suffix}`,
      createdAt,
    ],
  );
  await db.query(
    `INSERT INTO "ServiceVariant"
      ("id","serviceId","name","slug","priceCents","durationMinutes",
       "bufferBeforeMinutes","bufferAfterMinutes","active","displayOrder","translations","updatedAt")
     VALUES ($1,$2,'Variante limpia',$3,3000,45,0,10,true,1,'{}'::jsonb,$4)`,
    [variantId, serviceId, `variante-${suffix}`, createdAt],
  );
  await db.query(
    `INSERT INTO "Staff"
      ("id","firstName","lastName","active","publiclyBookable","displayOrder","updatedAt")
     VALUES
      ($1,'Ana','Limpia',true,true,1,$3),
      ($2,'Luis','Limpio',true,true,2,$3)`,
    [staffId, staff2Id, createdAt],
  );
  await db.query(
    `INSERT INTO "StaffService" ("id","staffId","serviceId","enabled","updatedAt")
     VALUES
      ($1,$4,$6,true,$7),
      ($2,$4,$5,true,$7),
      ($3,$8,$5,true,$7)`,
    [
      staffService1Id,
      staffService2Id,
      staffService3Id,
      staffId,
      service2Id,
      serviceId,
      createdAt,
      staff2Id,
    ],
  );
  await db.query(
    `INSERT INTO "StaffServiceVariant"
      ("id","staffServiceId","variantId","enabled","priceCents","updatedAt")
     VALUES ($1,$2,$3,true,3500,$4)`,
    [staffServiceVariantId, staffService1Id, variantId, createdAt],
  );
  await db.query(
    `INSERT INTO "StaffHour" ("id","staffId","dayOfWeek","opensMinute","closesMinute")
     VALUES ($1,$2,$3,540,1080)`,
    [`sh-${suffix}`, staffId, dayOfWeek],
  );

  await db.query(
    `INSERT INTO "Pack"
      ("id","name","slug","pricingMode","fixedPriceCents","divisible","active",
       "displayOrder","translations","updatedAt")
     VALUES ($1,'Pack limpio',$2,'sum',NULL,false,true,1,'{}'::jsonb,$3)`,
    [packId, `pack-${suffix}`, createdAt],
  );
  await db.query(
    `INSERT INTO "PackItem"
      ("id","packId","serviceId","variantId","quantity","order","updatedAt")
     VALUES ($1,$2,$3,$4,1,1,$5)`,
    [`pi-${suffix}`, packId, serviceId, variantId, createdAt],
  );

  await db.query(
    `INSERT INTO "Resource"
      ("id","name","slug","kind","capacity","active","displayOrder","updatedAt")
     VALUES
      ($1,'Sillón limpio',$2,'exclusive',1,true,1,$5),
      ($3,'Lavacabezas limpio',$4,'shared',3,true,2,$5)`,
    [
      resourceExclusiveId,
      `sillon-${suffix}`,
      resourceSharedId,
      `lavacabezas-${suffix}`,
      createdAt,
    ],
  );

  await db.query(
    `INSERT INTO "Customer"
      ("id","firstName","lastName","active","identityStatus","updatedAt")
     VALUES
      ($1,'Cliente','Uno',true,'unverified',$4),
      ($2,'Cliente','Dos',true,'unverified',$4),
      ($3,'Cliente','Tres',true,'unverified',$4)`,
    [customerPrimary, customerShared, customerThird, createdAt],
  );
  const contacts = [
    [`cc-p1-${suffix}`, customerPrimary, "phone", sharedPhone],
    [`cc-e1-${suffix}`, customerPrimary, "email", `clean1-${suffix}@example.test`],
    [`cc-p2-${suffix}`, customerShared, "phone", sharedPhone],
    [`cc-e2-${suffix}`, customerShared, "email", `clean2-${suffix}@example.test`],
    [
      `cc-p3-${suffix}`,
      customerThird,
      "phone",
      `+34600113${suffix.slice(0, 3)}`,
    ],
    [`cc-e3-${suffix}`, customerThird, "email", `clean3-${suffix}@example.test`],
  ] as const;
  for (const [id, customerId, type, value] of contacts) {
    await db.query(
      `INSERT INTO "CustomerContact"
        ("id","customerId","type","value","isPrimary","updatedAt")
       VALUES ($1,$2,$3::"CustomerContactType",$4,true,$5)`,
      [id, customerId, type, value, createdAt],
    );
  }

  await db.query(
    `INSERT INTO "Series"
      ("id","name","customerId","serviceId","staffId","frequency","intervalCount",
       "startDate","endDate","count","monthMissingPolicy","timeOfDayMinute",
       "durationMinutes","source","status","maxOccurrences","config","updatedAt")
     VALUES ($1,'Serie limpia',$2,$3,$4,'weekly',1,$5,NULL,2,'omit',600,40,'manual','active',5,'{}'::jsonb,$6)`,
    [
      seriesId,
      customerPrimary,
      serviceId,
      staffId,
      new Date(`${nextDate}T00:00:00.000Z`),
      createdAt,
    ],
  );

  await db.query(
    `INSERT INTO "GroupSession"
      ("id","name","serviceId","staffId","startsAt","endsAt","capacityMin",
       "capacityMax","priceMode","priceCents","currency","visibility","active","updatedAt")
     VALUES ($1,'Sesión limpia',$2,$3,$4,$5,2,3,'per_place',1500,'EUR','open',true,$6)`,
    [
      groupSessionId,
      serviceId,
      staffId,
      at(date, 16 * 60),
      at(date, 17 * 60),
      createdAt,
    ],
  );
  await db.query(
    `INSERT INTO "GroupSessionEnrollment"
      ("id","sessionId","customerId","status","seatsCount","totalPriceCents","updatedAt")
     VALUES ($1,$2,$3,'pending',2,3000,$4)`,
    [groupEnrollmentId, groupSessionId, customerThird, createdAt],
  );
  await db.query(
    `INSERT INTO "GroupSessionSeat"
      ("id","sessionId","enrollmentId","seatNumber","status","updatedAt")
     VALUES
      ($1,$3,$4,1,'held',$5),
      ($2,$3,$4,2,'held',$5)`,
    [
      `gss1-${suffix}`,
      `gss2-${suffix}`,
      groupSessionId,
      groupEnrollmentId,
      createdAt,
    ],
  );

  await db.query(
    `INSERT INTO "WaitlistEntry"
      ("id","customerId","targetType","serviceId","partySize","status","updatedAt")
     VALUES ($1,$2,'service',$3,1,'waiting',$4)`,
    [waitlistId, customerThird, serviceId, createdAt],
  );

  await db.query(
    `INSERT INTO "Hold"
      ("id","customerId","staffId","kind","startsAt","endsAt","expiresAt","status","reason","updatedAt")
     VALUES ($1,$2,$3,'general',$4,$5,$6,'active','Hold de fixture',$7)`,
    [
      holdId,
      customerPrimary,
      staffId,
      at(date, 17 * 60),
      at(date, 17 * 60 + 30),
      new Date("2030-01-01T00:00:00.000Z"),
      createdAt,
    ],
  );

  const insertBooking = async (input: {
    id: string;
    reference: string;
    customerId: string;
    priceCents: number;
    commercialStatus: "pending" | "confirmed" | "cancelled" | "expired";
    fulfillmentStatus:
      | "scheduled"
      | "in_progress"
      | "completed"
      | "no_show"
      | "interrupted"
      | "cancelled";
    packId?: string | null;
    seriesId?: string | null;
    occurrenceKey?: string | null;
    cancelledAt?: Date | null;
    cancellationReason?: string | null;
  }) => {
    await db.query(
      `INSERT INTO "Booking"
        ("id","reference","customerId","priceCents","commercialStatus",
         "fulfillmentStatus","currency","policySnapshot","source","packId",
         "seriesId","occurrenceKey","cancellationReason","cancelledAt",
         "createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,$5::"BookingCommercialStatus",
         $6::"BookingFulfillmentStatus",'EUR',${FIXTURE_POLICY_SQL},'manual',
         $7,$8,$9,$10,$11,$12,$12)`,
      [
        input.id,
        input.reference,
        input.customerId,
        input.priceCents,
        input.commercialStatus,
        input.fulfillmentStatus,
        input.packId ?? null,
        input.seriesId ?? null,
        input.occurrenceKey ?? null,
        input.cancellationReason ?? null,
        input.cancelledAt ?? null,
        iso(createdAt),
      ],
    );
  };

  const insertItem = async (input: {
    id: string;
    bookingId: string;
    serviceId: string;
    staffId: string | null;
    order: number;
    startsAt: Date;
    endsAt: Date;
    durationMinutes: number;
    bufferBeforeMinutes: number;
    bufferAfterMinutes: number;
    gapMinutes: number;
    priceCents: number;
    serviceName: string;
    staffName: string | null;
    fulfillment?: "scheduled" | "cancelled";
    cancelledAt?: Date | null;
  }) => {
    await db.query(
      `INSERT INTO "BookingItem"
        ("id","bookingId","serviceId","staffId","order","startsAt","endsAt",
         "originalStartsAt","originalEndsAt","durationMinutes",
         "bufferBeforeMinutes","bufferAfterMinutes","gapMinutes","priceCents",
         "currency","serviceNameSnapshot","staffNameSnapshot","policySnapshot",
         "fulfillment","cancelledAt","cancellationReason","createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$6,$7,$8,$9,$10,$11,$12,'EUR',$13,$14,
         ${FIXTURE_POLICY_SQL},$15::"BookingFulfillmentStatus",$16,$17,$18,$18)`,
      [
        input.id,
        input.bookingId,
        input.serviceId,
        input.staffId,
        input.order,
        iso(input.startsAt),
        iso(input.endsAt),
        input.durationMinutes,
        input.bufferBeforeMinutes,
        input.bufferAfterMinutes,
        input.gapMinutes,
        input.priceCents,
        input.serviceName,
        input.staffName,
        input.fulfillment ?? "scheduled",
        input.cancelledAt ? iso(input.cancelledAt) : null,
        input.fulfillment === "cancelled" ? "Cancelada en fixture" : null,
        iso(createdAt),
      ],
    );
  };

  // 1) Simple (un item, staff + allocation + envelope).
  const simpleStart = at(date, 10 * 60);
  const simpleEnd = at(date, 10 * 60 + 40);
  await insertBooking({
    id: bookingIds.simple,
    reference: `CLEAN-SIMPLE-${suffix.toUpperCase()}`,
    customerId: customerPrimary,
    priceCents: 2500,
    commercialStatus: "confirmed",
    fulfillmentStatus: "scheduled",
  });
  await insertItem({
    id: `bi-simple-${suffix}`,
    bookingId: bookingIds.simple,
    serviceId,
    staffId,
    order: 1,
    startsAt: simpleStart,
    endsAt: simpleEnd,
    durationMinutes: 40,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 10,
    gapMinutes: 5,
    priceCents: 2500,
    serviceName: "Corte limpio",
    staffName: "Ana Limpia",
  });
  await db.query(
    `INSERT INTO "StaffAllocation"
      ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      `sa-simple-${suffix}`,
      bookingIds.simple,
      `bi-simple-${suffix}`,
      staffId,
      iso(simpleStart),
      iso(at(date, 10 * 60 + 50)),
      iso(createdAt),
    ],
  );
  await db.query(
    `INSERT INTO "BookingEnvelope"
      ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","updatedAt")
     VALUES ($1,$2,$3,$4,$5,5,$6)`,
    [
      `env-simple-${suffix}`,
      bookingIds.simple,
      staffId,
      iso(simpleStart),
      iso(at(date, 10 * 60 + 55)),
      iso(createdAt),
    ],
  );

  // 2) Multi-item secuencial con dos allocations activas no solapadas.
  const multiStart1 = at(date, 11 * 60);
  const multiEnd1 = at(date, 11 * 60 + 40);
  const multiStart2 = at(date, 12 * 60);
  const multiEnd2 = at(date, 12 * 60 + 90);
  await insertBooking({
    id: bookingIds.multi,
    reference: `CLEAN-MULTI-${suffix.toUpperCase()}`,
    customerId: customerShared,
    priceCents: 8500,
    commercialStatus: "confirmed",
    fulfillmentStatus: "scheduled",
  });
  await insertItem({
    id: `bi-multi-1-${suffix}`,
    bookingId: bookingIds.multi,
    serviceId,
    staffId,
    order: 1,
    startsAt: multiStart1,
    endsAt: multiEnd1,
    durationMinutes: 40,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 10,
    gapMinutes: 5,
    priceCents: 2500,
    serviceName: "Corte limpio",
    staffName: "Ana Limpia",
  });
  await insertItem({
    id: `bi-multi-2-${suffix}`,
    bookingId: bookingIds.multi,
    serviceId: service2Id,
    staffId,
    order: 2,
    startsAt: multiStart2,
    endsAt: multiEnd2,
    durationMinutes: 90,
    bufferBeforeMinutes: 5,
    bufferAfterMinutes: 15,
    gapMinutes: 5,
    priceCents: 6000,
    serviceName: "Color limpio",
    staffName: "Ana Limpia",
  });
  await db.query(
    `INSERT INTO "StaffAllocation"
      ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil","updatedAt")
     VALUES
      ($1,$3,$4,$5,$6,$7,$11),
      ($2,$3,$8,$5,$9,$10,$11)`,
    [
      `sa-multi-1-${suffix}`,
      `sa-multi-2-${suffix}`,
      bookingIds.multi,
      `bi-multi-1-${suffix}`,
      staffId,
      iso(multiStart1),
      iso(at(date, 11 * 60 + 50)),
      `bi-multi-2-${suffix}`,
      iso(at(date, 11 * 60 + 55)),
      iso(at(date, 12 * 60 + 90 + 15)),
      iso(createdAt),
    ],
  );
  await db.query(
    `INSERT INTO "BookingEnvelope"
      ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","updatedAt")
     VALUES ($1,$2,$3,$4,$5,5,$6)`,
    [
      `env-multi-${suffix}`,
      bookingIds.multi,
      staffId,
      iso(multiStart1),
      iso(at(date, 12 * 60 + 90 + 15 + 5)),
      iso(createdAt),
    ],
  );

  // 3) Pack con snapshot completo y envelope extendido.
  const packStart = at(date, 14 * 60);
  const packEnd = at(date, 14 * 60 + 40);
  await insertBooking({
    id: bookingIds.pack,
    reference: `CLEAN-PACK-${suffix.toUpperCase()}`,
    customerId: customerPrimary,
    priceCents: 2500,
    commercialStatus: "confirmed",
    fulfillmentStatus: "scheduled",
    packId,
  });
  await insertItem({
    id: `bi-pack-${suffix}`,
    bookingId: bookingIds.pack,
    serviceId,
    staffId,
    order: 1,
    startsAt: packStart,
    endsAt: packEnd,
    durationMinutes: 40,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 10,
    gapMinutes: 5,
    priceCents: 2500,
    serviceName: "Corte limpio",
    staffName: "Ana Limpia",
  });
  await db.query(
    `INSERT INTO "StaffAllocation"
      ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      `sa-pack-${suffix}`,
      bookingIds.pack,
      `bi-pack-${suffix}`,
      staffId,
      iso(packStart),
      iso(at(date, 14 * 60 + 50)),
      iso(createdAt),
    ],
  );
  await db.query(
    `INSERT INTO "BookingEnvelope"
      ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","updatedAt")
     VALUES ($1,$2,$3,$4,$5,5,$6)`,
    [
      `env-pack-${suffix}`,
      bookingIds.pack,
      staffId,
      iso(packStart),
      iso(at(date, 15 * 60 + 45)),
      iso(createdAt),
    ],
  );
  await db.query(
    `INSERT INTO "BookingGap"
      ("id","bookingId","staffId","startsAt","endsAt","releasedAt","reason","updatedAt")
     VALUES ($1,$2,$3,$4,$5,NULL,'Hueco interno de fixture',$6)`,
    [
      gapId,
      bookingIds.pack,
      staffId,
      iso(at(date, 15 * 60)),
      iso(at(date, 15 * 60 + 30)),
      iso(createdAt),
    ],
  );

  // 4) Resource-only exclusivo (sin staff ni allocation de staff).
  const resStart = at(date, 10 * 60);
  const resEnd = at(date, 11 * 60 + 30);
  await insertBooking({
    id: bookingIds.resourceOnly,
    reference: `CLEAN-RES-${suffix.toUpperCase()}`,
    customerId: customerThird,
    priceCents: 6000,
    commercialStatus: "confirmed",
    fulfillmentStatus: "scheduled",
  });
  await insertItem({
    id: `bi-res-${suffix}`,
    bookingId: bookingIds.resourceOnly,
    serviceId: service2Id,
    staffId: null,
    order: 1,
    startsAt: resStart,
    endsAt: resEnd,
    durationMinutes: 90,
    bufferBeforeMinutes: 5,
    bufferAfterMinutes: 15,
    gapMinutes: 5,
    priceCents: 6000,
    serviceName: "Color limpio",
    staffName: null,
  });
  await db.query(
    `INSERT INTO "BookingEnvelope"
      ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","updatedAt")
     VALUES ($1,$2,NULL,$3,$4,5,$5)`,
    [
      `env-res-${suffix}`,
      bookingIds.resourceOnly,
      iso(at(date, 10 * 60 - 5)),
      iso(at(date, 11 * 60 + 30 + 15 + 5)),
      iso(createdAt),
    ],
  );
  await db.query(
    `INSERT INTO "ResourceExclusiveAllocation"
      ("id","resourceId","bookingId","bookingItemId","occupiedFrom","occupiedUntil","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      `rea-${suffix}`,
      resourceExclusiveId,
      bookingIds.resourceOnly,
      `bi-res-${suffix}`,
      iso(at(date, 10 * 60 - 5)),
      iso(at(date, 11 * 60 + 30 + 15)),
      iso(createdAt),
    ],
  );

  // 5) Reserva con recurso compartido.
  const sharedStart = at(date, 15 * 60);
  const sharedEnd = at(date, 16 * 60 + 30);
  await insertBooking({
    id: bookingIds.resourceShared,
    reference: `CLEAN-SHARED-${suffix.toUpperCase()}`,
    customerId: customerShared,
    priceCents: 6000,
    commercialStatus: "confirmed",
    fulfillmentStatus: "scheduled",
  });
  await insertItem({
    id: `bi-shared-${suffix}`,
    bookingId: bookingIds.resourceShared,
    serviceId: service2Id,
    staffId: null,
    order: 1,
    startsAt: sharedStart,
    endsAt: sharedEnd,
    durationMinutes: 90,
    bufferBeforeMinutes: 5,
    bufferAfterMinutes: 15,
    gapMinutes: 5,
    priceCents: 6000,
    serviceName: "Color limpio",
    staffName: null,
  });
  await db.query(
    `INSERT INTO "BookingEnvelope"
      ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","updatedAt")
     VALUES ($1,$2,NULL,$3,$4,5,$5)`,
    [
      `env-shared-${suffix}`,
      bookingIds.resourceShared,
      iso(at(date, 15 * 60 - 5)),
      iso(at(date, 16 * 60 + 30 + 15 + 5)),
      iso(createdAt),
    ],
  );
  await db.query(
    `INSERT INTO "ResourceSharedUsage"
      ("id","resourceId","bookingId","bookingItemId","startsAt","endsAt","quantity","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,1,$7)`,
    [
      `rsu-${suffix}`,
      resourceSharedId,
      bookingIds.resourceShared,
      `bi-shared-${suffix}`,
      iso(at(date, 15 * 60 - 5)),
      iso(at(date, 16 * 60 + 30 + 15)),
      iso(createdAt),
    ],
  );

  // 6) Ocurrencia de serie.
  const seriesStart = at(nextDate, 10 * 60);
  const seriesEnd = at(nextDate, 10 * 60 + 40);
  await insertBooking({
    id: bookingIds.series,
    reference: `CLEAN-SERIES-${suffix.toUpperCase()}`,
    customerId: customerPrimary,
    priceCents: 2500,
    commercialStatus: "confirmed",
    fulfillmentStatus: "scheduled",
    seriesId,
    occurrenceKey: `${seriesId}:${nextDate}`,
  });
  await insertItem({
    id: `bi-series-${suffix}`,
    bookingId: bookingIds.series,
    serviceId,
    staffId,
    order: 1,
    startsAt: seriesStart,
    endsAt: seriesEnd,
    durationMinutes: 40,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 10,
    gapMinutes: 5,
    priceCents: 2500,
    serviceName: "Corte limpio",
    staffName: "Ana Limpia",
  });
  await db.query(
    `INSERT INTO "StaffAllocation"
      ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      `sa-series-${suffix}`,
      bookingIds.series,
      `bi-series-${suffix}`,
      staffId,
      iso(seriesStart),
      iso(at(nextDate, 10 * 60 + 50)),
      iso(createdAt),
    ],
  );
  await db.query(
    `INSERT INTO "BookingEnvelope"
      ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","updatedAt")
     VALUES ($1,$2,$3,$4,$5,5,$6)`,
    [
      `env-series-${suffix}`,
      bookingIds.series,
      staffId,
      iso(seriesStart),
      iso(at(nextDate, 10 * 60 + 55)),
      iso(createdAt),
    ],
  );

  // 7) Reserva cancelada: item cancelado, allocation liberada y precio 0.
  const cancelledStart = at(date, 16 * 60);
  const cancelledEnd = at(date, 16 * 60 + 40);
  await insertBooking({
    id: bookingIds.cancelled,
    reference: `CLEAN-CANCEL-${suffix.toUpperCase()}`,
    customerId: customerThird,
    priceCents: 0,
    commercialStatus: "cancelled",
    fulfillmentStatus: "cancelled",
    cancelledAt: createdAt,
    cancellationReason: "Cancelada en fixture",
  });
  await insertItem({
    id: `bi-cancel-${suffix}`,
    bookingId: bookingIds.cancelled,
    serviceId,
    staffId,
    order: 1,
    startsAt: cancelledStart,
    endsAt: cancelledEnd,
    durationMinutes: 40,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 10,
    gapMinutes: 5,
    priceCents: 2500,
    serviceName: "Corte limpio",
    staffName: "Ana Limpia",
    fulfillment: "cancelled",
    cancelledAt: createdAt,
  });
  await db.query(
    `INSERT INTO "StaffAllocation"
      ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil",
       "releasedAt","releaseReason","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,'Cancelada en fixture',$8)`,
    [
      `sa-cancel-${suffix}`,
      bookingIds.cancelled,
      `bi-cancel-${suffix}`,
      staffId,
      iso(cancelledStart),
      iso(at(date, 16 * 60 + 50)),
      iso(createdAt),
      iso(createdAt),
    ],
  );
  await db.query(
    `INSERT INTO "BookingEnvelope"
      ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","updatedAt")
     VALUES ($1,$2,$3,$4,$5,5,$6)`,
    [
      `env-cancel-${suffix}`,
      bookingIds.cancelled,
      staffId,
      iso(cancelledStart),
      iso(at(date, 16 * 60 + 55)),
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
    variantId,
    packId,
    staffId,
    staff2Id,
    resourceExclusiveId,
    resourceSharedId,
    seriesId,
    groupSessionId,
    holdId,
    gapId,
    waitlistId,
    customerIds: {
      primary: customerPrimary,
      shared: customerShared,
      third: customerThird,
    },
    bookingIds,
    settings: {
      timezone: CLEAN_TIMEZONE,
      slotMinutes: 15,
      minLeadMinutes: 60,
      maxLeadDays: 365,
      gapMinutes: 5,
    },
    sharedPhone,
  };
}

const SNAPSHOT_TABLES = [
  "BusinessSettings",
  "BusinessHour",
  "StaffHour",
  "Service",
  "ServiceVariant",
  "Staff",
  "StaffService",
  "StaffServiceVariant",
  "Pack",
  "PackItem",
  "Resource",
  "ResourceExclusiveAllocation",
  "ResourceSharedUsage",
  "Customer",
  "CustomerContact",
  "Booking",
  "BookingItem",
  "StaffAllocation",
  "BookingEnvelope",
  "BookingGap",
  "Hold",
  "GroupSession",
  "GroupSessionEnrollment",
  "GroupSessionSeat",
  "Series",
  "WaitlistEntry",
  "WaitlistOffer",
  "AuditEvent",
] as const;

export interface CleanSnapshot {
  counts: Record<string, number>;
  sums: {
    bookingPriceCents: number;
    bookingItemPriceCents: number;
    nonCancelledBookingItemPriceCents: number;
  };
  fingerprints: Record<string, string>;
}

export async function snapshotClean(db: Queryable): Promise<CleanSnapshot> {
  const counts: Record<string, number> = {};
  const fingerprints: Record<string, string> = {};
  for (const table of SNAPSHOT_TABLES) {
    const countResult = await db.query(
      `SELECT count(*)::int AS count FROM "${table}"`,
    );
    counts[table] = Number(countResult.rows[0]?.count ?? 0);
    const fp = await db.query(
      `SELECT md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t."id"), '[]'::jsonb)::text) AS fp
       FROM "${table}" t`,
    );
    fingerprints[table] = String(fp.rows[0]?.fp ?? "");
  }
  const sumsResult = await db.query(
    `SELECT
       COALESCE((SELECT SUM("priceCents") FROM "Booking"), 0)::bigint AS price,
       COALESCE((SELECT SUM("priceCents") FROM "BookingItem"), 0)::bigint AS item_price,
       COALESCE((SELECT SUM("priceCents") FROM "BookingItem" WHERE "fulfillment" <> 'cancelled'), 0)::bigint AS active_item_price`,
  );
  return {
    counts,
    sums: {
      bookingPriceCents: Number(sumsResult.rows[0]?.price ?? 0),
      bookingItemPriceCents: Number(sumsResult.rows[0]?.item_price ?? 0),
      nonCancelledBookingItemPriceCents: Number(
        sumsResult.rows[0]?.active_item_price ?? 0,
      ),
    },
    fingerprints,
  };
}

export function listMigrationNames(): string[] {
  const migrationsDir = join(process.cwd(), "prisma", "migrations");
  return readdirSync(migrationsDir)
    .filter((name) => /^\d+_/.test(name))
    .sort();
}

export function readMigrationSql(name: string): string {
  const migrationsDir = join(process.cwd(), "prisma", "migrations");
  return readFileSync(join(migrationsDir, name, "migration.sql"), "utf8");
}

export async function applyMigrations(
  db: { query(sql: string): Promise<unknown> },
  names: readonly string[] = listMigrationNames(),
): Promise<void> {
  for (const name of names) {
    await db.query(readMigrationSql(name));
  }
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
