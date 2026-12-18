// dashild:generated 0.1.0-alpha.15
import { cache } from "react";
import { headers } from "next/headers";

import { getAuth } from "./auth";
import { prisma } from "./prisma";

/** The signed-in app user, or null. */
export const getCurrentUser = cache(async function getCurrentUser() {
  const session = await getAuth().api.getSession({
    headers: await headers(),
  });

  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, emailVerified: true, role: true },
  });
  return user ? { ...user, roles: [user.role] } : null;
});
