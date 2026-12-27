-- H5: per-user dashboard widget preferences (order/width/visibility).
ALTER TABLE "User"
  ADD COLUMN "dashboardPreferences" JSONB;
