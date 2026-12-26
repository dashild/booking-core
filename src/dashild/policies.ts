import { definePolicies, type CurrentUser, type PolicyContext } from "@dashild/core";

import { currentUserCan } from "../domain/rbac";

type AppUser = CurrentUser & { permissions?: readonly string[] };

const allow = (ctx: Pick<PolicyContext<AppUser>, "user">, permission: string) =>
  currentUserCan(ctx.user, permission);

const canManageAuthUsers = (ctx: Pick<PolicyContext<AppUser>, "user">) =>
  allow(ctx, "customer.manage_accounts") || allow(ctx, "staff.manage");

export const policies = definePolicies<AppUser>({
  resources: {
    Service: {
      scope: (ctx) => (allow(ctx, "service.view") ? {} : null),
      can: {
        create: (ctx) => allow(ctx, "service.manage"),
        update: (ctx) => allow(ctx, "service.manage"),
        delete: () => false,
      },
    },
    Customer: {
      scope: (ctx) => (allow(ctx, "customer.view") ? {} : null),
      can: {
        create: (ctx) => allow(ctx, "customer.create"),
        update: (ctx) => allow(ctx, "customer.edit"),
        delete: () => false,
        manageCustomerAccounts: (ctx) => allow(ctx, "customer.manage_accounts"),
        blockCustomerOnline: (ctx) => allow(ctx, "customer.block_online"),
        mergeCustomers: (ctx) => allow(ctx, "customer.merge"),
        reviewCustomerClaims: (ctx) => allow(ctx, "customer.review_claim"),
      },
    },
    User: {
      scope: (ctx) => (canManageAuthUsers(ctx) ? {} : null),
      can: {
        // Recurso interno (no incluido en panel.resources ni guardable desde
        // el panel): permite que hooks/acciones de dominio autorizadas lean y
        // gestionen cuentas Better Auth usando el cliente scopeado.
        view: (ctx) => canManageAuthUsers(ctx),
        create: (ctx) => canManageAuthUsers(ctx),
        update: (ctx) => canManageAuthUsers(ctx),
        delete: (ctx) => canManageAuthUsers(ctx),
      },
    },
    Staff: {
      scope: (ctx) => {
        if (allow(ctx, "staff.view_others")) return {};
        if (allow(ctx, "staff.view")) return { userId: ctx.user.id };
        return null;
      },
      can: {
        create: (ctx) => allow(ctx, "staff.manage"),
        update: (ctx) => allow(ctx, "staff.manage"),
        delete: () => false,
      },
    },
    Booking: {
      scope: (ctx) => {
        if (allow(ctx, "booking.view_all") || allow(ctx, "booking.view_others")) {
          return {};
        }
        if (allow(ctx, "booking.view")) {
          return { staff: { userId: ctx.user.id } };
        }
        return null;
      },
      can: {
        create: () => false,
        update: () => false,
        delete: () => false,
        manageBookings: (ctx) => allow(ctx, "booking.manage"),
        updateBookingStatus: (ctx) => allow(ctx, "booking.change_status"),
        rescheduleBookings: (ctx) => allow(ctx, "booking.reschedule"),
        correctBookingStatus: (ctx) => allow(ctx, "booking.correct_status"),
      },
    },
    NotificationMessage: {
      scope: (ctx) => (allow(ctx, "notification.view") ? {} : null),
      can: {
        create: () => false,
        update: () => false,
        delete: () => false,
        resendNotification: (ctx) => allow(ctx, "notification.resend"),
      },
    },
  },
});
