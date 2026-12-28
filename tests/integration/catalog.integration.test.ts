import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { prisma } from "../../src/lib/prisma";
import {
  BASELINE_MIGRATION,
  readMigrationSql,
} from "./helpers/foundation-regression";

test("BC-FND-02: catálogo, StaffService, variantes, packs y recursos con constraints", async () => {
  const suffix = randomUUID().slice(0, 8);
  const created: {
    services: string[];
    staff: string[];
    categories: string[];
    packs: string[];
    resources: string[];
    groups: string[];
  } = {
    services: [],
    staff: [],
    categories: [],
    packs: [],
    resources: [],
    groups: [],
  };
  try {
    const category = await prisma.serviceCategory.create({
      data: {
        name: `Categoría ${suffix}`,
        slug: `cat-${suffix}`,
        translations: { en: { name: "Category" } },
      },
      select: { id: true },
    });
    created.categories.push(category.id);
    const service = await prisma.service.create({
      data: {
        name: `Servicio catálogo ${suffix}`,
        slug: `catalog-${suffix}`,
        priceCents: 2000,
        durationMinutes: 30,
        bufferBeforeMinutes: 5,
        bufferAfterMinutes: 10,
        bookableOnline: true,
        categoryId: category.id,
        policyOverrides: { cancellationMinutes: 120 },
        translations: { en: { name: "Catalog service" } },
      },
      select: { id: true },
    });
    created.services.push(service.id);
    assert.equal(
      (await prisma.service.findUniqueOrThrow({ where: { id: service.id } }))
        .bufferBeforeMinutes,
      5,
    );
    const variant = await prisma.serviceVariant.create({
      data: {
        serviceId: service.id,
        name: "Variante larga",
        slug: "larga",
        priceCents: null,
        durationMinutes: 60,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: null,
        displayOrder: 1,
      },
      select: { id: true },
    });
    assert.equal(variant.id.length > 0, true);
    await assert.rejects(
      prisma.serviceVariant.create({
        data: {
          serviceId: service.id,
          name: "Precio negativo",
          slug: "negativa",
          priceCents: -1,
        },
      }),
      /ServiceVariant_valid_values/,
    );
    await assert.rejects(
      prisma.service.create({
        data: {
          name: "Slug duplicado",
          slug: `catalog-${suffix}`,
          priceCents: 100,
          durationMinutes: 10,
        },
      }),
      /Service_slug_key/,
    );
    await assert.rejects(
      prisma.service.update({
        where: { id: service.id },
        data: { translations: [] as never },
      }),
      /Service_valid_extra/,
    );

    const staff = await prisma.staff.create({
      data: {
        firstName: "Catálogo",
        lastName: suffix,
      },
      select: { id: true },
    });
    created.staff.push(staff.id);
    // StaffService es la autoridad explícita: no hay relación Staff.services.
    const linked = await prisma.staffService.create({
      data: { staffId: staff.id, serviceId: service.id, enabled: true },
    });
    assert.equal(linked.enabled, true);
    assert.equal(linked.priceCents, null);
    assert.equal(linked.durationMinutes, null);
    const staffService = await prisma.staffService.update({
      where: { id: linked.id },
      data: {
        priceCents: 0,
        durationMinutes: null,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: null,
        bookableOnline: false,
        policyOverrides: { reschedulingMinutes: 60 },
      },
      select: { id: true },
    });
    const variantOverride = await prisma.staffServiceVariant.create({
      data: {
        staffServiceId: staffService.id,
        variantId: variant.id,
        priceCents: 3500,
        durationMinutes: 75,
        bufferBeforeMinutes: null,
      },
      select: { id: true },
    });
    assert.equal(variantOverride.id.length > 0, true);
    await assert.rejects(
      prisma.staffService.update({
        where: { id: staffService.id },
        data: { durationMinutes: 0 },
      }),
      /StaffService_valid_overrides/,
    );
    await assert.rejects(
      prisma.staffService.create({
        data: {
          staffId: staff.id,
          serviceId: service.id,
        },
      }),
      /StaffService_staffId_serviceId_key/,
    );

    // Packs sum/fixed y constraint de precio.
    const pack = await prisma.pack.create({
      data: {
        name: `Pack ${suffix}`,
        slug: `pack-${suffix}`,
        pricingMode: "sum",
        items: {
          create: {
            serviceId: service.id,
            variantId: variant.id,
            quantity: 1,
            order: 1,
          },
        },
      },
      include: { items: true },
    });
    created.packs.push(pack.id);
    assert.equal(pack.items.length, 1);
    await assert.rejects(
      prisma.pack.create({
        data: {
          name: "Pack inválido",
          slug: `pack-bad-${suffix}`,
          pricingMode: "sum",
          fixedPriceCents: 100,
        },
      }),
      /Pack_valid_pricing/,
    );
    await assert.rejects(
      prisma.pack.create({
        data: {
          name: "Pack fijo sin precio",
          slug: `pack-bad2-${suffix}`,
          pricingMode: "fixed",
        },
      }),
      /Pack_valid_pricing/,
    );
    const fixedPack = await prisma.pack.create({
      data: {
        name: `Pack fijo ${suffix}`,
        slug: `pack-fixed-${suffix}`,
        pricingMode: "fixed",
        fixedPriceCents: 5000,
        divisible: false,
      },
      select: { id: true },
    });
    created.packs.push(fixedPack.id);

    // Recursos exclusivos/shared, grupos y requisitos.
    const exclusive = await prisma.resource.create({
      data: { name: `Sillón ${suffix}`, slug: `sillon-${suffix}`, kind: "exclusive" },
      select: { id: true },
    });
    created.resources.push(exclusive.id);
    const shared = await prisma.resource.create({
      data: {
        name: `Lavacabezas ${suffix}`,
        slug: `lavacabezas-${suffix}`,
        kind: "shared",
        capacity: 3,
      },
      select: { id: true },
    });
    created.resources.push(shared.id);
    await assert.rejects(
      prisma.resource.create({
        data: {
          name: "Exclusivo inválido",
          slug: `exclusive-bad-${suffix}`,
          kind: "exclusive",
          capacity: 2,
        },
      }),
      /Resource_valid_capacity/,
    );
    await assert.rejects(
      prisma.resource.create({
        data: {
          name: "Shared inválido",
          slug: `shared-bad-${suffix}`,
          kind: "shared",
          capacity: 0,
        },
      }),
      /Resource_valid_capacity/,
    );
    const group = await prisma.resourceGroup.create({
      data: {
        name: `Grupo ${suffix}`,
        slug: `grupo-${suffix}`,
        members: { create: { resourceId: shared.id } },
      },
      include: { members: true },
    });
    created.groups.push(group.id);
    assert.equal(group.members.length, 1);
    const requirement = await prisma.serviceResourceRequirement.create({
      data: {
        serviceId: service.id,
        variantId: variant.id,
        resourceId: exclusive.id,
        quantity: 1,
      },
      select: { id: true },
    });
    assert.equal(requirement.id.length > 0, true);
    await prisma.serviceResourceRequirement.create({
      data: {
        serviceId: service.id,
        groupId: group.id,
        quantity: 2,
      },
    });
    await assert.rejects(
      prisma.serviceResourceRequirement.create({
        data: {
          serviceId: service.id,
          resourceId: exclusive.id,
          groupId: group.id,
        },
      }),
      /ServiceResourceRequirement_valid_target/,
    );
    await assert.rejects(
      prisma.serviceResourceRequirement.create({
        data: { serviceId: service.id, quantity: 1 },
      }),
      /ServiceResourceRequirement_valid_target/,
    );
    await assert.rejects(
      prisma.serviceResourceRequirement.create({
        data: { serviceId: service.id, resourceId: exclusive.id, quantity: 0 },
      }),
      /ServiceResourceRequirement_valid_target/,
    );

    // Deshabilitar/archivar y eliminar StaffService no altera el Servicio.
    await prisma.staffService.update({
      where: { id: staffService.id },
      data: { enabled: false, archivedAt: new Date() },
    });
    assert.equal(
      await prisma.staffService.count({
        where: {
          staffId: staff.id,
          serviceId: service.id,
          enabled: true,
          archivedAt: null,
        },
      }),
      0,
    );
    assert.ok(
      await prisma.service.findUnique({ where: { id: service.id } }),
    );
    await prisma.staffService.delete({ where: { id: staffService.id } });
    assert.equal(
      await prisma.staffService.count({
        where: { staffId: staff.id, serviceId: service.id },
      }),
      0,
    );
  } finally {
    if (created.packs.length > 0) {
      await prisma.pack.deleteMany({ where: { id: { in: created.packs } } });
    }
    if (created.staff.length > 0) {
      await prisma.staff.deleteMany({ where: { id: { in: created.staff } } });
    }
    if (created.services.length > 0) {
      await prisma.serviceResourceRequirement.deleteMany({
        where: { serviceId: { in: created.services } },
      });
      await prisma.service.deleteMany({ where: { id: { in: created.services } } });
    }
    if (created.groups.length > 0) {
      await prisma.resourceGroup.deleteMany({ where: { id: { in: created.groups } } });
    }
    if (created.resources.length > 0) {
      await prisma.resource.deleteMany({ where: { id: { in: created.resources } } });
    }
    if (created.categories.length > 0) {
      await prisma.serviceCategory.deleteMany({
        where: { id: { in: created.categories } },
      });
    }
  }
});

