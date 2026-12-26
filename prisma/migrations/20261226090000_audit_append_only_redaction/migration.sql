-- BC-AUD-01: append-only audit with allowlisted snapshots, customer/panel
-- visibility, redaction tombstones and immutable audit log/redaction rows.

ALTER TABLE "AuditEvent"
  ADD COLUMN "actorRole" TEXT,
  ADD COLUMN "channel" TEXT,
  ADD COLUMN "customerVisible" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "redactedAt" TIMESTAMPTZ(3),
  ADD COLUMN "redactionCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "AuditEvent"
  ADD CONSTRAINT "AuditEvent_valid_fields" CHECK (
    length(btrim("eventType")) > 0
    AND length(btrim("entityType")) > 0
    AND length(btrim("entityId")) > 0
    AND "redactionCount" >= 0
  );

CREATE INDEX "AuditEvent_customerVisible_bookingId_createdAt_idx"
  ON "AuditEvent"("customerVisible", "bookingId", "createdAt");
CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");

CREATE TABLE "AuditRedaction" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "actorType" "AuditActorType" NOT NULL DEFAULT 'system',
  "actorUserId" TEXT,
  "actorStaffId" TEXT,
  "actorRole" TEXT,
  "reason" TEXT NOT NULL,
  "legalBasis" TEXT,
  "fields" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditRedaction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditRedaction_valid" CHECK (
    length(btrim("reason")) > 0 AND jsonb_typeof("fields") = 'array'
  )
);
CREATE INDEX "AuditRedaction_eventId_createdAt_idx"
  ON "AuditRedaction"("eventId", "createdAt");
CREATE INDEX "AuditRedaction_createdAt_idx" ON "AuditRedaction"("createdAt");
ALTER TABLE "AuditRedaction"
  ADD CONSTRAINT "AuditRedaction_eventId_fkey"
  FOREIGN KEY ("eventId") REFERENCES "AuditEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AuditEvent is append-only. Only the controlled redaction path (which sets
-- booking.audit_redaction transaction-locally) may replace oldValues/newValues/
-- reason; the only other allowed update is the FK ON DELETE SET NULL when the
-- referenced Booking disappears (event and all its data are preserved).
CREATE OR REPLACE FUNCTION guard_audit_event_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'AuditEvent es append-only: no se permite eliminar eventos de auditoría.'
      USING ERRCODE = 'P0001';
  END IF;

  IF current_setting('booking.audit_redaction', true) = 'on' THEN
    IF NEW."id" IS NOT DISTINCT FROM OLD."id"
      AND NEW."eventType" IS NOT DISTINCT FROM OLD."eventType"
      AND NEW."entityType" IS NOT DISTINCT FROM OLD."entityType"
      AND NEW."entityId" IS NOT DISTINCT FROM OLD."entityId"
      AND NEW."bookingId" IS NOT DISTINCT FROM OLD."bookingId"
      AND NEW."actorType" IS NOT DISTINCT FROM OLD."actorType"
      AND NEW."actorUserId" IS NOT DISTINCT FROM OLD."actorUserId"
      AND NEW."actorStaffId" IS NOT DISTINCT FROM OLD."actorStaffId"
      AND NEW."actorRole" IS NOT DISTINCT FROM OLD."actorRole"
      AND NEW."requestId" IS NOT DISTINCT FROM OLD."requestId"
      AND NEW."channel" IS NOT DISTINCT FROM OLD."channel"
      AND NEW."customerVisible" IS NOT DISTINCT FROM OLD."customerVisible"
      AND NEW."createdAt" IS NOT DISTINCT FROM OLD."createdAt"
    THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'La redacción solo puede modificar oldValues, newValues, reason, redactedAt y redactionCount.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NEW."bookingId" IS NULL AND OLD."bookingId" IS NOT NULL
    AND NEW."id" IS NOT DISTINCT FROM OLD."id"
    AND NEW."eventType" IS NOT DISTINCT FROM OLD."eventType"
    AND NEW."entityType" IS NOT DISTINCT FROM OLD."entityType"
    AND NEW."entityId" IS NOT DISTINCT FROM OLD."entityId"
    AND NEW."actorType" IS NOT DISTINCT FROM OLD."actorType"
    AND NEW."actorUserId" IS NOT DISTINCT FROM OLD."actorUserId"
    AND NEW."actorStaffId" IS NOT DISTINCT FROM OLD."actorStaffId"
    AND NEW."actorRole" IS NOT DISTINCT FROM OLD."actorRole"
    AND NEW."requestId" IS NOT DISTINCT FROM OLD."requestId"
    AND NEW."channel" IS NOT DISTINCT FROM OLD."channel"
    AND NEW."customerVisible" IS NOT DISTINCT FROM OLD."customerVisible"
    AND NEW."createdAt" IS NOT DISTINCT FROM OLD."createdAt"
    AND NEW."oldValues" IS NOT DISTINCT FROM OLD."oldValues"
    AND NEW."newValues" IS NOT DISTINCT FROM OLD."newValues"
    AND NEW."reason" IS NOT DISTINCT FROM OLD."reason"
    AND NEW."redactedAt" IS NOT DISTINCT FROM OLD."redactedAt"
    AND NEW."redactionCount" IS NOT DISTINCT FROM OLD."redactionCount"
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'AuditEvent es append-only: usa el procedimiento de redacción autorizado.'
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "audit_event_immutable_update" ON "AuditEvent";
CREATE TRIGGER "audit_event_immutable_update"
BEFORE UPDATE ON "AuditEvent"
FOR EACH ROW EXECUTE FUNCTION guard_audit_event_mutation();

DROP TRIGGER IF EXISTS "audit_event_immutable_delete" ON "AuditEvent";
CREATE TRIGGER "audit_event_immutable_delete"
BEFORE DELETE ON "AuditEvent"
FOR EACH ROW EXECUTE FUNCTION guard_audit_event_mutation();

CREATE OR REPLACE FUNCTION guard_audit_redaction_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditRedaction es append-only: no se permite modificar ni eliminar.'
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "audit_redaction_immutable" ON "AuditRedaction";
CREATE TRIGGER "audit_redaction_immutable"
BEFORE UPDATE OR DELETE ON "AuditRedaction"
FOR EACH ROW EXECUTE FUNCTION guard_audit_redaction_mutation();

-- Audit permissions: only owner by default; grant by explicit role/user
-- exception through the canonical RBAC evaluator.
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt")
VALUES ('owner', 'audit.view', NOW()), ('owner', 'audit.redact', NOW())
ON CONFLICT ("roleKey", "permission") DO NOTHING;
