import { randomUUID } from "node:crypto";

import { hashPassword } from "better-auth/crypto";

import {
  assertDemoDatabaseIsolation,
  requireDemoAdminCredentials,
  resolveDemoTemplateSlug,
  type DemoTemplateSlug,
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
  '"WaitlistOffer"',
  '"WaitlistEntry"',
  '"Series"',
  '"GroupSessionSeat"',
  '"GroupSessionEnrollment"',
  '"GroupSession"',
  '"BookingGap"',
  '"BookingEnvelope"',
  '"StaffAllocation"',
  '"BookingItem"',
  '"Booking"',
  '"Hold"',
  '"IdempotencyRecord"',
  '"ResourceSharedUsage"',
  '"ResourceExclusiveAllocation"',
  '"ResourceBlock"',
  '"ScheduleException"',
  '"ScheduleSeason"',
  '"ScheduleRule"',
  '"ServiceResourceRequirement"',
  '"ResourceGroupMember"',
  '"ResourceGroup"',
  '"Resource"',
  '"PackItem"',
  '"Pack"',
  '"StaffServiceVariant"',
  '"StaffService"',
  '"ServiceVariant"',
  '"ServiceCategory"',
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
  '"UserPermission"',
  '"User"',
  '"BusinessSettings"',
].join(", ");

const TRUNCATE_DEMO_SQL = `TRUNCATE TABLE ${DEMO_TABLES} RESTART IDENTITY CASCADE`;

export interface DemoResetResult {
  ok: true;
  demoEmail: string;
  templateSlug: DemoTemplateSlug;
  durationMs: number;
}

export interface DemoResetOptions {
  templateSlug?: string;
}

/**
 * Restores the public demo to a clean baseline atomically:
 * - wipes all business and auth data (including uploaded media rows);
 * - recreates the shared demo admin (owner) with its Staff profile;
 * - reseeds the selected template (DEMO_TEMPLATE_SLUG or options.templateSlug,
 *   defaulting to Norte Barbería) with future bookings relative to now.
 *
 * Requires DEMO_MODE=true and demo credentials. Callers must not run this in a
 * real client database.
 */
export async function resetDemoData(
  options: DemoResetOptions = {},
): Promise<DemoResetResult> {
  const credentials = requireDemoAdminCredentials();
  assertDemoDatabaseIsolation();
  const templateSlug = resolveDemoTemplateSlug(
    options.templateSlug ?? process.env.DEMO_TEMPLATE_SLUG,
  );
  const startedAt = Date.now();
  const passwordHash = await hashPassword(credentials.password);

  await prisma.$transaction(
    async (tx) => {
      // Serializa reset con seed/cleanup cooperantes sobre la misma base demo.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(734002026)`;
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

      await seedDemoData(tx, templateSlug);
    },
    {
      timeout: 60_000,
      maxWait: 10_000,
    },
  );

  return {
    ok: true,
    demoEmail: credentials.email,
    templateSlug,
    durationMs: Date.now() - startedAt,
  };
}
