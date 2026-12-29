import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { prisma } from "../../src/lib/prisma";
import {
  archiveServiceCategoryAdmin,
  archivePackAdmin,
  archiveServiceVariantAdmin,
  savePackAdmin,
  saveServiceCatalogAdmin,
  saveServiceCategoryAdmin,
  saveServiceVariantAdmin,
} from "../../src/domain/catalog-management";
import {
  archiveResourceAdmin,
  createResourceBlock,
  deleteResourceBlockAdmin,
  deleteServiceResourceRequirementAdmin,
  saveResourceAdmin,
  saveResourceGroupAdmin,
  saveServiceResourceRequirement,
} from "../../src/domain/resources";

test("BC-FND-02/BC-CAT-01/BC-RES-01: casos de uso de catálogo, packs y recursos con auditoría", async () => {
  const suffix = randomUUID().slice(0, 8);
  const created = {
    users: [] as string[],
    categories: [] as string[],
    services: [] as string[],
    variants: [] as string[],
    packs: [] as string[],
    resources: [] as string[],
    groups: [] as string[],
    requirements: [] as string[],
    blocks: [] as string[],
  };
  try {
    const owner = await prisma.user.create({
      data: {
        id: randomUUID(),
        name: "Owner catálogo gestión",
        email: `owner-catalogo-${suffix}@example.test`,
        emailVerified: true,
        role: "owner",
      },
      select: { id: true },
    });
    created.users.push(owner.id);

    const category = await saveServiceCategoryAdmin({
      actorUserId: owner.id,
      name: `Categoría gestión ${suffix}`,
      slug: `cat-gestion-${suffix}`,
      description: "Categoría de prueba",
      displayOrder: 3,
      translations: { en: { name: "Test category", description: "English description" } },
    });
    created.categories.push(category.id);
    assert.equal(category.active, true);
    assert.deepEqual(category.translations, {
      en: { name: "Test category", description: "English description" },
    });
    const updatedCategory = await saveServiceCategoryAdmin({
      actorUserId: owner.id,
      id: category.id,
      name: `Categoría gestión editada ${suffix}`,
      slug: `cat-gestion-${suffix}`,
      active: false,
      displayOrder: 4,
    });
    assert.equal(updatedCategory.active, false);
    assert.ok(updatedCategory.archivedAt instanceof Date);
    const archivedCategory = await archiveServiceCategoryAdmin({
      actorUserId: owner.id,
      id: category.id,
    });
    assert.equal(archivedCategory.active, false);

    const [serviceA, serviceB] = await Promise.all([
      prisma.service.create({
        data: {
          name: `Servicio gestión A ${suffix}`,
          slug: `servicio-gestion-a-${suffix}`,
          priceCents: 2000,
          durationMinutes: 30,
        },
        select: { id: true },
      }),
      prisma.service.create({
        data: {
          name: `Servicio gestión B ${suffix}`,
          slug: `servicio-gestion-b-${suffix}`,
          priceCents: 1500,
          durationMinutes: 20,
        },
        select: { id: true },
      }),
    ]);
    created.services.push(serviceA.id, serviceB.id);
    const updatedService = await saveServiceCatalogAdmin({
      actorUserId: owner.id,
      id: serviceA.id,
      name: `Servicio gestión A ${suffix}`,
      slug: `servicio-gestion-a-${suffix}`,
      description: "Descripción de servicio",
      categoryId: category.id,
      priceCents: 2100,
      durationMinutes: 35,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      bookableOnline: false,
      active: true,
      displayOrder: 2,
      translations: { en: { name: "Management service", description: "English service" } },
      policyOverrides: { allowCancellation: false, cancellationMinutes: 120 },
    });
    assert.equal(updatedService.categoryId, category.id);
    assert.deepEqual(updatedService.policyOverrides, {
      allowCancellation: false,
      cancellationMinutes: 120,
    });
    assert.equal(updatedService.bookableOnline, false);
    assert.equal(updatedService.bufferBeforeMinutes, 5);
    assert.deepEqual(updatedService.translations, {
      en: { name: "Management service", description: "English service" },
    });

    const variant = await saveServiceVariantAdmin({
      actorUserId: owner.id,
      serviceId: serviceA.id,
      name: `Variante gestión ${suffix}`,
      slug: `variante-gestion-${suffix}`,
      priceCents: 0,
      durationMinutes: null,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: null,
      translations: { en: { name: "Management variant" } },
    });
    created.variants.push(variant.id);
    assert.equal(variant.priceCents, 0);
    assert.deepEqual(variant.translations, { en: { name: "Management variant" } });
    assert.equal(variant.durationMinutes, null);
    assert.equal(variant.bufferBeforeMinutes, 0);
    assert.equal(variant.bufferAfterMinutes, null);

    const updatedVariant = await saveServiceVariantAdmin({
      actorUserId: owner.id,
      id: variant.id,
      serviceId: serviceA.id,
      name: `Variante gestión editada ${suffix}`,
      slug: `variante-gestion-${suffix}`,
      priceCents: null,
      durationMinutes: 45,
      bufferBeforeMinutes: null,
      bufferAfterMinutes: 5,
      active: false,
    });
    assert.equal(updatedVariant.priceCents, null);
    assert.equal(updatedVariant.durationMinutes, 45);
    assert.equal(updatedVariant.bufferBeforeMinutes, null);
    assert.equal(updatedVariant.bufferAfterMinutes, 5);
    assert.equal(updatedVariant.active, false);
    assert.ok(updatedVariant.archivedAt instanceof Date);
    await archiveServiceVariantAdmin({ actorUserId: owner.id, id: variant.id });

    const pack = await savePackAdmin({
      actorUserId: owner.id,
      name: `Pack gestión ${suffix}`,
      slug: `pack-gestion-${suffix}`,
      pricingMode: "sum",
      divisible: false,
      translations: { en: { name: "Management pack" } },
      items: [
        { serviceId: serviceA.id, variantId: variant.id, quantity: 2, order: 1 },
        { serviceId: serviceB.id, quantity: 1, order: 2 },
      ],
    });
    created.packs.push(pack.id);
    assert.equal(pack.pricingMode, "sum");
    assert.equal(pack.fixedPriceCents, null);
    assert.deepEqual(pack.translations, { en: { name: "Management pack" } });
    const packRow = await prisma.pack.findUniqueOrThrow({
      where: { id: pack.id },
      include: { items: { orderBy: { order: "asc" } } },
    });
    assert.equal(packRow.items.length, 2);
    assert.equal(packRow.items[0]!.variantId, variant.id);
    assert.equal(packRow.items[0]!.quantity, 2);

    const fixedPack = await savePackAdmin({
      actorUserId: owner.id,
      id: pack.id,
      name: `Pack gestión fijo ${suffix}`,
      slug: `pack-gestion-${suffix}`,
      pricingMode: "fixed",
      fixedPriceCents: 3500,
      divisible: true,
      items: [{ serviceId: serviceB.id, quantity: 1, order: 1 }],
    });
    assert.equal(fixedPack.pricingMode, "fixed");
    assert.equal(fixedPack.fixedPriceCents, 3500);
    assert.equal(fixedPack.divisible, true);
    assert.equal(
      await prisma.packItem.count({ where: { packId: fixedPack.id } }),
      1,
    );
    await assert.rejects(
      savePackAdmin({
        actorUserId: owner.id,
        name: "Pack vacío",
        slug: `pack-vacio-${suffix}`,
        pricingMode: "sum",
        items: [],
      }),
      /al menos un servicio/i,
    );
    await assert.rejects(
      savePackAdmin({
        actorUserId: owner.id,
        name: "Pack variante cruzada",
        slug: `pack-cruzado-${suffix}`,
        pricingMode: "sum",
        items: [{ serviceId: serviceB.id, variantId: variant.id, quantity: 1 }],
      }),
      /variante no pertenece/i,
    );
    await archivePackAdmin({ actorUserId: owner.id, id: pack.id });

    const resource = await saveResourceAdmin({
      actorUserId: owner.id,
      name: `Recurso gestión ${suffix}`,
      slug: `recurso-gestion-${suffix}`,
      kind: "shared",
      capacity: 3,
      visibleToCustomer: true,
    });
    created.resources.push(resource.id);
    assert.equal(resource.kind, "shared");
    assert.equal(resource.capacity, 3);
    assert.equal(resource.visibleToCustomer, true);
    await assert.rejects(
      saveResourceAdmin({
        actorUserId: owner.id,
        name: "Recurso inválido",
        slug: `recurso-invalido-${suffix}`,
        kind: "exclusive",
        capacity: 2,
      }),
      /capacidad 1/i,
    );

    const group = await saveResourceGroupAdmin({
      actorUserId: owner.id,
      name: `Grupo gestión ${suffix}`,
      slug: `grupo-gestion-${suffix}`,
      memberIds: [resource.id],
    });
    created.groups.push(group.id);
    assert.equal(
      await prisma.resourceGroupMember.count({ where: { groupId: group.id } }),
      1,
    );
    const updatedGroup = await saveResourceGroupAdmin({
      actorUserId: owner.id,
      id: group.id,
      name: `Grupo gestión editado ${suffix}`,
      slug: `grupo-gestion-${suffix}`,
      memberIds: [],
    });
    assert.equal(updatedGroup.name, `Grupo gestión editado ${suffix}`);
    assert.equal(
      await prisma.resourceGroupMember.count({ where: { groupId: group.id } }),
      0,
    );

    const requirement = await saveServiceResourceRequirement({
      actorUserId: owner.id,
      serviceId: serviceA.id,
      variantId: variant.id,
      resourceId: resource.id,
      quantity: 2,
    });
    created.requirements.push(requirement.id);
    assert.equal(requirement.quantity, 2);

    const startsAt = new Date("2027-04-05T09:00:00.000Z");
    const endsAt = new Date("2027-04-05T10:00:00.000Z");
    const block = await createResourceBlock({
      actorUserId: owner.id,
      resourceId: resource.id,
      kind: "maintenance",
      startsAt,
      endsAt,
      reason: "Mantenimiento gestión",
    });
    created.blocks.push(block.id);
    assert.equal(block.kind, "maintenance");

    await deleteServiceResourceRequirementAdmin({
      actorUserId: owner.id,
      id: requirement.id,
    });
    await deleteResourceBlockAdmin({ actorUserId: owner.id, id: block.id });
    await archiveResourceAdmin({ actorUserId: owner.id, id: resource.id });
    assert.equal(
      await prisma.serviceResourceRequirement.count({ where: { id: requirement.id } }),
      0,
    );
    assert.equal(await prisma.resourceBlock.count({ where: { id: block.id } }), 0);
    assert.equal(
      (await prisma.resource.findUniqueOrThrow({ where: { id: resource.id } })).active,
      false,
    );

    const auditTypes = await prisma.auditEvent.findMany({
      where: {
        entityId: {
          in: [
            serviceA.id,
            category.id,
            variant.id,
            pack.id,
            resource.id,
            group.id,
            requirement.id,
            block.id,
          ],
        },
      },
      select: { entityType: true, id: true },
    });
    const types = new Set(auditTypes.map((event) => event.entityType));
    for (const expected of [
      "Service",
      "ServiceCategory",
      "ServiceVariant",
      "Pack",
      "Resource",
      "ResourceGroup",
      "ServiceResourceRequirement",
      "ResourceBlock",
    ]) {
      assert.equal(types.has(expected), true, `Falta auditoría de ${expected}`);
    }
    assert.ok(auditTypes.length >= 7);
  } finally {
    if (created.packs.length > 0) {
      await prisma.pack.deleteMany({ where: { id: { in: created.packs } } });
    }
    if (created.variants.length > 0) {
      await prisma.serviceVariant.deleteMany({ where: { id: { in: created.variants } } });
    }
    if (created.requirements.length > 0) {
      await prisma.serviceResourceRequirement.deleteMany({
        where: { id: { in: created.requirements } },
      });
    }
    if (created.blocks.length > 0) {
      await prisma.resourceBlock.deleteMany({ where: { id: { in: created.blocks } } });
    }
    if (created.groups.length > 0) {
      await prisma.resourceGroup.deleteMany({ where: { id: { in: created.groups } } });
    }
    if (created.resources.length > 0) {
      await prisma.resource.deleteMany({ where: { id: { in: created.resources } } });
    }
    if (created.services.length > 0) {
      await prisma.serviceResourceRequirement.deleteMany({
        where: { serviceId: { in: created.services } },
      });
      await prisma.service.deleteMany({ where: { id: { in: created.services } } });
    }
    if (created.categories.length > 0) {
      await prisma.serviceCategory.deleteMany({
        where: { id: { in: created.categories } },
      });
    }
    if (created.users.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: created.users } } });
    }
  }
});
