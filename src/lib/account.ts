import { redirect } from "next/navigation";

import { linkCustomerForVerifiedUser } from "../domain/customer-accounts";
import {
  getPrimaryCustomerEmail,
  getPrimaryCustomerPhone,
} from "../domain/customer-contacts";
import { prisma } from "./prisma";
import { getCurrentUser } from "./session";

export async function requireCustomerUser(nextPath = "/cuenta") {
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/cuenta/login?next=${encodeURIComponent(nextPath)}`);
  }
  if (user.role !== "customer") {
    redirect("/dashboard");
  }
  if (!user.emailVerified) {
    redirect("/cuenta/login?pendiente=1");
  }
  return user;
}

const customerAccountSelect = {
  id: true,
  firstName: true,
  lastName: true,
  active: true,
  createdAt: true,
  contacts: {
    where: { isPrimary: true },
    select: { type: true, value: true, isPrimary: true },
  },
} as const;

async function loadCustomerAccount(userId: string) {
  const customer = await prisma.customer.findUnique({
    where: { userId },
    select: customerAccountSelect,
  });
  if (!customer) return null;
  return {
    id: customer.id,
    firstName: customer.firstName,
    lastName: customer.lastName,
    phone: getPrimaryCustomerPhone(customer.contacts),
    email: getPrimaryCustomerEmail(customer.contacts),
    active: customer.active,
    createdAt: customer.createdAt,
  };
}

export async function getCustomerAccount(nextPath = "/cuenta") {
  const user = await requireCustomerUser(nextPath);
  let customer = await loadCustomerAccount(user.id);
  if (!customer) {
    await linkCustomerForVerifiedUser(user.id);
    customer = await loadCustomerAccount(user.id);
  }
  return { user, customer };
}
