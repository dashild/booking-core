import { redirect } from "next/navigation";

import { linkCustomerForVerifiedUser } from "../domain/customer-accounts";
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

export async function getCustomerAccount(nextPath = "/cuenta") {
  const user = await requireCustomerUser(nextPath);
  let customer = await prisma.customer.findUnique({
    where: { userId: user.id },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      active: true,
      createdAt: true,
    },
  });
  if (!customer) {
    await linkCustomerForVerifiedUser(user.id);
    customer = await prisma.customer.findUnique({
      where: { userId: user.id },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        email: true,
        active: true,
        createdAt: true,
      },
    });
  }
  return { user, customer };
}
