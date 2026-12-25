import { definePolicies, hasRole, type CurrentUser } from "@dashild/core";

export const policies = definePolicies<CurrentUser>({
  resources: {
    Service: {
      scope: (ctx) =>
        hasRole(ctx, "owner", "receptionist", "staff") ? {} : null,
      can: {
        create: (ctx) => hasRole(ctx, "owner"),
        update: (ctx) => hasRole(ctx, "owner"),
        delete: () => false,
      },
    },
    Customer: {
      scope: (ctx) =>
        hasRole(ctx, "owner", "receptionist") ? {} : null,
      can: {
        create: (ctx) => hasRole(ctx, "owner", "receptionist"),
        update: (ctx) => hasRole(ctx, "owner", "receptionist"),
        delete: () => false,
        manageCustomerAccounts: (ctx) => hasRole(ctx, "owner", "receptionist"),
        blockCustomerOnline: (ctx) => hasRole(ctx, "owner", "receptionist"),
        mergeCustomers: (ctx) => hasRole(ctx, "owner", "receptionist"),
        reviewCustomerClaims: (ctx) => hasRole(ctx, "owner", "receptionist"),
      },
    },
    User: {
      scope: (ctx) => (hasRole(ctx, "owner", "receptionist") ? {} : null),
      can: {
        // Recurso interno (no incluido en panel.resources ni guardable desde
        // el panel): permite que hooks/acciones de dominio autorizadas lean y
        // gestionen cuentas Better Auth usando el cliente scopeado.
        view: (ctx) => hasRole(ctx, "owner", "receptionist"),
        create: (ctx) => hasRole(ctx, "owner", "receptionist"),
        update: (ctx) => hasRole(ctx, "owner", "receptionist"),
        delete: (ctx) => hasRole(ctx, "owner", "receptionist"),
      },
    },
    Staff: {
      scope: (ctx) => {
        if (hasRole(ctx, "owner", "receptionist")) return {};
        if (hasRole(ctx, "staff")) return { userId: ctx.user.id };
        return null;
      },
      can: {
        create: (ctx) => hasRole(ctx, "owner"),
        update: (ctx) => hasRole(ctx, "owner"),
        delete: () => false,
      },
    },
    Booking: {
      scope: (ctx) => {
        if (hasRole(ctx, "owner", "receptionist")) return {};
        if (hasRole(ctx, "staff")) return { staff: { userId: ctx.user.id } };
        return null;
      },
      can: {
        create: () => false,
        update: () => false,
        delete: () => false,
        manageBookings: (ctx) => hasRole(ctx, "owner", "receptionist"),
        updateBookingStatus: (ctx) =>
          hasRole(ctx, "owner", "receptionist", "staff"),
        rescheduleBookings: (ctx) =>
          hasRole(ctx, "owner", "receptionist", "staff"),
      },
    },
    NotificationMessage: {
      scope: (ctx) =>
        hasRole(ctx, "owner", "receptionist") ? {} : null,
      can: {
        create: () => false,
        update: () => false,
        delete: () => false,
        resendNotification: (ctx) => hasRole(ctx, "owner", "receptionist"),
      },
    },
  },
});
