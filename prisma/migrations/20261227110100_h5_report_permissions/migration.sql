-- H5: report permissions for built-in roles (loadAuthorization also merges the
-- canonical catalog in code; keep persisted RolePermission aligned).
INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES
  ('owner', 'report.view', NOW()),
  ('owner', 'report.export', NOW()),
  ('owner', 'report.financial', NOW()),
  ('receptionist', 'report.view', NOW()),
  ('receptionist', 'report.export', NOW()),
  ('staff', 'report.view', NOW())
ON CONFLICT ("roleKey", "permission") DO NOTHING;
