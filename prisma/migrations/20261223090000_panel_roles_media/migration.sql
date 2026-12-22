-- Staff can be granted a panel role (Administrador, Recepción, Profesional).
ALTER TABLE "Staff" ADD COLUMN "panelRole" "UserRole";

-- Keep existing Staff <-> User links in sync with the user's current role.
UPDATE "Staff" AS s
SET "panelRole" = u."role"
FROM "User" AS u
WHERE s."userId" = u."id" AND s."panelRole" IS NULL;

-- Every backoffice user (owner/receptionist/staff) is also a Staff member.
INSERT INTO "Staff" (
  "id", "firstName", "lastName", "email", "panelRole", "userId", "color",
  "active", "publiclyBookable", "displayOrder", "createdAt", "updatedAt"
)
SELECT
  'staff-' || substr(md5(u."id"), 1, 24),
  COALESCE(NULLIF(BTRIM(split_part(u."name", ' ', 1)), ''), 'Administrador'),
  CASE
    WHEN POSITION(' ' IN BTRIM(u."name")) > 0
      THEN BTRIM(SUBSTRING(BTRIM(u."name") FROM POSITION(' ' IN BTRIM(u."name")) + 1))
    ELSE 'Equipo'
  END,
  lower(u."email"),
  u."role",
  u."id",
  '#315FAA',
  true,
  (u."role" = 'staff'::"UserRole"),
  0,
  NOW(),
  NOW()
FROM "User" AS u
LEFT JOIN "Staff" AS s ON s."userId" = u."id"
WHERE u."role" <> 'customer'::"UserRole" AND s."id" IS NULL;

-- Image uploads for staff photos and service covers.
CREATE TABLE "MediaAsset" (
  "id" TEXT NOT NULL,
  "filename" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "data" BYTEA NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);