test("BC-FND-02: línea base limpia sin _ServiceToStaff ni triggers legacy; StaffService es autoridad", async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Falta DATABASE_URL.");
  const schema = `catalog_clean_${randomUUID().slice(0, 8)}`;
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(`CREATE EXTENSION IF NOT EXISTS btree_gist`);
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    await client.query(readMigrationSql(BASELINE_MIGRATION));

    const legacy = await client.query(
      `SELECT
         to_regclass('"_ServiceToStaff"') AS legacy_join_table,
         (SELECT count(*)::int FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'Service'
            AND column_name = 'bufferMinutes') AS legacy_service_buffer,
         (SELECT count(*)::int FROM pg_trigger t
          JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND NOT t.tgisinternal
            AND t.tgname IN ('legacy_staff_services_sync',
              'customer_primary_contacts_sync',
              'booking_sync_foundation_statuses',
              'booking_release_allocations_on_cancel')) AS legacy_triggers,
         (SELECT count(*)::int FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = current_schema()
            AND p.proname IN ('sync_staff_service_from_legacy',
              'sync_customer_primary_contacts',
              'sync_booking_foundation_statuses',
              'release_booking_allocations_on_cancel')) AS legacy_functions`,
    );
    assert.deepEqual(legacy.rows[0], {
      legacy_join_table: null,
      legacy_service_buffer: 0,
      legacy_triggers: 0,
      legacy_functions: 0,
    });

    const suffix = randomUUID().slice(0, 8);
    const serviceId = `svc-${suffix}`;
    const staffId = `stf-${suffix}`;
    const staffServiceId = `ss-${suffix}`;
    await client.query(
      `INSERT INTO "Service"
        ("id","name","slug","priceCents","durationMinutes","bufferBeforeMinutes",
         "bufferAfterMinutes","bookableOnline","updatedAt")
       VALUES ($1,'Limpio',$2,1000,30,0,10,true,NOW())`,
      [serviceId, `clean-${serviceId}`],
    );
    await client.query(
      `INSERT INTO "Staff" ("id","firstName","lastName","updatedAt")
       VALUES ($1,'A','B',NOW())`,
      [staffId],
    );
    const created = await client.query(
      `INSERT INTO "StaffService"
        ("id","staffId","serviceId","enabled","priceCents","durationMinutes",
         "bufferBeforeMinutes","bufferAfterMinutes","bookableOnline","updatedAt")
       VALUES ($1,$2,$3,true,NULL,NULL,NULL,NULL,NULL,NOW())
       RETURNING "id","enabled","priceCents","durationMinutes","bookableOnline"`,
      [staffServiceId, staffId, serviceId],
    );
    assert.deepEqual(created.rows[0], {
      id: staffServiceId,
      enabled: true,
      priceCents: null,
      durationMinutes: null,
      bookableOnline: null,
    });

    await assert.rejects(
      client.query(
        `INSERT INTO "StaffService" ("id","staffId","serviceId","updatedAt")
         VALUES ($1,$2,$3,NOW())`,
        [`ss-dup-${suffix}`, staffId, serviceId],
      ),
      /StaffService_staffId_serviceId_key/,
    );
    await assert.rejects(
      client.query(
        `UPDATE "StaffService" SET "durationMinutes" = 0 WHERE "id" = $1`,
        [staffServiceId],
      ),
      /StaffService_valid_overrides/,
    );

    // La eliminación del profesional arrastra StaffService (autoridad única) y
    // no existe _ServiceToStaff que sincronizar.
    await client.query(`DELETE FROM "Staff" WHERE "id" = $1`, [staffId]);
    const remaining = await client.query(
      `SELECT count(*)::int AS count FROM "StaffService" WHERE "id" = $1`,
      [staffServiceId],
    );
    assert.equal(remaining.rows[0]?.count, 0);
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});
