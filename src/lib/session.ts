// dashild:generated 0.1.0-alpha.15
import { cache } from "react";
import { headers } from "next/headers";

import type { Locale } from "@dashild/core";

import { getAuth } from "./auth";
import { loadAuthorization } from "../domain/rbac";
import { normalizeLocale } from "../i18n/config";
import { prisma } from "./prisma";

export interface AppCurrentUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: string;
  roles: string[];
  permissions: string[];
  locale: Locale | undefined;
}

/**
 * The signed-in app user with canonical RBAC permissions resolved by
 * `loadAuthorization` (same evaluator used by domain use cases and Dashild
 * policy adapters). `User.role` is the single authorization source.
 */
export const getCurrentUser = cache(async function getCurrentUser(): Promise<AppCurrentUser | null> {
  const session = await getAuth().api.getSession({
    headers: await headers(),
  });

  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, emailVerified: true, role: true, locale: true },
  });
  if (!user) return null;
  const authorization = await loadAuthorization(prisma, user.id);
  return {
    ...user,
    locale: user.locale ? normalizeLocale(user.locale) : undefined,
    roles: [user.role],
    permissions: authorization.permissions,
  };
});
