-- BC-FND-02: catalog foundation, explicit StaffService, variants, packs and base resources.
-- Expand phase: keeps the legacy _ServiceToStaff join synchronized with StaffService
-- until the contract phase.

CREATE TYPE "PackPricingMode" AS ENUM ('sum', 'fixed');
CREATE TYPE "ResourceKind" AS ENUM ('exclusive', 'shared');

CREATE TABLE "ServiceCategory" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMPTZ(3),
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "translations" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ServiceCategory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ServiceCategory_valid_extra" CHECK (
    "displayOrder" >= 0 AND jsonb_typeof("translations") = 'object'
  )
);
CREATE UNIQUE INDEX "ServiceCategory_slug_key" ON "ServiceCategory"("slug");
CREATE INDEX "ServiceCategory_active_displayOrder_idx" ON "ServiceCategory"("active", "displayOrder");

ALTER TABLE "Service"
  ADD COLUMN "bufferBeforeMinutes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "bookableOnline" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "archivedAt" TIMESTAMPTZ(3),
  ADD COLUMN "categoryId" TEXT,
  ADD COLUMN "policyOverrides" JSONB,
  ADD COLUMN "translations" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Service"
  ADD CONSTRAINT "Service_valid_extra" CHECK (
    "bufferBeforeMinutes" BETWEEN 0 AND 1440
    AND jsonb_typeof("translations") = 'object'
  );
CREATE INDEX "Service_categoryId_displayOrder_idx" ON "Service"("categoryId", "displayOrder");
ALTER TABLE "Service"
  ADD CONSTRAINT "Service_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Staff" ADD COLUMN "archivedAt" TIMESTAMPTZ(3);

CREATE TABLE "ServiceVariant" (
  "id" TEXT NOT NULL,
  "serviceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "priceCents" INTEGER,
  "durationMinutes" INTEGER,
  "bufferBeforeMinutes" INTEGER,
  "bufferAfterMinutes" INTEGER,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMPTZ(3),
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "translations" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ServiceVariant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ServiceVariant_valid_values" CHECK (
    ("priceCents" IS NULL OR "priceCents" >= 0)
    AND ("durationMinutes" IS NULL OR "durationMinutes" > 0)
    AND ("bufferBeforeMinutes" IS NULL OR "bufferBeforeMinutes" BETWEEN 0 AND 1440)
    AND ("bufferAfterMinutes" IS NULL OR "bufferAfterMinutes" BETWEEN 0 AND 1440)
    AND "displayOrder" >= 0
    AND jsonb_typeof("translations") = 'object'
  )
);
CREATE UNIQUE INDEX "ServiceVariant_serviceId_slug_key" ON "ServiceVariant"("serviceId", "slug");
CREATE INDEX "ServiceVariant_serviceId_displayOrder_idx" ON "ServiceVariant"("serviceId", "displayOrder");
ALTER TABLE "ServiceVariant"
  ADD CONSTRAINT "ServiceVariant_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "StaffService" (
  "id" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "serviceId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "priceCents" INTEGER,
  "durationMinutes" INTEGER,
  "bufferBeforeMinutes" INTEGER,
  "bufferAfterMinutes" INTEGER,
  "bookableOnline" BOOLEAN,
  "policyOverrides" JSONB,
  "archivedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "StaffService_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StaffService_valid_overrides" CHECK (
    ("priceCents" IS NULL OR "priceCents" >= 0)
    AND ("durationMinutes" IS NULL OR "durationMinutes" > 0)
    AND ("bufferBeforeMinutes" IS NULL OR "bufferBeforeMinutes" BETWEEN 0 AND 1440)
    AND ("bufferAfterMinutes" IS NULL OR "bufferAfterMinutes" BETWEEN 0 AND 1440)
  )
);
CREATE UNIQUE INDEX "StaffService_staffId_serviceId_key" ON "StaffService"("staffId", "serviceId");
CREATE INDEX "StaffService_serviceId_idx" ON "StaffService"("serviceId");
ALTER TABLE "StaffService"
  ADD CONSTRAINT "StaffService_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "StaffService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "StaffServiceVariant" (
  "id" TEXT NOT NULL,
  "staffServiceId" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "priceCents" INTEGER,
  "durationMinutes" INTEGER,
  "bufferBeforeMinutes" INTEGER,
  "bufferAfterMinutes" INTEGER,
  "archivedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "StaffServiceVariant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StaffServiceVariant_valid_overrides" CHECK (
    ("priceCents" IS NULL OR "priceCents" >= 0)
    AND ("durationMinutes" IS NULL OR "durationMinutes" > 0)
    AND ("bufferBeforeMinutes" IS NULL OR "bufferBeforeMinutes" BETWEEN 0 AND 1440)
    AND ("bufferAfterMinutes" IS NULL OR "bufferAfterMinutes" BETWEEN 0 AND 1440)
  )
);
CREATE UNIQUE INDEX "StaffServiceVariant_staffServiceId_variantId_key"
  ON "StaffServiceVariant"("staffServiceId", "variantId");
