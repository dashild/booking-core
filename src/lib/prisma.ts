import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

/**
 * Prisma client for the Node.js runtime (Next.js and Netlify Functions).
 * The connection string is read from DATABASE_URL; on Neon use the pooled URL
 * for runtime and DIRECT_URL for migrations (see prisma.config.ts).
 *
 * The client is created lazily so `next build` can inspect route modules
 * without a database connection. Dashild and Better Auth keep a reference to
 * this proxy from module initialization; the real client is resolved on first
 * query, inside the running function/server.
 */
function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Falta DATABASE_URL.");
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 10_000,
    }),
  });
}

const globalState = globalThis as typeof globalThis & {
  bookingCorePrisma?: PrismaClient;
};

function client(): PrismaClient {
  return (globalState.bookingCorePrisma ??= createClient());
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, key) {
    const instance = client();
    const value: unknown = Reflect.get(instance, key, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
