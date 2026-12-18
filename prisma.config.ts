import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ path: ".env.development.local", quiet: true });

/**
 * Prisma 7 CLI configuration.
 *
 * Migrations use DIRECT_URL when it is set (a non-pooled URL), otherwise
 * DATABASE_URL. The app always reads DATABASE_URL through its driver adapter.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL,
  },
});