CREATE INDEX "StaffServiceVariant_variantId_idx" ON "StaffServiceVariant"("variantId");
ALTER TABLE "StaffServiceVariant"
  ADD CONSTRAINT "StaffServiceVariant_staffServiceId_fkey" FOREIGN KEY ("staffServiceId") REFERENCES "StaffService"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "StaffServiceVariant_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Pack" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "pricingMode" "PackPricingMode" NOT NULL DEFAULT 'sum',
  "fixedPriceCents" INTEGER,
  "divisible" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMPTZ(3),
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "translations" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Pack_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Pack_valid_pricing" CHECK (
    (
      ("pricingMode" = 'sum' AND "fixedPriceCents" IS NULL)
      OR ("pricingMode" = 'fixed' AND "fixedPriceCents" IS NOT NULL AND "fixedPriceCents" >= 0)
    )
    AND "displayOrder" >= 0
    AND jsonb_typeof("translations") = 'object'
  )
);
CREATE UNIQUE INDEX "Pack_slug_key" ON "Pack"("slug");
CREATE INDEX "Pack_active_displayOrder_idx" ON "Pack"("active", "displayOrder");

CREATE TABLE "PackItem" (
  "id" TEXT NOT NULL,
  "packId" TEXT NOT NULL,
  "serviceId" TEXT NOT NULL,
  "variantId" TEXT,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "order" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PackItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PackItem_valid_values" CHECK ("quantity" >= 1 AND "order" >= 1)
);
CREATE UNIQUE INDEX "PackItem_packId_order_key" ON "PackItem"("packId", "order");
CREATE INDEX "PackItem_packId_serviceId_idx" ON "PackItem"("packId", "serviceId");
CREATE INDEX "PackItem_serviceId_idx" ON "PackItem"("serviceId");
ALTER TABLE "PackItem"
  ADD CONSTRAINT "PackItem_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PackItem_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "PackItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ServiceVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "Resource" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "kind" "ResourceKind" NOT NULL DEFAULT 'exclusive',
  "capacity" INTEGER NOT NULL DEFAULT 1,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMPTZ(3),
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Resource_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Resource_valid_capacity" CHECK (
    (("kind" = 'exclusive' AND "capacity" = 1)
      OR ("kind" = 'shared' AND "capacity" >= 1 AND "capacity" <= 100000))
    AND "displayOrder" >= 0
  )
);
CREATE UNIQUE INDEX "Resource_slug_key" ON "Resource"("slug");
CREATE INDEX "Resource_active_displayOrder_idx" ON "Resource"("active", "displayOrder");

CREATE TABLE "ResourceGroup" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMPTZ(3),
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ResourceGroup_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResourceGroup_valid_extra" CHECK ("displayOrder" >= 0)
);
CREATE UNIQUE INDEX "ResourceGroup_slug_key" ON "ResourceGroup"("slug");
CREATE INDEX "ResourceGroup_active_displayOrder_idx" ON "ResourceGroup"("active", "displayOrder");

CREATE TABLE "ResourceGroupMember" (
  "groupId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  CONSTRAINT "ResourceGroupMember_pkey" PRIMARY KEY ("groupId", "resourceId")
);
CREATE INDEX "ResourceGroupMember_resourceId_idx" ON "ResourceGroupMember"("resourceId");
ALTER TABLE "ResourceGroupMember"
  ADD CONSTRAINT "ResourceGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ResourceGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ResourceGroupMember_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ServiceResourceRequirement" (
  "id" TEXT NOT NULL,
  "serviceId" TEXT NOT NULL,
  "variantId" TEXT,
  "resourceId" TEXT,
  "groupId" TEXT,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ServiceResourceRequirement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ServiceResourceRequirement_valid_target" CHECK (
    (("resourceId" IS NOT NULL) <> ("groupId" IS NOT NULL))
    AND "quantity" >= 1
  )
);
CREATE INDEX "ServiceResourceRequirement_serviceId_idx" ON "ServiceResourceRequirement"("serviceId");
CREATE INDEX "ServiceResourceRequirement_variantId_idx" ON "ServiceResourceRequirement"("variantId");
CREATE INDEX "ServiceResourceRequirement_resourceId_idx" ON "ServiceResourceRequirement"("resourceId");
CREATE INDEX "ServiceResourceRequirement_groupId_idx" ON "ServiceResourceRequirement"("groupId");
ALTER TABLE "ServiceResourceRequirement"
  ADD CONSTRAINT "ServiceResourceRequirement_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ServiceResourceRequirement_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ServiceResourceRequirement_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ServiceResourceRequirement_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ResourceGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill explicit StaffService from the legacy implicit join.
INSERT INTO "StaffService" ("id", "staffId", "serviceId", "enabled", "createdAt", "updatedAt")
SELECT
  'ss-' || substr(md5(l."B" || ':' || l."A"), 1, 24),
  l."B",
  l."A",
  true,
  NOW(),
  NOW()
FROM "_ServiceToStaff" l
ON CONFLICT ("staffId", "serviceId") DO NOTHING;

-- Expand compatibility: legacy Staff.services keeps writing _ServiceToStaff while
-- runtime/resources still use it; this trigger mirrors every change into StaffService.
CREATE OR REPLACE FUNCTION sync_staff_service_from_legacy() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO "StaffService" ("id", "staffId", "serviceId", "enabled", "createdAt", "updatedAt")
    VALUES (
      'ss-' || substr(md5(NEW."B" || ':' || NEW."A"), 1, 24),
      NEW."B",
      NEW."A",
      true,
      NOW(),
      NOW()
    )
    ON CONFLICT ("staffId", "serviceId") DO NOTHING;
  ELSIF TG_OP = 'DELETE' THEN
    DELETE FROM "StaffService"
    WHERE "staffId" = OLD."B" AND "serviceId" = OLD."A";
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "legacy_staff_services_sync" ON "_ServiceToStaff";
CREATE TRIGGER "legacy_staff_services_sync"
AFTER INSERT OR DELETE ON "_ServiceToStaff"
FOR EACH ROW EXECUTE FUNCTION sync_staff_service_from_legacy();
