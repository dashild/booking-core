import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { prisma } from "../../src/lib/prisma";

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
        bufferMinutes: 10,
        bufferBeforeMinutes: 5,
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
        services: { connect: { id: service.id } },
      },
      select: { id: true },
    });
    created.staff.push(staff.id);
    // El trigger del expand mantiene StaffService sincronizado al usar la relación legacy.
    const linked = await prisma.staffService.findUniqueOrThrow({
      where: { staffId_serviceId: { staffId: staff.id, serviceId: service.id } },
    });
    assert.equal(linked.enabled, true);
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

    // La relación legacy Staff.services sigue sincronizando StaffService.
    await prisma.staff.update({
      where: { id: staff.id },
      data: { services: { disconnect: { id: service.id } } },
    });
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

test("BC-FND-02: backfill de StaffService desde _ServiceToStaff en esquema aislado", async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Falta DATABASE_URL.");
  const schema = `catalog_legacy_${randomUUID().slice(0, 8)}`;
  const client = new Client({ connectionString });
  await client.connect();
  const migrationsDir = join(process.cwd(), "prisma", "migrations");
  const catalogMigration = "20261225230000_catalog_resources";
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    for (const name of readdirSync(migrationsDir)
      .filter((entry) => /^\d+_/.test(entry))
      .sort()) {
      if (name >= catalogMigration) continue;
      await client.query(readFileSync(join(migrationsDir, name, "migration.sql"), "utf8"));
    }
    const serviceId = `svc-${randomUUID()}`;
    const staffId = `stf-${randomUUID()}`;
    const serviceId2 = `svc2-${randomUUID()}`;
    const staffId2 = `stf2-${randomUUID()}`;
    await client.query(
      `INSERT INTO "Service" ("id","name","slug","priceCents","durationMinutes","updatedAt")
       VALUES ($1,'Legacy',$2,1000,30,NOW()), ($3,'Legacy2',$4,1500,45,NOW())`,
      [serviceId, `legacy-${serviceId}`, serviceId2, `legacy2-${serviceId2}`],
    );
    await client.query(
      `INSERT INTO "Staff" ("id","firstName","lastName","updatedAt")
       VALUES ($1,'A','B',NOW()), ($2,'C','D',NOW())`,
      [staffId, staffId2],
    );
    await client.query(
      `INSERT INTO "_ServiceToStaff" ("A","B") VALUES ($1,$2)`,
      [serviceId, staffId],
    );
    await client.query(
      readFileSync(join(migrationsDir, catalogMigration, "migration.sql"), "utf8"),
    );

    const pairs = await client.query(
      `SELECT "staffId","serviceId","enabled","priceCents","durationMinutes",
              "bufferBeforeMinutes","bufferAfterMinutes","bookableOnline"
       FROM "StaffService" ORDER BY "staffId"`,
    );
    assert.equal(pairs.rows.length, 1);
    assert.deepEqual(pairs.rows[0], {
      staffId: staffId,
      serviceId: serviceId,
      enabled: true,
      priceCents: null,
      durationMinutes: null,
      bufferBeforeMinutes: null,
      bufferAfterMinutes: null,
      bookableOnline: null,
    });
    const legacyCompare = await client.query(
      `SELECT (SELECT count(*) FROM "_ServiceToStaff") AS legacy,
              (SELECT count(*) FROM "StaffService") AS explicit`,
    );
    assert.equal(legacyCompare.rows[0].legacy, legacyCompare.rows[0].explicit);

    const services = await client.query(
      `SELECT "bufferBeforeMinutes","bookableOnline","archivedAt",
              "policyOverrides","translations","categoryId"
       FROM "Service" ORDER BY "slug"`,
    );
    for (const row of services.rows) {
      assert.equal(row.bufferBeforeMinutes, 0);
      assert.equal(row.bookableOnline, true);
      assert.equal(row.archivedAt, null);
      assert.equal(row.policyOverrides, null);
      assert.deepEqual(row.translations, {});
      assert.equal(row.categoryId, null);
    }
    const staffRow = await client.query(
      `SELECT "archivedAt" FROM "Staff" WHERE "id" = $1`,
      [staffId],
    );
    assert.equal(staffRow.rows[0].archivedAt, null);

    // El trigger replica altas/bajas posteriores del join legacy.
    await client.query(
      `INSERT INTO "_ServiceToStaff" ("A","B") VALUES ($1,$2)`,
      [serviceId2, staffId2],
    );
    assert.equal(
      (
        await client.query(
          `SELECT count(*)::int AS n FROM "StaffService" WHERE "staffId"=$1 AND "serviceId"=$2`,
          [staffId2, serviceId2],
        )
      ).rows[0].n,
      1,
    );
    await client.query(
      `DELETE FROM "_ServiceToStaff" WHERE "A"=$1 AND "B"=$2`,
      [serviceId, staffId],
    );
    assert.equal(
      (
        await client.query(
          `SELECT count(*)::int AS n FROM "StaffService" WHERE "staffId"=$1 AND "serviceId"=$2`,
          [staffId, serviceId],
        )
      ).rows[0].n,
      0,
    );
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});
