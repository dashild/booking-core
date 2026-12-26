import { randomUUID } from "node:crypto";

import { hashPassword } from "better-auth/crypto";

import {
  assertDemoDatabaseIsolation,
  requireDemoAdminCredentials,
} from "../lib/demo";
import { prisma } from "../lib/prisma";
import { seedDemoData } from "./demo-seed";

const DEMO_TABLES = [
  '"CsvExportToken"',
  '"CsvImportRow"',
  '"CsvImportJob"',
  '"InternalNotification"',
  '"NotificationPreference"',
  '"NotificationReminderRule"',
  '"NotificationTemplateVersion"',
  '"NotificationTemplate"',
  '"RetentionRun"',
  '"RetentionPolicy"',
  '"AnonymizationRecord"',
  '"PrivacyRequestEvent"',
  '"PrivacyRequest"',
  '"CustomerContactVerification"',
  '"BookingBeneficiary"',
  '"CustomerPreference"',
  '"CustomerConsent"',
  '"ConsentDefinition"',
  '"CustomerCustomFieldValue"',
  '"CustomFieldDefinition"',
  '"twoFactor"',
  '"RecoveryCode"',
  '"passkey"',
  '"AuditRedaction"',
  '"AuditEvent"',
  '"CustomerIdentityVerification"',
  '"CustomerAccountLink"',
  '"CustomerMerge"',
  '"CustomerBlockEvent"',
  '"CustomerContact"',
  '"GuestVerification"',
  '"BookingAccessToken"',
  '"BookingEvent"',
  '"NotificationMessage"',
  '"Booking"',
  '"StaffAbsence"',
  '"StaffHour"',
  '"ManualBlock"',
  '"BusinessClosure"',
  '"BusinessHour"',
  '"RateLimitEvent"',
  '"MediaAsset"',
  '"Session"',
  '"Account"',
  '"Verification"',
  '"Customer"',
  '"Staff"',
  '"Service"',
  '"User"',
  '"BusinessSettings"',
].join(", ");

const TRUNCATE_DEMO_SQL = `TRUNCATE TABLE ${DEMO_TABLES} RESTART IDENTITY CASCADE`;

export interface DemoResetResult {
  ok: true;
  demoEmail: string;
  durationMs: number;
}

/**
 * Restores the public demo to a clean baseline atomically:
 * - wipes all business and auth data (including uploaded media rows);
 * - recreates the shared demo admin (owner) with its Staff profile;
 * - reseeds Norte Barbería with future bookings relative to now.
 *
 * Requires DEMO_MODE=true and demo credentials. Callers must not run this in a
 * real client database.
 */
export async function resetDemoData(): Promise<DemoResetResult> {
  const credentials = requireDemoAdminCredentials();
  assertDemoDatabaseIsolation();
  const startedAt = Date.now();
  const passwordHash = await hashPassword(credentials.password);

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(TRUNCATE_DEMO_SQL);
      await tx.role.deleteMany({ where: { builtIn: false } });

      const userId = randomUUID();
      await tx.user.create({
        data: {
          id: userId,
          name: "Administrador demo",
          email: credentials.email,
          emailVerified: true,
          role: "owner",
          accounts: {
            create: {
              id: randomUUID(),
              providerId: "credential",
              accountId: userId,
              password: passwordHash,
            },
          },
          staff: {
            create: {
              id: "demo-admin-staff",
              firstName: "Administrador",
              lastName: "Demo",
              email: credentials.email,
              specialty: "Administración",
              panelRole: "owner",
              active: false,
              publiclyBookable: false,
              displayOrder: 0,
            },
          },
        },
      });

      await seedDemoData(tx);
    },
    {
      timeout: 60_000,
      maxWait: 10_000,
    },
  );

  return {
    ok: true,
    demoEmail: credentials.email,
    durationMs: Date.now() - startedAt,
  };
}
