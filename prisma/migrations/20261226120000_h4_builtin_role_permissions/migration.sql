-- H4: keep persisted RolePermission rows aligned with the canonical built-in
-- role catalog in src/domain/rbac.ts. loadAuthorization already merges code
-- definitions, but direct queries/reporting and future role admin rely on DB.
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES
  ('owner', 'customer.import', NOW()),
  ('owner', 'customer.manage_custom_fields', NOW()),
  ('owner', 'customer.edit_custom_fields', NOW()),
  ('owner', 'privacy.view', NOW()),
  ('owner', 'privacy.review', NOW()),
  ('owner', 'privacy.execute', NOW()),
  ('owner', 'privacy.retention', NOW()),
  ('owner', 'security.view', NOW()),
  ('owner', 'security.manage_sessions', NOW()),
  ('owner', 'notification.manage', NOW()),
  ('receptionist', 'customer.import', NOW()),
  ('receptionist', 'customer.edit_custom_fields', NOW())
ON CONFLICT ("roleKey", "permission") DO NOTHING;
