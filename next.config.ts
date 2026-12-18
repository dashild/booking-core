import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "pg"],
  // Next 16 only allows localhost for dev assets and HMR; opening 127.0.0.1
  // otherwise leaves the page without hydration.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  logging: {
    incomingRequests: {
      ignore: [/\/api\/auth\/reset-password/, /\/api\/auth\/verify-email/, /\/reset-password\?/],
    },
    serverFunctions: false,
  },
};

export default nextConfig;
