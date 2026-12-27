-- H6: selected template per installation (registered in BusinessSettings).
ALTER TABLE "BusinessSettings"
  ADD COLUMN "templateSlug" TEXT NOT NULL DEFAULT 'norte-barberia';
ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_template_slug_valid"
  CHECK ("templateSlug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');
