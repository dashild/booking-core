-- BC-RBAC-01: canonical RBAC with built-in/custom roles, permission catalog,
-- per-user grant/deny exceptions and User.role as the single authorization source.

CREATE TYPE "PermissionEffect" AS ENUM ('allow', 'deny');

CREATE TABLE "Role" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "builtIn" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Role_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "RolePermission" (
    "roleKey" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleKey", "permission")
);
CREATE INDEX "RolePermission_permission_idx" ON "RolePermission"("permission");
ALTER TABLE "RolePermission"
  ADD CONSTRAINT "RolePermission_roleKey_fkey"
  FOREIGN KEY ("roleKey") REFERENCES "Role"("key") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "UserPermission" (
    "userId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "effect" "PermissionEffect" NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "UserPermission_pkey" PRIMARY KEY ("userId", "permission")
);
CREATE INDEX "UserPermission_permission_idx" ON "UserPermission"("permission");
ALTER TABLE "UserPermission"
  ADD CONSTRAINT "UserPermission_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Role" ("key", "name", "description", "builtIn", "createdAt", "updatedAt") VALUES ('owner', 'Administrador', NULL, true, NOW(), NOW());
INSERT INTO "Role" ("key", "name", "description", "builtIn", "createdAt", "updatedAt") VALUES ('receptionist', 'Recepción', NULL, true, NOW(), NOW());
INSERT INTO "Role" ("key", "name", "description", "builtIn", "createdAt", "updatedAt") VALUES ('staff', 'Profesional', NULL, true, NOW(), NOW());
INSERT INTO "Role" ("key", "name", "description", "builtIn", "createdAt", "updatedAt") VALUES ('customer', 'Cliente', NULL, true, NOW(), NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'panel.access', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'service.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'service.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.create', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.edit', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.view_contact', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.edit_contact', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.view_history', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.view_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.edit_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.manage_accounts', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.merge', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.block_online', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.review_claim', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'customer.export', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'staff.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'staff.view_others', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'staff.view_contact', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'staff.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.view_all', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.view_others', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.view_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.edit_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.create', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.change_status', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'booking.reschedule', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'notification.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'notification.resend', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'calendar.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'calendar.view_others', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'calendar.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'availability.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'availability.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'settings.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'media.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('owner', 'rbac.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'panel.access', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'service.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.create', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.edit', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.view_contact', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.edit_contact', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.view_history', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.view_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.edit_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.manage_accounts', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.merge', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.block_online', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.review_claim', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'customer.export', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'staff.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'staff.view_others', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'staff.view_contact', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'booking.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'booking.view_all', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'booking.view_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'booking.edit_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'booking.create', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'booking.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'booking.change_status', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'booking.reschedule', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'notification.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'notification.resend', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'calendar.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'calendar.view_others', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'calendar.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'availability.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('receptionist', 'availability.manage', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'panel.access', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'service.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'staff.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'staff.view_contact', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'booking.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'booking.view_notes', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'booking.change_status', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'booking.reschedule', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'calendar.view', NOW());
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ('staff', 'availability.view', NOW());

-- User.role and Staff.panelRole become text keys; User.role is the source of truth.
ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "role" TYPE TEXT USING "role"::text;
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'customer';
ALTER TABLE "Staff" ALTER COLUMN "panelRole" TYPE TEXT USING "panelRole"::text;

-- Any pre-existing unknown role is preserved as a custom role so the FK holds.
INSERT INTO "Role" ("key", "name", "description", "builtIn", "createdAt", "updatedAt")
SELECT DISTINCT u."role", u."role", 'Rol migrado', false, NOW(), NOW()
FROM "User" u
LEFT JOIN "Role" r ON r."key" = u."role"
WHERE r."key" IS NULL;

DROP TYPE "UserRole";

ALTER TABLE "User"
  ADD CONSTRAINT "User_role_fkey"
  FOREIGN KEY ("role") REFERENCES "Role"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep Staff.panelRole as a display mirror of User.role (never authorization).
UPDATE "Staff" s SET "panelRole" = u."role"
FROM "User" u WHERE s."userId" = u."id";

ALTER TABLE "BusinessSettings"
  ADD COLUMN "allowStaffOtherAgendas" BOOLEAN NOT NULL DEFAULT false;
