-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PermissionEffect" AS ENUM ('allow', 'deny');

-- CreateEnum
CREATE TYPE "PackPricingMode" AS ENUM ('sum', 'fixed');

-- CreateEnum
CREATE TYPE "ResourceKind" AS ENUM ('exclusive', 'shared');

-- CreateEnum
CREATE TYPE "CustomerIdentityStatus" AS ENUM ('unverified', 'verified');

-- CreateEnum
CREATE TYPE "CustomerContactType" AS ENUM ('phone', 'email');

-- CreateEnum
CREATE TYPE "CustomerBlockAction" AS ENUM ('blocked', 'unblocked');

-- CreateEnum
CREATE TYPE "CustomerAccountLinkStatus" AS ENUM ('pending', 'verified', 'revoked');

-- CreateEnum
CREATE TYPE "CustomerAccountLinkMethod" AS ENUM ('migration', 'registration', 'invitation', 'manual_verified', 'claim_contact', 'claim_booking', 'claim_review', 'merge');

-- CreateEnum
CREATE TYPE "CustomerIdentityVerificationPurpose" AS ENUM ('claim_customer', 'claim_booking', 'merge_accounts');

-- CreateEnum
CREATE TYPE "CustomerIdentityVerificationChannel" AS ENUM ('email_otp', 'verified_booking', 'manual_review');

-- CreateEnum
CREATE TYPE "CustomerIdentityVerificationStatus" AS ENUM ('pending', 'awaiting_review', 'verified', 'rejected', 'expired', 'cancelled');

-- CreateEnum
CREATE TYPE "AbsenceKind" AS ENUM ('vacation', 'absence');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('online', 'manual', 'phone', 'whatsapp', 'walk_in');

-- CreateEnum
CREATE TYPE "BookingEventType" AS ENUM ('created', 'confirmed', 'modified', 'cancelled');

-- CreateEnum
CREATE TYPE "BookingEventActor" AS ENUM ('customer', 'admin', 'staff', 'system');

-- CreateEnum
CREATE TYPE "GuestVerificationMethod" AS ENUM ('link', 'otp');

-- CreateEnum
CREATE TYPE "BookingNotificationKind" AS ENUM ('booking_created', 'booking_confirmed', 'booking_modified', 'booking_cancelled', 'booking_reminder');

-- CreateEnum
CREATE TYPE "BookingNotificationStatus" AS ENUM ('pending', 'sent', 'failed', 'superseded', 'dead_letter');

-- CreateEnum
CREATE TYPE "BookingCommercialStatus" AS ENUM ('pending', 'confirmed', 'cancelled', 'expired');

-- CreateEnum
CREATE TYPE "BookingFulfillmentStatus" AS ENUM ('scheduled', 'in_progress', 'completed', 'no_show', 'interrupted', 'cancelled');

-- CreateEnum
CREATE TYPE "HoldKind" AS ENUM ('general', 'verification', 'approval', 'waitlist_offer');

-- CreateEnum
CREATE TYPE "HoldStatus" AS ENUM ('active', 'released', 'expired', 'converted');

-- CreateEnum
CREATE TYPE "ScheduleScopeType" AS ENUM ('BUSINESS', 'STAFF', 'RESOURCE');

-- CreateEnum
CREATE TYPE "ScheduleExceptionKind" AS ENUM ('closed', 'open');

-- CreateEnum
CREATE TYPE "MarginOverflowPolicy" AS ENUM ('strict', 'before', 'after', 'both');

-- CreateEnum
CREATE TYPE "ResourceBlockKind" AS ENUM ('block', 'maintenance');

-- CreateEnum
CREATE TYPE "GroupSessionPriceMode" AS ENUM ('per_place', 'fixed');

-- CreateEnum
CREATE TYPE "GroupSessionVisibility" AS ENUM ('open', 'private');

-- CreateEnum
CREATE TYPE "GroupSessionEnrollmentStatus" AS ENUM ('pending', 'confirmed', 'cancelled');

-- CreateEnum
CREATE TYPE "GroupSessionSeatStatus" AS ENUM ('held', 'booked', 'attended', 'no_show', 'cancelled');

-- CreateEnum
CREATE TYPE "SeriesFrequency" AS ENUM ('daily', 'weekly', 'biweekly', 'monthly');

-- CreateEnum
CREATE TYPE "SeriesMonthMissingPolicy" AS ENUM ('omit', 'adjust');

-- CreateEnum
CREATE TYPE "SeriesStatus" AS ENUM ('active', 'cancelled', 'completed');

-- CreateEnum
CREATE TYPE "WaitlistTargetType" AS ENUM ('service', 'resource', 'group_session');

-- CreateEnum
CREATE TYPE "WaitlistEntryStatus" AS ENUM ('waiting', 'offered', 'converted', 'expired', 'cancelled');

-- CreateEnum
CREATE TYPE "WaitlistOfferStatus" AS ENUM ('active', 'accepted', 'declined', 'expired', 'cancelled');

-- CreateEnum
CREATE TYPE "AuditActorType" AS ENUM ('customer', 'admin', 'staff', 'system');

-- CreateEnum
CREATE TYPE "PublicBookingMode" AS ENUM ('guests', 'registered', 'both');

-- CreateEnum
CREATE TYPE "CustomFieldType" AS ENUM ('text', 'number', 'date', 'boolean', 'select');

-- CreateEnum
CREATE TYPE "ConsentPurpose" AS ENUM ('service', 'marketing', 'cookies');

-- CreateEnum
CREATE TYPE "PrivacyRequestType" AS ENUM ('export', 'rectification', 'erasure', 'anonymization', 'access', 'portability');

-- CreateEnum
CREATE TYPE "PrivacyRequestStatus" AS ENUM ('pending', 'review', 'approved', 'rejected', 'executing', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('email', 'in_app');

-- CreateEnum
CREATE TYPE "NotificationReminderScope" AS ENUM ('business', 'service');

-- CreateEnum
CREATE TYPE "NotificationPreferenceCategory" AS ENUM ('service', 'marketing', 'security');

-- CreateEnum
CREATE TYPE "CustomerContactVerificationChannel" AS ENUM ('email', 'sms');

-- CreateEnum
CREATE TYPE "CustomerContactVerificationPurpose" AS ENUM ('verify_email', 'verify_phone', 'change_email', 'change_phone');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "role" TEXT NOT NULL DEFAULT 'customer',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "locale" TEXT,
    "dashboardPreferences" JSONB,
    "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "builtIn" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "roleKey" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleKey","permission")
);

-- CreateTable
CREATE TABLE "UserPermission" (
    "userId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "effect" "PermissionEffect" NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UserPermission_pkey" PRIMARY KEY ("userId","permission")
);

-- CreateTable
CREATE TABLE "ServiceCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ServiceCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "priceCents" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "bufferAfterMinutes" INTEGER NOT NULL DEFAULT 0,
    "bufferBeforeMinutes" INTEGER NOT NULL DEFAULT 0,
    "imageUrl" TEXT,
    "color" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "bookableOnline" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "categoryId" TEXT,
    "policyOverrides" JSONB,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceVariant" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "priceCents" INTEGER,
    "durationMinutes" INTEGER,
    "bufferBeforeMinutes" INTEGER,
    "bufferAfterMinutes" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "groupKey" TEXT NOT NULL DEFAULT 'default',
    "translations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ServiceVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffService" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "priceCents" INTEGER,
    "durationMinutes" INTEGER,
    "bufferBeforeMinutes" INTEGER,
    "bufferAfterMinutes" INTEGER,
    "bookableOnline" BOOLEAN,
    "policyOverrides" JSONB,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffServiceVariant" (
    "id" TEXT NOT NULL,
    "staffServiceId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "priceCents" INTEGER,
    "durationMinutes" INTEGER,
    "bufferBeforeMinutes" INTEGER,
    "bufferAfterMinutes" INTEGER,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffServiceVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pack" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "pricingMode" "PackPricingMode" NOT NULL DEFAULT 'sum',
    "fixedPriceCents" INTEGER,
    "divisible" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Pack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PackItem" (
    "id" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "variantId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "order" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PackItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Resource" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "kind" "ResourceKind" NOT NULL DEFAULT 'exclusive',
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Resource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResourceGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ResourceGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResourceGroupMember" (
    "groupId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,

    CONSTRAINT "ResourceGroupMember_pkey" PRIMARY KEY ("groupId","resourceId")
);

-- CreateTable
CREATE TABLE "ServiceResourceRequirement" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "variantId" TEXT,
    "resourceId" TEXT,
    "groupId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ServiceResourceRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "internalNotes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "onlineBookingBlocked" BOOLEAN NOT NULL DEFAULT false,
    "onlineBookingBlockedUntil" TIMESTAMPTZ(3),
    "onlineBookingBlockReason" TEXT,
    "onlineBookingBlockedAt" TIMESTAMPTZ(3),
    "onlineBookingBlockedById" TEXT,
    "userId" TEXT,
    "identityStatus" "CustomerIdentityStatus" NOT NULL DEFAULT 'unverified',
    "mergedIntoId" TEXT,
    "mergedAt" TIMESTAMPTZ(3),
    "locale" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerContact" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "CustomerContactType" NOT NULL,
    "value" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMPTZ(3),
    "verificationSource" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerBlockEvent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "action" "CustomerBlockAction" NOT NULL,
    "reason" TEXT,
    "until" TIMESTAMPTZ(3),
    "actorUserId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerBlockEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerAccountLink" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "CustomerAccountLinkStatus" NOT NULL DEFAULT 'pending',
    "method" "CustomerAccountLinkMethod" NOT NULL,
    "evidence" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "revokedByUserId" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerAccountLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerIdentityVerification" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "userId" TEXT,
    "bookingId" TEXT,
    "purpose" "CustomerIdentityVerificationPurpose" NOT NULL,
    "channel" "CustomerIdentityVerificationChannel" NOT NULL,
    "status" "CustomerIdentityVerificationStatus" NOT NULL DEFAULT 'pending',
    "codeHash" TEXT,
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "consumedAt" TIMESTAMPTZ(3),
    "requiresReview" BOOLEAN NOT NULL DEFAULT false,
    "evidence" TEXT,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerIdentityVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerMerge" (
    "id" TEXT NOT NULL,
    "sourceCustomerId" TEXT NOT NULL,
    "targetCustomerId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "reason" TEXT NOT NULL,
    "absorbedUserId" TEXT,
    "idempotencyKey" TEXT,
    "summary" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerMerge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Staff" (
    "id" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "photoUrl" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "specialty" TEXT,
    "bio" TEXT,
    "color" TEXT NOT NULL DEFAULT '#315FAA',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "publiclyBookable" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "panelRole" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "legalName" TEXT,
    "taxId" TEXT,
    "businessType" TEXT NOT NULL DEFAULT 'generic',
    "shortDescription" TEXT NOT NULL DEFAULT '',
    "longDescription" TEXT NOT NULL DEFAULT '',
    "logoUrl" TEXT,
    "faviconUrl" TEXT,
    "phone" TEXT NOT NULL DEFAULT '',
    "whatsapp" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "postalCode" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "province" TEXT NOT NULL DEFAULT '',
    "country" TEXT NOT NULL DEFAULT 'ES',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Madrid',
    "locale" TEXT NOT NULL DEFAULT 'es-ES',
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "templateSlug" TEXT NOT NULL DEFAULT 'norte-barberia',
    "labels" JSONB NOT NULL DEFAULT '{}',
    "appearance" JSONB NOT NULL DEFAULT '{}',
    "social" JSONB NOT NULL DEFAULT '{}',
    "onlineBooking" BOOLEAN NOT NULL DEFAULT false,
    "allowGuests" BOOLEAN NOT NULL DEFAULT true,
    "publicRegistration" BOOLEAN NOT NULL DEFAULT false,
    "autoConfirm" BOOLEAN NOT NULL DEFAULT false,
    "requireGuestVerification" BOOLEAN NOT NULL DEFAULT false,
    "guestVerificationMethod" "GuestVerificationMethod" NOT NULL DEFAULT 'link',
    "allowStaffSelection" BOOLEAN NOT NULL DEFAULT true,
    "allowStaffAssignment" BOOLEAN NOT NULL DEFAULT true,
    "allowStaffOtherAgendas" BOOLEAN NOT NULL DEFAULT false,
    "allowCancellation" BOOLEAN NOT NULL DEFAULT false,
    "allowRescheduling" BOOLEAN NOT NULL DEFAULT false,
    "cancellationMinutes" INTEGER NOT NULL DEFAULT 1440,
    "reschedulingMinutes" INTEGER NOT NULL DEFAULT 1440,
    "slotMinutes" INTEGER NOT NULL DEFAULT 15,
    "minLeadMinutes" INTEGER NOT NULL DEFAULT 60,
    "maxLeadDays" INTEGER NOT NULL DEFAULT 30,
    "gapMinutes" INTEGER NOT NULL DEFAULT 0,
    "noShowToleranceMinutes" INTEGER NOT NULL DEFAULT 15,
    "pendingExpiryMinutes" INTEGER NOT NULL DEFAULT 30,
    "marginOverflowPolicy" "MarginOverflowPolicy" NOT NULL DEFAULT 'strict',
    "seriesMaxOccurrences" INTEGER NOT NULL DEFAULT 60,
    "waitlistOfferMinutes" INTEGER NOT NULL DEFAULT 30,
    "confirmationMessage" TEXT NOT NULL DEFAULT '',
    "seo" JSONB NOT NULL DEFAULT '{}',
    "legal" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publicBookingMode" "PublicBookingMode" NOT NULL DEFAULT 'both',
    "allowThirdPartyBookings" BOOLEAN NOT NULL DEFAULT false,
    "requireMfa" BOOLEAN NOT NULL DEFAULT false,
    "stepUpMinutes" INTEGER NOT NULL DEFAULT 15,
    "maxConcurrentSessions" INTEGER NOT NULL DEFAULT 10,
    "sessionMaxAgeDays" INTEGER NOT NULL DEFAULT 7,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BusinessSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessHour" (
    "id" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "opensMinute" INTEGER NOT NULL,
    "closesMinute" INTEGER NOT NULL,

    CONSTRAINT "BusinessHour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffHour" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "opensMinute" INTEGER NOT NULL,
    "closesMinute" INTEGER NOT NULL,

    CONSTRAINT "StaffHour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffAbsence" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "kind" "AbsenceKind" NOT NULL DEFAULT 'vacation',
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffAbsence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessClosure" (
    "id" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessClosure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManualBlock" (
    "id" TEXT NOT NULL,
    "staffId" TEXT,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManualBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "source" "BookingSource" NOT NULL DEFAULT 'manual',
    "customerNotes" TEXT,
    "internalNotes" TEXT,
    "cancellationReason" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "guestVerificationRequired" BOOLEAN NOT NULL DEFAULT false,
    "guestEmailVerifiedAt" TIMESTAMPTZ(3),
    "guestVerificationExpiresAt" TIMESTAMPTZ(3),
    "pendingExpiresAt" TIMESTAMPTZ(3),
    "expiredAt" TIMESTAMPTZ(3),
    "policySnapshot" JSONB NOT NULL,
    "packId" TEXT,
    "seriesId" TEXT,
    "occurrenceKey" TEXT,
    "quoteHash" TEXT,
    "quoteVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "commercialStatus" "BookingCommercialStatus" NOT NULL DEFAULT 'pending',
    "fulfillmentStatus" "BookingFulfillmentStatus" NOT NULL DEFAULT 'scheduled',
    "currency" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" TEXT,
    "createdByUserId" TEXT,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingEvent" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "type" "BookingEventType" NOT NULL,
    "actor" "BookingEventActor" NOT NULL DEFAULT 'system',
    "actorUserId" TEXT,
    "fromStartsAt" TIMESTAMPTZ(3),
    "toStartsAt" TIMESTAMPTZ(3),
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingAccessToken" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "lastUsedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingAccessToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestVerification" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "method" "GuestVerificationMethod" NOT NULL,
    "tokenHash" TEXT,
    "codeHash" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationMessage" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "kind" "BookingNotificationKind" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "html" TEXT,
    "status" "BookingNotificationStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "lastError" TEXT,
    "scheduledFor" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMPTZ(3),
    "lockedBy" TEXT,
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "lastAttemptAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "supersededAt" TIMESTAMPTZ(3),
    "supersededByVersion" INTEGER,
    "deadLetteredAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NotificationMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimitEvent" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RateLimitEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingItem" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "variantId" TEXT,
    "staffId" TEXT,
    "order" INTEGER NOT NULL DEFAULT 1,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "originalStartsAt" TIMESTAMPTZ(3),
    "originalEndsAt" TIMESTAMPTZ(3),
    "actualStartedAt" TIMESTAMPTZ(3),
    "actualEndedAt" TIMESTAMPTZ(3),
    "interruptedAt" TIMESTAMPTZ(3),
    "interruptionReason" TEXT,
    "durationMinutes" INTEGER NOT NULL,
    "bufferBeforeMinutes" INTEGER NOT NULL DEFAULT 0,
    "bufferAfterMinutes" INTEGER NOT NULL DEFAULT 0,
    "gapMinutes" INTEGER NOT NULL DEFAULT 0,
    "priceCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "serviceNameSnapshot" TEXT NOT NULL,
    "staffNameSnapshot" TEXT,
    "policySnapshot" JSONB NOT NULL,
    "fulfillment" "BookingFulfillmentStatus" NOT NULL DEFAULT 'scheduled',
    "cancelledAt" TIMESTAMPTZ(3),
    "cancellationReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BookingItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffAllocation" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "bookingItemId" TEXT,
    "staffId" TEXT NOT NULL,
    "occupiedFrom" TIMESTAMPTZ(3) NOT NULL,
    "occupiedUntil" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),
    "releaseReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StaffAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingEnvelope" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "staffId" TEXT,
    "envelopeFrom" TIMESTAMPTZ(3) NOT NULL,
    "envelopeUntil" TIMESTAMPTZ(3) NOT NULL,
    "gapMinutes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BookingEnvelope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingGap" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "staffId" TEXT,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BookingGap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Hold" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT,
    "customerId" TEXT,
    "staffId" TEXT,
    "kind" "HoldKind" NOT NULL DEFAULT 'general',
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "HoldStatus" NOT NULL DEFAULT 'active',
    "releasedAt" TIMESTAMPTZ(3),
    "convertedAt" TIMESTAMPTZ(3),
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Hold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "actorKey" TEXT,
    "requestHash" TEXT NOT NULL,
    "resultJson" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3),

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "bookingId" TEXT,
    "actorType" "AuditActorType" NOT NULL DEFAULT 'system',
    "actorUserId" TEXT,
    "actorStaffId" TEXT,
    "actorRole" TEXT,
    "requestId" TEXT,
    "channel" TEXT,
    "reason" TEXT,
    "oldValues" JSONB,
    "newValues" JSONB,
    "customerVisible" BOOLEAN NOT NULL DEFAULT false,
    "redactedAt" TIMESTAMPTZ(3),
    "redactionCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditRedaction" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "actorType" "AuditActorType" NOT NULL DEFAULT 'system',
    "actorUserId" TEXT,
    "actorStaffId" TEXT,
    "actorRole" TEXT,
    "reason" TEXT NOT NULL,
    "legalBasis" TEXT,
    "fields" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditRedaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,
    "lastActiveAt" TIMESTAMPTZ(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleRule" (
    "id" TEXT NOT NULL,
    "scopeType" "ScheduleScopeType" NOT NULL,
    "staffId" TEXT,
    "resourceId" TEXT,
    "dayOfWeek" INTEGER NOT NULL,
    "opensMinute" INTEGER NOT NULL,
    "closesMinute" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ScheduleRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleSeason" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scopeType" "ScheduleScopeType" NOT NULL,
    "staffId" TEXT,
    "resourceId" TEXT,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "weekly" JSONB NOT NULL DEFAULT '[]',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ScheduleSeason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleException" (
    "id" TEXT NOT NULL,
    "scopeType" "ScheduleScopeType" NOT NULL,
    "staffId" TEXT,
    "resourceId" TEXT,
    "date" DATE NOT NULL,
    "kind" "ScheduleExceptionKind" NOT NULL,
    "opensMinute" INTEGER,
    "closesMinute" INTEGER,
    "reason" TEXT NOT NULL,
    "authorizedByUserId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ScheduleException_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResourceBlock" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "kind" "ResourceBlockKind" NOT NULL DEFAULT 'block',
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ResourceBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResourceExclusiveAllocation" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "bookingItemId" TEXT,
    "occupiedFrom" TIMESTAMPTZ(3) NOT NULL,
    "occupiedUntil" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),
    "releaseReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ResourceExclusiveAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResourceSharedUsage" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "bookingItemId" TEXT,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "releasedAt" TIMESTAMPTZ(3),
    "releaseReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ResourceSharedUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupSession" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "serviceId" TEXT,
    "staffId" TEXT,
    "resourceId" TEXT,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "capacityMin" INTEGER,
    "capacityMax" INTEGER NOT NULL,
    "priceMode" "GroupSessionPriceMode" NOT NULL DEFAULT 'per_place',
    "priceCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "visibility" "GroupSessionVisibility" NOT NULL DEFAULT 'open',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GroupSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupSessionEnrollment" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status" "GroupSessionEnrollmentStatus" NOT NULL DEFAULT 'pending',
    "seatsCount" INTEGER NOT NULL DEFAULT 1,
    "totalPriceCents" INTEGER NOT NULL,
    "holdExpiresAt" TIMESTAMPTZ(3),
    "idempotencyKey" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GroupSessionEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupSessionSeat" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "seatNumber" INTEGER NOT NULL,
    "participantName" TEXT,
    "status" "GroupSessionSeatStatus" NOT NULL DEFAULT 'held',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GroupSessionSeat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Series" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "customerId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "staffId" TEXT,
    "resourceId" TEXT,
    "packId" TEXT,
    "frequency" "SeriesFrequency" NOT NULL,
    "intervalCount" INTEGER NOT NULL DEFAULT 1,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "count" INTEGER,
    "monthMissingPolicy" "SeriesMonthMissingPolicy" NOT NULL DEFAULT 'omit',
    "timeOfDayMinute" INTEGER NOT NULL,
    "durationMinutes" INTEGER,
    "source" "BookingSource" NOT NULL DEFAULT 'manual',
    "customerNotes" TEXT,
    "internalNotes" TEXT,
    "status" "SeriesStatus" NOT NULL DEFAULT 'active',
    "maxOccurrences" INTEGER NOT NULL DEFAULT 60,
    "config" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "guestName" TEXT,
    "guestPhone" TEXT,
    "guestEmail" TEXT,
    "targetType" "WaitlistTargetType" NOT NULL,
    "serviceId" TEXT,
    "resourceId" TEXT,
    "sessionId" TEXT,
    "staffId" TEXT,
    "preferredDateFrom" DATE,
    "preferredDateTo" DATE,
    "preferredTimeFrom" INTEGER,
    "preferredTimeTo" INTEGER,
    "partySize" INTEGER NOT NULL DEFAULT 1,
    "status" "WaitlistEntryStatus" NOT NULL DEFAULT 'waiting',
    "offerExpiresAt" TIMESTAMPTZ(3),
    "convertedBookingId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistOffer" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "staffId" TEXT,
    "resourceId" TEXT,
    "sessionId" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "WaitlistOfferStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WaitlistOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "twoFactor" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "backupCodes" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT true,
    "failedVerificationCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "twoFactor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecoveryCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomFieldDefinition" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" JSONB NOT NULL DEFAULT '{}',
    "type" "CustomFieldType" NOT NULL,
    "options" JSONB NOT NULL DEFAULT '[]',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMPTZ(3),
    "visibleToCustomer" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomFieldDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerCustomFieldValue" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerCustomFieldValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentDefinition" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "version" TEXT NOT NULL,
    "title" JSONB NOT NULL DEFAULT '{}',
    "body" JSONB NOT NULL DEFAULT '{}',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ConsentDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerConsent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'panel',
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "acceptedAt" TIMESTAMPTZ(3),
    "withdrawnAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerPreference" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "locale" TEXT,
    "channelEmail" BOOLEAN NOT NULL DEFAULT true,
    "channelInApp" BOOLEAN NOT NULL DEFAULT true,
    "remindersEnabled" BOOLEAN NOT NULL DEFAULT true,
    "securityAlerts" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingBeneficiary" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "verifiedAt" TIMESTAMPTZ(3),
    "accessTokenHash" TEXT,
    "accessExpiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BookingBeneficiary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerContactVerification" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "channel" "CustomerContactVerificationChannel" NOT NULL,
    "purpose" "CustomerContactVerificationPurpose" NOT NULL,
    "codeHash" TEXT,
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerContactVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivacyRequest" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "requesterUserId" TEXT,
    "type" "PrivacyRequestType" NOT NULL,
    "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'pending',
    "reason" TEXT NOT NULL,
    "legalBasis" TEXT,
    "legalHold" BOOLEAN NOT NULL DEFAULT false,
    "legalHoldReason" TEXT,
    "reviewNote" TEXT,
    "resolution" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "idempotencyKey" TEXT,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMPTZ(3),
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMPTZ(3),
    "executedByUserId" TEXT,
    "executedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PrivacyRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivacyRequestEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actorUserId" TEXT,
    "note" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrivacyRequestEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnonymizationRecord" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "requestId" TEXT,
    "actorUserId" TEXT,
    "scope" JSONB NOT NULL DEFAULT '{}',
    "fields" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reappliedAt" TIMESTAMPTZ(3),

    CONSTRAINT "AnonymizationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetentionPolicy" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "retentionDays" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "legalHoldAware" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RetentionPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetentionRun" (
    "id" TEXT NOT NULL,
    "policyId" TEXT,
    "mode" TEXT NOT NULL,
    "cutoff" TIMESTAMPTZ(3),
    "counts" JSONB NOT NULL DEFAULT '{}',
    "report" JSONB NOT NULL DEFAULT '{}',
    "actorUserId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetentionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'email',
    "subject" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "bodyHtml" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NotificationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationTemplateVersion" (
    "id" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "version" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "bodyHtml" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationTemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationReminderRule" (
    "id" TEXT NOT NULL,
    "scope" "NotificationReminderScope" NOT NULL DEFAULT 'business',
    "serviceId" TEXT,
    "offsetMinutes" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "essential" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NotificationReminderRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "userId" TEXT,
    "category" "NotificationPreferenceCategory" NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InternalNotification" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "customerId" TEXT,
    "bookingId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "dedupeKey" TEXT,
    "readAt" TIMESTAMPTZ(3),
    "dismissedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InternalNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CsvImportJob" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'customer',
    "filename" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'partial',
    "status" TEXT NOT NULL DEFAULT 'preview',
    "mapping" JSONB NOT NULL DEFAULT '{}',
    "summary" JSONB NOT NULL DEFAULT '{}',
    "idempotencyKey" TEXT,
    "expiresAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CsvImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CsvImportRow" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "rowHash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "errorCodes" JSONB NOT NULL DEFAULT '[]',
    "errorMessage" TEXT,
    "duplicateOfCustomerId" TEXT,
    "customerId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CsvImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CsvExportToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'customer',
    "columns" JSONB NOT NULL DEFAULT '[]',
    "filters" JSONB NOT NULL DEFAULT '{}',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CsvExportToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "passkey" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "publicKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "credentialID" TEXT NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,
    "deviceType" TEXT NOT NULL,
    "backedUp" BOOLEAN NOT NULL DEFAULT false,
    "transports" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aaguid" TEXT,

    CONSTRAINT "passkey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "RolePermission_permission_idx" ON "RolePermission"("permission");

-- CreateIndex
CREATE INDEX "UserPermission_permission_idx" ON "UserPermission"("permission");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceCategory_slug_key" ON "ServiceCategory"("slug");

-- CreateIndex
CREATE INDEX "ServiceCategory_active_displayOrder_idx" ON "ServiceCategory"("active", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Service_slug_key" ON "Service"("slug");

-- CreateIndex
CREATE INDEX "Service_active_displayOrder_idx" ON "Service"("active", "displayOrder");

-- CreateIndex
CREATE INDEX "Service_categoryId_displayOrder_idx" ON "Service"("categoryId", "displayOrder");

-- CreateIndex
CREATE INDEX "ServiceVariant_serviceId_displayOrder_idx" ON "ServiceVariant"("serviceId", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceVariant_serviceId_slug_key" ON "ServiceVariant"("serviceId", "slug");

-- CreateIndex
CREATE INDEX "StaffService_serviceId_idx" ON "StaffService"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "StaffService_staffId_serviceId_key" ON "StaffService"("staffId", "serviceId");

-- CreateIndex
CREATE INDEX "StaffServiceVariant_variantId_idx" ON "StaffServiceVariant"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "StaffServiceVariant_staffServiceId_variantId_key" ON "StaffServiceVariant"("staffServiceId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "Pack_slug_key" ON "Pack"("slug");

-- CreateIndex
CREATE INDEX "Pack_active_displayOrder_idx" ON "Pack"("active", "displayOrder");

-- CreateIndex
CREATE INDEX "PackItem_packId_serviceId_idx" ON "PackItem"("packId", "serviceId");

-- CreateIndex
CREATE INDEX "PackItem_serviceId_idx" ON "PackItem"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "PackItem_packId_order_key" ON "PackItem"("packId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "Resource_slug_key" ON "Resource"("slug");

-- CreateIndex
CREATE INDEX "Resource_active_displayOrder_idx" ON "Resource"("active", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ResourceGroup_slug_key" ON "ResourceGroup"("slug");

-- CreateIndex
CREATE INDEX "ResourceGroup_active_displayOrder_idx" ON "ResourceGroup"("active", "displayOrder");

-- CreateIndex
CREATE INDEX "ResourceGroupMember_resourceId_idx" ON "ResourceGroupMember"("resourceId");

-- CreateIndex
CREATE INDEX "ServiceResourceRequirement_serviceId_idx" ON "ServiceResourceRequirement"("serviceId");

-- CreateIndex
CREATE INDEX "ServiceResourceRequirement_variantId_idx" ON "ServiceResourceRequirement"("variantId");

-- CreateIndex
CREATE INDEX "ServiceResourceRequirement_resourceId_idx" ON "ServiceResourceRequirement"("resourceId");

-- CreateIndex
CREATE INDEX "ServiceResourceRequirement_groupId_idx" ON "ServiceResourceRequirement"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_userId_key" ON "Customer"("userId");

-- CreateIndex
CREATE INDEX "Customer_mergedIntoId_idx" ON "Customer"("mergedIntoId");

-- CreateIndex
CREATE INDEX "CustomerContact_type_value_idx" ON "CustomerContact"("type", "value");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerContact_customerId_type_value_key" ON "CustomerContact"("customerId", "type", "value");

-- CreateIndex
CREATE INDEX "CustomerBlockEvent_customerId_createdAt_idx" ON "CustomerBlockEvent"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerAccountLink_customerId_status_idx" ON "CustomerAccountLink"("customerId", "status");

-- CreateIndex
CREATE INDEX "CustomerAccountLink_userId_status_idx" ON "CustomerAccountLink"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerIdentityVerification_tokenHash_key" ON "CustomerIdentityVerification"("tokenHash");

-- CreateIndex
CREATE INDEX "CustomerIdentityVerification_customerId_status_idx" ON "CustomerIdentityVerification"("customerId", "status");

-- CreateIndex
CREATE INDEX "CustomerIdentityVerification_userId_status_idx" ON "CustomerIdentityVerification"("userId", "status");

-- CreateIndex
CREATE INDEX "CustomerIdentityVerification_expiresAt_idx" ON "CustomerIdentityVerification"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerMerge_sourceCustomerId_key" ON "CustomerMerge"("sourceCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerMerge_idempotencyKey_key" ON "CustomerMerge"("idempotencyKey");

-- CreateIndex
CREATE INDEX "CustomerMerge_targetCustomerId_idx" ON "CustomerMerge"("targetCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "Staff_userId_key" ON "Staff"("userId");

-- CreateIndex
CREATE INDEX "Staff_active_publiclyBookable_displayOrder_idx" ON "Staff"("active", "publiclyBookable", "displayOrder");

-- CreateIndex
CREATE INDEX "BusinessHour_dayOfWeek_opensMinute_idx" ON "BusinessHour"("dayOfWeek", "opensMinute");

-- CreateIndex
CREATE INDEX "StaffHour_staffId_dayOfWeek_idx" ON "StaffHour"("staffId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "StaffAbsence_staffId_startsAt_endsAt_idx" ON "StaffAbsence"("staffId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "BusinessClosure_startsAt_endsAt_idx" ON "BusinessClosure"("startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "ManualBlock_staffId_startsAt_endsAt_idx" ON "ManualBlock"("staffId", "startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_reference_key" ON "Booking"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_occurrenceKey_key" ON "Booking"("occurrenceKey");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_idempotencyKey_key" ON "Booking"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Booking_commercialStatus_fulfillmentStatus_createdAt_idx" ON "Booking"("commercialStatus", "fulfillmentStatus", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_commercialStatus_pendingExpiresAt_idx" ON "Booking"("commercialStatus", "pendingExpiresAt");

-- CreateIndex
CREATE INDEX "Booking_customerId_createdAt_idx" ON "Booking"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_seriesId_createdAt_idx" ON "Booking"("seriesId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_fulfillmentStatus_idx" ON "Booking"("fulfillmentStatus");

-- CreateIndex
CREATE INDEX "Booking_createdByUserId_idx" ON "Booking"("createdByUserId");

-- CreateIndex
CREATE INDEX "BookingEvent_bookingId_createdAt_idx" ON "BookingEvent"("bookingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BookingAccessToken_tokenHash_key" ON "BookingAccessToken"("tokenHash");

-- CreateIndex
CREATE INDEX "BookingAccessToken_bookingId_idx" ON "BookingAccessToken"("bookingId");

-- CreateIndex
CREATE INDEX "BookingAccessToken_expiresAt_idx" ON "BookingAccessToken"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "GuestVerification_tokenHash_key" ON "GuestVerification"("tokenHash");

-- CreateIndex
CREATE INDEX "GuestVerification_bookingId_method_idx" ON "GuestVerification"("bookingId", "method");

-- CreateIndex
CREATE INDEX "GuestVerification_expiresAt_idx" ON "GuestVerification"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationMessage_dedupeKey_key" ON "NotificationMessage"("dedupeKey");

-- CreateIndex
CREATE INDEX "NotificationMessage_status_scheduledFor_leaseExpiresAt_idx" ON "NotificationMessage"("status", "scheduledFor", "leaseExpiresAt");

-- CreateIndex
CREATE INDEX "NotificationMessage_bookingId_kind_idx" ON "NotificationMessage"("bookingId", "kind");

-- CreateIndex
CREATE INDEX "NotificationMessage_bookingId_idx" ON "NotificationMessage"("bookingId");

-- CreateIndex
CREATE INDEX "RateLimitEvent_key_createdAt_idx" ON "RateLimitEvent"("key", "createdAt");

-- CreateIndex
CREATE INDEX "BookingItem_bookingId_fulfillment_startsAt_idx" ON "BookingItem"("bookingId", "fulfillment", "startsAt");

-- CreateIndex
CREATE INDEX "BookingItem_fulfillment_startsAt_idx" ON "BookingItem"("fulfillment", "startsAt");

-- CreateIndex
CREATE INDEX "BookingItem_staffId_startsAt_idx" ON "BookingItem"("staffId", "startsAt");

-- CreateIndex
CREATE INDEX "BookingItem_serviceId_startsAt_idx" ON "BookingItem"("serviceId", "startsAt");

-- CreateIndex
CREATE INDEX "BookingItem_fulfillment_idx" ON "BookingItem"("fulfillment");

-- CreateIndex
CREATE UNIQUE INDEX "BookingItem_bookingId_order_key" ON "BookingItem"("bookingId", "order");

-- CreateIndex
CREATE INDEX "StaffAllocation_staffId_occupiedFrom_occupiedUntil_idx" ON "StaffAllocation"("staffId", "occupiedFrom", "occupiedUntil");

-- CreateIndex
CREATE INDEX "StaffAllocation_bookingId_idx" ON "StaffAllocation"("bookingId");

-- CreateIndex
CREATE INDEX "StaffAllocation_bookingItemId_idx" ON "StaffAllocation"("bookingItemId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingEnvelope_bookingId_key" ON "BookingEnvelope"("bookingId");

-- CreateIndex
CREATE INDEX "BookingEnvelope_staffId_envelopeFrom_envelopeUntil_idx" ON "BookingEnvelope"("staffId", "envelopeFrom", "envelopeUntil");

-- CreateIndex
CREATE INDEX "BookingEnvelope_envelopeFrom_envelopeUntil_idx" ON "BookingEnvelope"("envelopeFrom", "envelopeUntil");

-- CreateIndex
CREATE INDEX "BookingGap_staffId_startsAt_endsAt_idx" ON "BookingGap"("staffId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "BookingGap_bookingId_startsAt_idx" ON "BookingGap"("bookingId", "startsAt");

-- CreateIndex
CREATE INDEX "Hold_status_expiresAt_idx" ON "Hold"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Hold_staffId_startsAt_endsAt_idx" ON "Hold"("staffId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "Hold_bookingId_idx" ON "Hold"("bookingId");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_scope_key_key" ON "IdempotencyRecord"("scope", "key");

-- CreateIndex
CREATE INDEX "AuditEvent_entityType_entityId_createdAt_idx" ON "AuditEvent"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_bookingId_createdAt_idx" ON "AuditEvent"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_eventType_createdAt_idx" ON "AuditEvent"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_customerVisible_bookingId_createdAt_idx" ON "AuditEvent"("customerVisible", "bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");

-- CreateIndex
CREATE INDEX "AuditRedaction_eventId_createdAt_idx" ON "AuditRedaction"("eventId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditRedaction_createdAt_idx" ON "AuditRedaction"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

-- CreateIndex
CREATE INDEX "Verification_identifier_idx" ON "Verification"("identifier");

-- CreateIndex
CREATE INDEX "ScheduleRule_scopeType_staffId_dayOfWeek_idx" ON "ScheduleRule"("scopeType", "staffId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "ScheduleRule_scopeType_resourceId_dayOfWeek_idx" ON "ScheduleRule"("scopeType", "resourceId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "ScheduleSeason_scopeType_staffId_startsOn_endsOn_idx" ON "ScheduleSeason"("scopeType", "staffId", "startsOn", "endsOn");

-- CreateIndex
CREATE INDEX "ScheduleSeason_scopeType_resourceId_startsOn_endsOn_idx" ON "ScheduleSeason"("scopeType", "resourceId", "startsOn", "endsOn");

-- CreateIndex
CREATE INDEX "ScheduleException_scopeType_staffId_date_idx" ON "ScheduleException"("scopeType", "staffId", "date");

-- CreateIndex
CREATE INDEX "ScheduleException_scopeType_resourceId_date_idx" ON "ScheduleException"("scopeType", "resourceId", "date");

-- CreateIndex
CREATE INDEX "ResourceBlock_resourceId_startsAt_endsAt_idx" ON "ResourceBlock"("resourceId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "ResourceExclusiveAllocation_resourceId_occupiedFrom_occupie_idx" ON "ResourceExclusiveAllocation"("resourceId", "occupiedFrom", "occupiedUntil");

-- CreateIndex
CREATE INDEX "ResourceExclusiveAllocation_bookingId_idx" ON "ResourceExclusiveAllocation"("bookingId");

-- CreateIndex
CREATE INDEX "ResourceExclusiveAllocation_bookingItemId_idx" ON "ResourceExclusiveAllocation"("bookingItemId");

-- CreateIndex
CREATE INDEX "ResourceSharedUsage_resourceId_startsAt_endsAt_idx" ON "ResourceSharedUsage"("resourceId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "ResourceSharedUsage_bookingId_idx" ON "ResourceSharedUsage"("bookingId");

-- CreateIndex
CREATE INDEX "ResourceSharedUsage_bookingItemId_idx" ON "ResourceSharedUsage"("bookingItemId");

-- CreateIndex
CREATE INDEX "GroupSession_startsAt_active_idx" ON "GroupSession"("startsAt", "active");

-- CreateIndex
CREATE UNIQUE INDEX "GroupSessionEnrollment_idempotencyKey_key" ON "GroupSessionEnrollment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "GroupSessionEnrollment_sessionId_status_idx" ON "GroupSessionEnrollment"("sessionId", "status");

-- CreateIndex
CREATE INDEX "GroupSessionEnrollment_customerId_createdAt_idx" ON "GroupSessionEnrollment"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "GroupSessionSeat_enrollmentId_status_idx" ON "GroupSessionSeat"("enrollmentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "GroupSessionSeat_sessionId_seatNumber_key" ON "GroupSessionSeat"("sessionId", "seatNumber");

-- CreateIndex
CREATE INDEX "Series_customerId_status_idx" ON "Series"("customerId", "status");

-- CreateIndex
CREATE INDEX "Series_staffId_startDate_idx" ON "Series"("staffId", "startDate");

-- CreateIndex
CREATE INDEX "WaitlistEntry_targetType_status_createdAt_idx" ON "WaitlistEntry"("targetType", "status", "createdAt");

-- CreateIndex
CREATE INDEX "WaitlistEntry_customerId_status_idx" ON "WaitlistEntry"("customerId", "status");

-- CreateIndex
CREATE INDEX "WaitlistEntry_serviceId_status_createdAt_idx" ON "WaitlistEntry"("serviceId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "WaitlistEntry_resourceId_status_createdAt_idx" ON "WaitlistEntry"("resourceId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "WaitlistEntry_sessionId_status_createdAt_idx" ON "WaitlistEntry"("sessionId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "WaitlistOffer_entryId_status_expiresAt_idx" ON "WaitlistOffer"("entryId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "WaitlistOffer_sessionId_status_idx" ON "WaitlistOffer"("sessionId", "status");

-- CreateIndex
CREATE INDEX "twoFactor_userId_idx" ON "twoFactor"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RecoveryCode_codeHash_key" ON "RecoveryCode"("codeHash");

-- CreateIndex
CREATE INDEX "RecoveryCode_userId_usedAt_idx" ON "RecoveryCode"("userId", "usedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomFieldDefinition_key_key" ON "CustomFieldDefinition"("key");

-- CreateIndex
CREATE INDEX "CustomFieldDefinition_active_displayOrder_idx" ON "CustomFieldDefinition"("active", "displayOrder");

-- CreateIndex
CREATE INDEX "CustomerCustomFieldValue_definitionId_idx" ON "CustomerCustomFieldValue"("definitionId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerCustomFieldValue_customerId_definitionId_key" ON "CustomerCustomFieldValue"("customerId", "definitionId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsentDefinition_slug_key" ON "ConsentDefinition"("slug");

-- CreateIndex
CREATE INDEX "CustomerConsent_customerId_definitionId_version_idx" ON "CustomerConsent"("customerId", "definitionId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPreference_customerId_key" ON "CustomerPreference"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingBeneficiary_bookingId_key" ON "BookingBeneficiary"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingBeneficiary_accessTokenHash_key" ON "BookingBeneficiary"("accessTokenHash");

-- CreateIndex
CREATE INDEX "BookingBeneficiary_bookingId_idx" ON "BookingBeneficiary"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerContactVerification_tokenHash_key" ON "CustomerContactVerification"("tokenHash");

-- CreateIndex
CREATE INDEX "CustomerContactVerification_contactId_purpose_expiresAt_idx" ON "CustomerContactVerification"("contactId", "purpose", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PrivacyRequest_idempotencyKey_key" ON "PrivacyRequest"("idempotencyKey");

-- CreateIndex
CREATE INDEX "PrivacyRequest_customerId_status_idx" ON "PrivacyRequest"("customerId", "status");

-- CreateIndex
CREATE INDEX "PrivacyRequest_status_createdAt_idx" ON "PrivacyRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PrivacyRequest_type_status_idx" ON "PrivacyRequest"("type", "status");

-- CreateIndex
CREATE INDEX "PrivacyRequestEvent_requestId_createdAt_idx" ON "PrivacyRequestEvent"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "AnonymizationRecord_customerId_idx" ON "AnonymizationRecord"("customerId");

-- CreateIndex
CREATE INDEX "RetentionPolicy_scope_enabled_idx" ON "RetentionPolicy"("scope", "enabled");

-- CreateIndex
CREATE INDEX "RetentionRun_mode_createdAt_idx" ON "RetentionRun"("mode", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationTemplate_channel_locale_idx" ON "NotificationTemplate"("channel", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationTemplate_key_locale_channel_key" ON "NotificationTemplate"("key", "locale", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationTemplateVersion_templateKey_locale_channel_vers_key" ON "NotificationTemplateVersion"("templateKey", "locale", "channel", "version");

-- CreateIndex
CREATE INDEX "NotificationReminderRule_scope_serviceId_enabled_idx" ON "NotificationReminderRule"("scope", "serviceId", "enabled");

-- CreateIndex
CREATE INDEX "NotificationPreference_customerId_category_channel_idx" ON "NotificationPreference"("customerId", "category", "channel");

-- CreateIndex
CREATE INDEX "NotificationPreference_userId_category_channel_idx" ON "NotificationPreference"("userId", "category", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "InternalNotification_dedupeKey_key" ON "InternalNotification"("dedupeKey");

-- CreateIndex
CREATE INDEX "InternalNotification_userId_readAt_createdAt_idx" ON "InternalNotification"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "InternalNotification_customerId_readAt_createdAt_idx" ON "InternalNotification"("customerId", "readAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CsvImportJob_idempotencyKey_key" ON "CsvImportJob"("idempotencyKey");

-- CreateIndex
CREATE INDEX "CsvImportJob_actorUserId_createdAt_idx" ON "CsvImportJob"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "CsvImportJob_status_expiresAt_idx" ON "CsvImportJob"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "CsvImportRow_jobId_status_idx" ON "CsvImportRow"("jobId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CsvImportRow_jobId_rowNumber_key" ON "CsvImportRow"("jobId", "rowNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CsvExportToken_tokenHash_key" ON "CsvExportToken"("tokenHash");

-- CreateIndex
CREATE INDEX "CsvExportToken_expiresAt_idx" ON "CsvExportToken"("expiresAt");

-- CreateIndex
CREATE INDEX "passkey_userId_idx" ON "passkey"("userId");

-- CreateIndex
CREATE INDEX "passkey_credentialID_idx" ON "passkey"("credentialID");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_role_fkey" FOREIGN KEY ("role") REFERENCES "Role"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleKey_fkey" FOREIGN KEY ("roleKey") REFERENCES "Role"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPermission" ADD CONSTRAINT "UserPermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceVariant" ADD CONSTRAINT "ServiceVariant_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffService" ADD CONSTRAINT "StaffService_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffService" ADD CONSTRAINT "StaffService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffServiceVariant" ADD CONSTRAINT "StaffServiceVariant_staffServiceId_fkey" FOREIGN KEY ("staffServiceId") REFERENCES "StaffService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffServiceVariant" ADD CONSTRAINT "StaffServiceVariant_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackItem" ADD CONSTRAINT "PackItem_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackItem" ADD CONSTRAINT "PackItem_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackItem" ADD CONSTRAINT "PackItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ServiceVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceGroupMember" ADD CONSTRAINT "ResourceGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ResourceGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceGroupMember" ADD CONSTRAINT "ResourceGroupMember_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceResourceRequirement" ADD CONSTRAINT "ServiceResourceRequirement_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceResourceRequirement" ADD CONSTRAINT "ServiceResourceRequirement_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ServiceVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceResourceRequirement" ADD CONSTRAINT "ServiceResourceRequirement_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceResourceRequirement" ADD CONSTRAINT "ServiceResourceRequirement_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ResourceGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerContact" ADD CONSTRAINT "CustomerContact_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerBlockEvent" ADD CONSTRAINT "CustomerBlockEvent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerAccountLink" ADD CONSTRAINT "CustomerAccountLink_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerAccountLink" ADD CONSTRAINT "CustomerAccountLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerIdentityVerification" ADD CONSTRAINT "CustomerIdentityVerification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerIdentityVerification" ADD CONSTRAINT "CustomerIdentityVerification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerIdentityVerification" ADD CONSTRAINT "CustomerIdentityVerification_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMerge" ADD CONSTRAINT "CustomerMerge_sourceCustomerId_fkey" FOREIGN KEY ("sourceCustomerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMerge" ADD CONSTRAINT "CustomerMerge_targetCustomerId_fkey" FOREIGN KEY ("targetCustomerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Staff" ADD CONSTRAINT "Staff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffHour" ADD CONSTRAINT "StaffHour_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAbsence" ADD CONSTRAINT "StaffAbsence_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManualBlock" ADD CONSTRAINT "ManualBlock_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingEvent" ADD CONSTRAINT "BookingEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingAccessToken" ADD CONSTRAINT "BookingAccessToken_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestVerification" ADD CONSTRAINT "GuestVerification_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationMessage" ADD CONSTRAINT "NotificationMessage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ServiceVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAllocation" ADD CONSTRAINT "StaffAllocation_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAllocation" ADD CONSTRAINT "StaffAllocation_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffAllocation" ADD CONSTRAINT "StaffAllocation_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingEnvelope" ADD CONSTRAINT "BookingEnvelope_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingEnvelope" ADD CONSTRAINT "BookingEnvelope_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingGap" ADD CONSTRAINT "BookingGap_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingGap" ADD CONSTRAINT "BookingGap_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hold" ADD CONSTRAINT "Hold_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hold" ADD CONSTRAINT "Hold_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hold" ADD CONSTRAINT "Hold_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditRedaction" ADD CONSTRAINT "AuditRedaction_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "AuditEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleRule" ADD CONSTRAINT "ScheduleRule_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleRule" ADD CONSTRAINT "ScheduleRule_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleSeason" ADD CONSTRAINT "ScheduleSeason_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleSeason" ADD CONSTRAINT "ScheduleSeason_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleException" ADD CONSTRAINT "ScheduleException_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleException" ADD CONSTRAINT "ScheduleException_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceBlock" ADD CONSTRAINT "ResourceBlock_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceExclusiveAllocation" ADD CONSTRAINT "ResourceExclusiveAllocation_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceExclusiveAllocation" ADD CONSTRAINT "ResourceExclusiveAllocation_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceExclusiveAllocation" ADD CONSTRAINT "ResourceExclusiveAllocation_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceSharedUsage" ADD CONSTRAINT "ResourceSharedUsage_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceSharedUsage" ADD CONSTRAINT "ResourceSharedUsage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResourceSharedUsage" ADD CONSTRAINT "ResourceSharedUsage_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSession" ADD CONSTRAINT "GroupSession_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSessionEnrollment" ADD CONSTRAINT "GroupSessionEnrollment_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSessionEnrollment" ADD CONSTRAINT "GroupSessionEnrollment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSessionSeat" ADD CONSTRAINT "GroupSessionSeat_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupSessionSeat" ADD CONSTRAINT "GroupSessionSeat_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "GroupSessionEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Series" ADD CONSTRAINT "Series_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Series" ADD CONSTRAINT "Series_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Series" ADD CONSTRAINT "Series_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Series" ADD CONSTRAINT "Series_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Series" ADD CONSTRAINT "Series_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistEntry" ADD CONSTRAINT "WaitlistEntry_convertedBookingId_fkey" FOREIGN KEY ("convertedBookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistOffer" ADD CONSTRAINT "WaitlistOffer_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "WaitlistEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistOffer" ADD CONSTRAINT "WaitlistOffer_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistOffer" ADD CONSTRAINT "WaitlistOffer_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistOffer" ADD CONSTRAINT "WaitlistOffer_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "twoFactor" ADD CONSTRAINT "twoFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecoveryCode" ADD CONSTRAINT "RecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerCustomFieldValue" ADD CONSTRAINT "CustomerCustomFieldValue_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerCustomFieldValue" ADD CONSTRAINT "CustomerCustomFieldValue_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "CustomFieldDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerConsent" ADD CONSTRAINT "CustomerConsent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerConsent" ADD CONSTRAINT "CustomerConsent_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "ConsentDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPreference" ADD CONSTRAINT "CustomerPreference_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingBeneficiary" ADD CONSTRAINT "BookingBeneficiary_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerContactVerification" ADD CONSTRAINT "CustomerContactVerification_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CustomerContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_requesterUserId_fkey" FOREIGN KEY ("requesterUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequest" ADD CONSTRAINT "PrivacyRequest_executedByUserId_fkey" FOREIGN KEY ("executedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyRequestEvent" ADD CONSTRAINT "PrivacyRequestEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PrivacyRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnonymizationRecord" ADD CONSTRAINT "AnonymizationRecord_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnonymizationRecord" ADD CONSTRAINT "AnonymizationRecord_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PrivacyRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetentionRun" ADD CONSTRAINT "RetentionRun_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "RetentionPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationTemplateVersion" ADD CONSTRAINT "NotificationTemplateVersion_templateKey_locale_channel_fkey" FOREIGN KEY ("templateKey", "locale", "channel") REFERENCES "NotificationTemplate"("key", "locale", "channel") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationReminderRule" ADD CONSTRAINT "NotificationReminderRule_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalNotification" ADD CONSTRAINT "InternalNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalNotification" ADD CONSTRAINT "InternalNotification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalNotification" ADD CONSTRAINT "InternalNotification_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CsvImportJob" ADD CONSTRAINT "CsvImportJob_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CsvImportRow" ADD CONSTRAINT "CsvImportRow_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "CsvImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- BookingCore 1.0 baseline: objetos que Prisma no expresa en el datamodel
-- (extensiones, índices parciales, CHECK, exclusiones GiST, auditoría y RBAC).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Índices únicos parciales legítimos.
CREATE UNIQUE INDEX "CustomerContact_one_primary_per_type_idx"
  ON "CustomerContact"("customerId", "type")
  WHERE "isPrimary";

CREATE UNIQUE INDEX "CustomerAccountLink_one_active_per_customer_idx"
  ON "CustomerAccountLink"("customerId")
  WHERE "status" <> 'revoked';

CREATE UNIQUE INDEX "CustomerAccountLink_one_active_per_user_idx"
  ON "CustomerAccountLink"("userId")
  WHERE "status" <> 'revoked';

-- Límites de dominio y constrains CHECK vigentes adaptados al esquema limpio.

ALTER TABLE "ServiceCategory"
  ADD CONSTRAINT "ServiceCategory_valid_extra" CHECK (
    "displayOrder" >= 0
    AND jsonb_typeof("translations") = 'object'
  );

ALTER TABLE "Service"
  ADD CONSTRAINT "Service_valid_numbers" CHECK (
    "priceCents" BETWEEN 0 AND 10000000
    AND "durationMinutes" BETWEEN 1 AND 1440
    AND "bufferAfterMinutes" BETWEEN 0 AND 1440
    AND "displayOrder" BETWEEN 0 AND 10000
  );

ALTER TABLE "Service"
  ADD CONSTRAINT "Service_valid_extra" CHECK (
    "bufferBeforeMinutes" BETWEEN 0 AND 1440
    AND jsonb_typeof("translations") = 'object'
  );

ALTER TABLE "ServiceVariant"
  ADD CONSTRAINT "ServiceVariant_valid_values" CHECK (
    ("priceCents" IS NULL OR "priceCents" >= 0)
    AND ("durationMinutes" IS NULL OR "durationMinutes" > 0)
    AND ("bufferBeforeMinutes" IS NULL OR "bufferBeforeMinutes" BETWEEN 0 AND 1440)
    AND ("bufferAfterMinutes" IS NULL OR "bufferAfterMinutes" BETWEEN 0 AND 1440)
    AND "displayOrder" >= 0
    AND jsonb_typeof("translations") = 'object'
  );

ALTER TABLE "StaffService"
  ADD CONSTRAINT "StaffService_valid_overrides" CHECK (
    ("priceCents" IS NULL OR "priceCents" >= 0)
    AND ("durationMinutes" IS NULL OR "durationMinutes" > 0)
    AND ("bufferBeforeMinutes" IS NULL OR "bufferBeforeMinutes" BETWEEN 0 AND 1440)
    AND ("bufferAfterMinutes" IS NULL OR "bufferAfterMinutes" BETWEEN 0 AND 1440)
  );

ALTER TABLE "StaffServiceVariant"
  ADD CONSTRAINT "StaffServiceVariant_valid_overrides" CHECK (
    ("priceCents" IS NULL OR "priceCents" >= 0)
    AND ("durationMinutes" IS NULL OR "durationMinutes" > 0)
    AND ("bufferBeforeMinutes" IS NULL OR "bufferBeforeMinutes" BETWEEN 0 AND 1440)
    AND ("bufferAfterMinutes" IS NULL OR "bufferAfterMinutes" BETWEEN 0 AND 1440)
  );

ALTER TABLE "Pack"
  ADD CONSTRAINT "Pack_valid_pricing" CHECK (
    (
      ("pricingMode" = 'sum' AND "fixedPriceCents" IS NULL)
      OR ("pricingMode" = 'fixed' AND "fixedPriceCents" IS NOT NULL AND "fixedPriceCents" >= 0)
    )
    AND "displayOrder" >= 0
    AND jsonb_typeof("translations") = 'object'
  );

ALTER TABLE "PackItem"
  ADD CONSTRAINT "PackItem_valid_values" CHECK (
    "quantity" >= 1 AND "order" >= 1
  );

ALTER TABLE "Resource"
  ADD CONSTRAINT "Resource_valid_capacity" CHECK (
    (("kind" = 'exclusive' AND "capacity" = 1)
      OR ("kind" = 'shared' AND "capacity" >= 1 AND "capacity" <= 100000))
    AND "displayOrder" >= 0
  );

ALTER TABLE "ResourceGroup"
  ADD CONSTRAINT "ResourceGroup_valid_extra" CHECK ("displayOrder" >= 0);

ALTER TABLE "ServiceResourceRequirement"
  ADD CONSTRAINT "ServiceResourceRequirement_valid_target" CHECK (
    (("resourceId" IS NOT NULL) <> ("groupId" IS NOT NULL))
    AND "quantity" >= 1
  );

ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_singleton" CHECK ("id" = 1);

ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_lifecycle_values" CHECK (
    "noShowToleranceMinutes" BETWEEN 0 AND 10080
    AND "pendingExpiryMinutes" BETWEEN 1 AND 10080
  );

ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_h3_values" CHECK (
    "seriesMaxOccurrences" BETWEEN 1 AND 60
    AND "waitlistOfferMinutes" BETWEEN 1 AND 10080
  );

ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_h4_values" CHECK (
    "stepUpMinutes" BETWEEN 1 AND 1440
    AND "maxConcurrentSessions" BETWEEN 1 AND 100
    AND "sessionMaxAgeDays" BETWEEN 1 AND 365
  );

ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_template_slug_valid"
  CHECK ("templateSlug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');

ALTER TABLE "BusinessHour"
  ADD CONSTRAINT "BusinessHour_valid_period" CHECK (
    "dayOfWeek" BETWEEN 0 AND 6
    AND "opensMinute" >= 0
    AND "closesMinute" <= 1440
    AND "opensMinute" < "closesMinute"
  );

ALTER TABLE "StaffHour"
  ADD CONSTRAINT "StaffHour_valid_period" CHECK (
    "dayOfWeek" BETWEEN 0 AND 6
    AND "opensMinute" >= 0
    AND "closesMinute" <= 1440
    AND "opensMinute" < "closesMinute"
  );

ALTER TABLE "StaffAbsence"
  ADD CONSTRAINT "StaffAbsence_valid_period" CHECK ("startsAt" < "endsAt");

ALTER TABLE "BusinessClosure"
  ADD CONSTRAINT "BusinessClosure_valid_period" CHECK ("startsAt" < "endsAt");

ALTER TABLE "ManualBlock"
  ADD CONSTRAINT "ManualBlock_valid_period" CHECK ("startsAt" < "endsAt");

-- Booking: importes, versión, moneda y pareja de estados canónica.
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_valid_values" CHECK (
    "priceCents" >= 0
    AND "version" >= 1
    AND length(btrim("currency")) > 0
    AND (
      ("commercialStatus" = 'pending' AND "fulfillmentStatus" = 'scheduled')
      OR ("commercialStatus" = 'confirmed' AND "fulfillmentStatus" IN ('scheduled', 'in_progress', 'completed', 'no_show', 'interrupted'))
      OR ("commercialStatus" = 'cancelled' AND "fulfillmentStatus" = 'cancelled')
      OR ("commercialStatus" = 'expired' AND "fulfillmentStatus" = 'cancelled')
    )
  );

ALTER TABLE "BookingItem"
  ADD CONSTRAINT "BookingItem_valid_values" CHECK (
    "durationMinutes" > 0
    AND "priceCents" >= 0
    AND "bufferBeforeMinutes" >= 0
    AND "bufferAfterMinutes" >= 0
    AND "gapMinutes" >= 0
    AND "order" >= 1
    AND "version" >= 1
    AND "startsAt" < "endsAt"
    AND length(btrim("currency")) > 0
    AND length(btrim("serviceNameSnapshot")) > 0
    AND (
      "staffId" IS NULL
      OR ("staffNameSnapshot" IS NOT NULL AND length(btrim("staffNameSnapshot")) > 0)
    )
  );

ALTER TABLE "BookingItem"
  ADD CONSTRAINT "BookingItem_lifecycle_values" CHECK (
    (
      "actualEndedAt" IS NULL
      OR "actualStartedAt" IS NULL
      OR "actualEndedAt" >= "actualStartedAt"
    )
    AND ("fulfillment" <> 'cancelled' OR "cancelledAt" IS NOT NULL)
  );

ALTER TABLE "StaffAllocation"
  ADD CONSTRAINT "StaffAllocation_valid_range" CHECK ("occupiedFrom" < "occupiedUntil");

ALTER TABLE "BookingEnvelope"
  ADD CONSTRAINT "BookingEnvelope_valid_range" CHECK (
    "envelopeFrom" < "envelopeUntil" AND "gapMinutes" >= 0
  );

ALTER TABLE "BookingGap"
  ADD CONSTRAINT "BookingGap_valid_range" CHECK ("startsAt" < "endsAt");

ALTER TABLE "Hold"
  ADD CONSTRAINT "Hold_valid_range" CHECK ("startsAt" < "endsAt");

ALTER TABLE "ScheduleRule"
  ADD CONSTRAINT "ScheduleRule_valid_values" CHECK (
    "dayOfWeek" BETWEEN 0 AND 6
    AND "opensMinute" >= 0
    AND "closesMinute" <= 1440
    AND "opensMinute" < "closesMinute"
    AND (
      ("scopeType" = 'BUSINESS' AND "staffId" IS NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'STAFF' AND "staffId" IS NOT NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'RESOURCE' AND "resourceId" IS NOT NULL AND "staffId" IS NULL)
    )
  );

ALTER TABLE "ScheduleSeason"
  ADD CONSTRAINT "ScheduleSeason_valid_values" CHECK (
    "startsOn" <= "endsOn"
    AND jsonb_typeof("weekly") = 'array'
    AND (
      ("scopeType" = 'BUSINESS' AND "staffId" IS NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'STAFF' AND "staffId" IS NOT NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'RESOURCE' AND "resourceId" IS NOT NULL AND "staffId" IS NULL)
    )
  );

ALTER TABLE "ScheduleException"
  ADD CONSTRAINT "ScheduleException_valid_values" CHECK (
    length(btrim("reason")) > 0
    AND (
      ("scopeType" = 'BUSINESS' AND "staffId" IS NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'STAFF' AND "staffId" IS NOT NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'RESOURCE' AND "resourceId" IS NOT NULL AND "staffId" IS NULL)
    )
    AND (
      ("kind" = 'closed' AND "opensMinute" IS NULL AND "closesMinute" IS NULL)
      OR (
        "kind" = 'open'
        AND "opensMinute" IS NOT NULL
        AND "closesMinute" IS NOT NULL
        AND "opensMinute" >= 0
        AND "closesMinute" <= 1440
        AND "opensMinute" < "closesMinute"
      )
    )
  );

ALTER TABLE "ResourceBlock"
  ADD CONSTRAINT "ResourceBlock_valid_range" CHECK ("startsAt" < "endsAt");

ALTER TABLE "ResourceExclusiveAllocation"
  ADD CONSTRAINT "ResourceExclusiveAllocation_valid_range" CHECK ("occupiedFrom" < "occupiedUntil");

ALTER TABLE "ResourceSharedUsage"
  ADD CONSTRAINT "ResourceSharedUsage_valid_values" CHECK ("startsAt" < "endsAt" AND "quantity" > 0);

ALTER TABLE "GroupSession"
  ADD CONSTRAINT "GroupSession_valid_values" CHECK (
    "startsAt" < "endsAt"
    AND "capacityMax" BETWEEN 1 AND 500
    AND ("capacityMin" IS NULL OR ("capacityMin" >= 1 AND "capacityMin" <= "capacityMax"))
    AND "priceCents" >= 0
    AND length(btrim("name")) > 0
  );

ALTER TABLE "GroupSessionEnrollment"
  ADD CONSTRAINT "GroupSessionEnrollment_valid_values" CHECK (
    "seatsCount" >= 1 AND "totalPriceCents" >= 0
  );

ALTER TABLE "GroupSessionSeat"
  ADD CONSTRAINT "GroupSessionSeat_valid_values" CHECK ("seatNumber" >= 1);

ALTER TABLE "Series"
  ADD CONSTRAINT "Series_valid_values" CHECK (
    "intervalCount" >= 1
    AND "timeOfDayMinute" >= 0 AND "timeOfDayMinute" <= 1439
    AND "maxOccurrences" BETWEEN 1 AND 60
    AND ("count" IS NULL OR "count" >= 1)
    AND ("endDate" IS NULL OR "endDate" >= "startDate")
    AND ("count" IS NOT NULL OR "endDate" IS NOT NULL)
    AND ("durationMinutes" IS NULL OR "durationMinutes" > 0)
  );

ALTER TABLE "WaitlistEntry"
  ADD CONSTRAINT "WaitlistEntry_valid_values" CHECK (
    "partySize" >= 1
    AND (
      ("targetType" = 'service' AND "serviceId" IS NOT NULL)
      OR ("targetType" = 'resource' AND "resourceId" IS NOT NULL)
      OR ("targetType" = 'group_session' AND "sessionId" IS NOT NULL)
    )
    AND ("preferredDateFrom" IS NULL OR "preferredDateTo" IS NULL OR "preferredDateFrom" <= "preferredDateTo")
    AND ("preferredTimeFrom" IS NULL OR ("preferredTimeFrom" >= 0 AND "preferredTimeFrom" <= 1440))
    AND ("preferredTimeTo" IS NULL OR ("preferredTimeTo" >= 0 AND "preferredTimeTo" <= 1440))
  );

ALTER TABLE "WaitlistOffer"
  ADD CONSTRAINT "WaitlistOffer_valid_range" CHECK ("startsAt" < "endsAt");

ALTER TABLE "GuestVerification"
  ADD CONSTRAINT "GuestVerification_valid_attempts" CHECK ("attempts" >= 0 AND "maxAttempts" > 0);

ALTER TABLE "AuditEvent"
  ADD CONSTRAINT "AuditEvent_valid_fields" CHECK (
    length(btrim("eventType")) > 0
    AND length(btrim("entityType")) > 0
    AND length(btrim("entityId")) > 0
    AND "redactionCount" >= 0
  );

ALTER TABLE "AuditRedaction"
  ADD CONSTRAINT "AuditRedaction_valid" CHECK (
    length(btrim("reason")) > 0 AND jsonb_typeof("fields") = 'array'
  );

ALTER TABLE "twoFactor"
  ADD CONSTRAINT "twoFactor_valid_values" CHECK (
    "failedVerificationCount" >= 0
    AND length(btrim("userId")) > 0
    AND length("secret") > 0
    AND length("backupCodes") > 0
  );

ALTER TABLE "RecoveryCode"
  ADD CONSTRAINT "RecoveryCode_valid_values" CHECK (
    length(btrim("codeHash")) > 0
    AND length("codeHash") > 0
  );

ALTER TABLE "passkey"
  ADD CONSTRAINT "Passkey_valid_values" CHECK (
    "counter" >= 0
    AND length(btrim("publicKey")) > 0
    AND length(btrim("credentialID")) > 0
    AND length(btrim("deviceType")) > 0
  );

ALTER TABLE "CustomFieldDefinition"
  ADD CONSTRAINT "CustomFieldDefinition_valid_values" CHECK (
    length(btrim("key")) > 0
    AND "displayOrder" >= 0
    AND jsonb_typeof("label") = 'object'
    AND jsonb_typeof("options") = 'array'
  );

ALTER TABLE "CustomerCustomFieldValue"
  ADD CONSTRAINT "CustomerCustomFieldValue_valid_values" CHECK (
    jsonb_typeof("value") IN ('string', 'number', 'boolean', 'null')
  );

ALTER TABLE "ConsentDefinition"
  ADD CONSTRAINT "ConsentDefinition_valid_values" CHECK (
    length(btrim("slug")) > 0
    AND length(btrim("version")) > 0
    AND jsonb_typeof("title") = 'object'
    AND jsonb_typeof("body") = 'object'
  );

ALTER TABLE "CustomerConsent"
  ADD CONSTRAINT "CustomerConsent_valid_values" CHECK (
    length(btrim("version")) > 0
    AND length(btrim("source")) > 0
    AND jsonb_typeof("evidence") = 'object'
    AND ("withdrawnAt" IS NULL OR "acceptedAt" IS NULL OR "withdrawnAt" >= "acceptedAt")
  );

ALTER TABLE "BookingBeneficiary"
  ADD CONSTRAINT "BookingBeneficiary_valid_values" CHECK (
    length(btrim("firstName")) > 0
    AND length(btrim("lastName")) > 0
    AND ("email" IS NULL OR (length(btrim("email")) > 0 AND position('@' in "email") > 1))
    AND ("phone" IS NULL OR length(btrim("phone")) > 0)
    AND ("accessTokenHash" IS NULL OR "accessExpiresAt" IS NOT NULL)
  );

ALTER TABLE "CustomerContactVerification"
  ADD CONSTRAINT "CustomerContactVerification_valid_values" CHECK (
    "attempts" >= 0
    AND "maxAttempts" > 0
    AND ("codeHash" IS NULL OR length(btrim("codeHash")) > 0)
    AND ("tokenHash" IS NULL OR length(btrim("tokenHash")) > 0)
    AND ("codeHash" IS NOT NULL OR "tokenHash" IS NOT NULL)
  );

ALTER TABLE "PrivacyRequest"
  ADD CONSTRAINT "PrivacyRequest_valid_values" CHECK (
    length(btrim("reason")) > 0
    AND jsonb_typeof("metadata") = 'object'
    AND (
      NOT "legalHold"
      OR ("legalHoldReason" IS NOT NULL AND length(btrim("legalHoldReason")) > 0)
    )
  );

ALTER TABLE "PrivacyRequestEvent"
  ADD CONSTRAINT "PrivacyRequestEvent_valid_values" CHECK (
    length(btrim("type")) > 0
    AND jsonb_typeof("metadata") = 'object'
  );

ALTER TABLE "AnonymizationRecord"
  ADD CONSTRAINT "AnonymizationRecord_valid_values" CHECK (
    jsonb_typeof("scope") = 'object'
    AND jsonb_typeof("fields") = 'array'
  );

ALTER TABLE "RetentionPolicy"
  ADD CONSTRAINT "RetentionPolicy_valid_values" CHECK (
    length(btrim("name")) > 0
    AND length(btrim("scope")) > 0
    AND "retentionDays" > 0
    AND length(btrim("action")) > 0
  );

ALTER TABLE "RetentionRun"
  ADD CONSTRAINT "RetentionRun_valid_values" CHECK (
    length(btrim("mode")) > 0
    AND jsonb_typeof("counts") = 'object'
    AND jsonb_typeof("report") = 'object'
  );

ALTER TABLE "NotificationTemplate"
  ADD CONSTRAINT "NotificationTemplate_valid_values" CHECK (
    length(btrim("key")) > 0
    AND length(btrim("locale")) > 0
    AND "version" >= 1
  );

ALTER TABLE "NotificationTemplateVersion"
  ADD CONSTRAINT "NotificationTemplateVersion_valid_values" CHECK (
    length(btrim("templateKey")) > 0
    AND length(btrim("locale")) > 0
    AND "version" >= 1
  );

ALTER TABLE "NotificationReminderRule"
  ADD CONSTRAINT "NotificationReminderRule_valid_values" CHECK (
    "offsetMinutes" > 0
    AND (
      ("scope" = 'business' AND "serviceId" IS NULL)
      OR ("scope" = 'service' AND "serviceId" IS NOT NULL)
    )
  );

ALTER TABLE "NotificationPreference"
  ADD CONSTRAINT "NotificationPreference_valid_values" CHECK (
    ("customerId" IS NOT NULL AND "userId" IS NULL)
    OR ("customerId" IS NULL AND "userId" IS NOT NULL)
  );

ALTER TABLE "InternalNotification"
  ADD CONSTRAINT "InternalNotification_valid_values" CHECK (
    length(btrim("kind")) > 0
    AND length(btrim("title")) > 0
    AND jsonb_typeof("metadata") = 'object'
  );

ALTER TABLE "CsvImportJob"
  ADD CONSTRAINT "CsvImportJob_valid_values" CHECK (
    length(btrim("kind")) > 0
    AND length(btrim("filename")) > 0
    AND length(btrim("fileHash")) > 0
    AND "fileSize" >= 0
    AND "rowCount" >= 0
    AND length(btrim("mode")) > 0
    AND length(btrim("status")) > 0
    AND jsonb_typeof("mapping") = 'object'
    AND jsonb_typeof("summary") = 'object'
  );

ALTER TABLE "CsvImportRow"
  ADD CONSTRAINT "CsvImportRow_valid_values" CHECK (
    "rowNumber" >= 1
    AND length(btrim("rowHash")) > 0
    AND length(btrim("status")) > 0
    AND jsonb_typeof("errorCodes") = 'array'
  );

ALTER TABLE "CsvExportToken"
  ADD CONSTRAINT "CsvExportToken_valid_values" CHECK (
    length(btrim("tokenHash")) > 0
    AND length(btrim("actorUserId")) > 0
    AND length(btrim("kind")) > 0
    AND jsonb_typeof("columns") = 'array'
    AND jsonb_typeof("filters") = 'object'
  );

-- Exclusiones GiST parciales para ocupación exclusiva (solo asignaciones no liberadas).
ALTER TABLE "StaffAllocation"
  ADD CONSTRAINT "StaffAllocation_staff_no_overlap"
  EXCLUDE USING gist (
    "staffId" WITH =,
    tstzrange("occupiedFrom", "occupiedUntil", '[)') WITH &&
  ) WHERE ("releasedAt" IS NULL);

ALTER TABLE "ResourceExclusiveAllocation"
  ADD CONSTRAINT "ResourceExclusiveAllocation_resource_no_overlap"
  EXCLUDE USING gist (
    "resourceId" WITH =,
    tstzrange("occupiedFrom", "occupiedUntil", '[)') WITH &&
  ) WHERE ("releasedAt" IS NULL);

-- Auditoría append-only: únicos triggers/funciones legítimos.
CREATE OR REPLACE FUNCTION guard_audit_event_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'AuditEvent es append-only: no se permite eliminar eventos de auditoría.'
      USING ERRCODE = 'P0001';
  END IF;

  IF current_setting('booking.audit_redaction', true) = 'on' THEN
    IF NEW."id" IS NOT DISTINCT FROM OLD."id"
      AND NEW."eventType" IS NOT DISTINCT FROM OLD."eventType"
      AND NEW."entityType" IS NOT DISTINCT FROM OLD."entityType"
      AND NEW."entityId" IS NOT DISTINCT FROM OLD."entityId"
      AND NEW."bookingId" IS NOT DISTINCT FROM OLD."bookingId"
      AND NEW."actorType" IS NOT DISTINCT FROM OLD."actorType"
      AND NEW."actorUserId" IS NOT DISTINCT FROM OLD."actorUserId"
      AND NEW."actorStaffId" IS NOT DISTINCT FROM OLD."actorStaffId"
      AND NEW."actorRole" IS NOT DISTINCT FROM OLD."actorRole"
      AND NEW."requestId" IS NOT DISTINCT FROM OLD."requestId"
      AND NEW."channel" IS NOT DISTINCT FROM OLD."channel"
      AND NEW."customerVisible" IS NOT DISTINCT FROM OLD."customerVisible"
      AND NEW."createdAt" IS NOT DISTINCT FROM OLD."createdAt"
    THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'La redacción solo puede modificar oldValues, newValues, reason, redactedAt y redactionCount.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NEW."bookingId" IS NULL AND OLD."bookingId" IS NOT NULL
    AND NEW."id" IS NOT DISTINCT FROM OLD."id"
    AND NEW."eventType" IS NOT DISTINCT FROM OLD."eventType"
    AND NEW."entityType" IS NOT DISTINCT FROM OLD."entityType"
    AND NEW."entityId" IS NOT DISTINCT FROM OLD."entityId"
    AND NEW."actorType" IS NOT DISTINCT FROM OLD."actorType"
    AND NEW."actorUserId" IS NOT DISTINCT FROM OLD."actorUserId"
    AND NEW."actorStaffId" IS NOT DISTINCT FROM OLD."actorStaffId"
    AND NEW."actorRole" IS NOT DISTINCT FROM OLD."actorRole"
    AND NEW."requestId" IS NOT DISTINCT FROM OLD."requestId"
    AND NEW."channel" IS NOT DISTINCT FROM OLD."channel"
    AND NEW."customerVisible" IS NOT DISTINCT FROM OLD."customerVisible"
    AND NEW."createdAt" IS NOT DISTINCT FROM OLD."createdAt"
    AND NEW."oldValues" IS NOT DISTINCT FROM OLD."oldValues"
    AND NEW."newValues" IS NOT DISTINCT FROM OLD."newValues"
    AND NEW."reason" IS NOT DISTINCT FROM OLD."reason"
    AND NEW."redactedAt" IS NOT DISTINCT FROM OLD."redactedAt"
    AND NEW."redactionCount" IS NOT DISTINCT FROM OLD."redactionCount"
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'AuditEvent es append-only: usa el procedimiento de redacción autorizado.'
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "audit_event_immutable_update" ON "AuditEvent";
CREATE TRIGGER "audit_event_immutable_update"
BEFORE UPDATE ON "AuditEvent"
FOR EACH ROW EXECUTE FUNCTION guard_audit_event_mutation();

DROP TRIGGER IF EXISTS "audit_event_immutable_delete" ON "AuditEvent";
CREATE TRIGGER "audit_event_immutable_delete"
BEFORE DELETE ON "AuditEvent"
FOR EACH ROW EXECUTE FUNCTION guard_audit_event_mutation();

CREATE OR REPLACE FUNCTION guard_audit_redaction_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditRedaction es append-only: no se permite modificar ni eliminar.'
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "audit_redaction_immutable" ON "AuditRedaction";
CREATE TRIGGER "audit_redaction_immutable"
BEFORE UPDATE OR DELETE ON "AuditRedaction"
FOR EACH ROW EXECUTE FUNCTION guard_audit_redaction_mutation();

-- Semillas RBAC integradas: roles integrados y catálogo efectivo de permisos.
INSERT INTO "Role" ("key", "name", "description", "builtIn", "createdAt", "updatedAt") VALUES
  ('owner', 'Administrador', NULL, true, NOW(), NOW()),
  ('receptionist', 'Recepción', NULL, true, NOW(), NOW()),
  ('staff', 'Profesional', NULL, true, NOW(), NOW()),
  ('customer', 'Cliente', NULL, true, NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES
  ('owner', 'audit.redact', NOW()),
  ('owner', 'audit.view', NOW()),
  ('owner', 'availability.manage', NOW()),
  ('owner', 'availability.view', NOW()),
  ('owner', 'booking.change_status', NOW()),
  ('owner', 'booking.correct_status', NOW()),
  ('owner', 'booking.create', NOW()),
  ('owner', 'booking.edit_notes', NOW()),
  ('owner', 'booking.manage', NOW()),
  ('owner', 'booking.reschedule', NOW()),
  ('owner', 'booking.view', NOW()),
  ('owner', 'booking.view_all', NOW()),
  ('owner', 'booking.view_notes', NOW()),
  ('owner', 'booking.view_others', NOW()),
  ('owner', 'calendar.manage', NOW()),
  ('owner', 'calendar.view', NOW()),
  ('owner', 'calendar.view_others', NOW()),
  ('owner', 'customer.block_online', NOW()),
  ('owner', 'customer.create', NOW()),
  ('owner', 'customer.edit', NOW()),
  ('owner', 'customer.edit_contact', NOW()),
  ('owner', 'customer.edit_custom_fields', NOW()),
  ('owner', 'customer.edit_notes', NOW()),
  ('owner', 'customer.export', NOW()),
  ('owner', 'customer.import', NOW()),
  ('owner', 'customer.manage_accounts', NOW()),
  ('owner', 'customer.manage_custom_fields', NOW()),
  ('owner', 'customer.merge', NOW()),
  ('owner', 'customer.review_claim', NOW()),
  ('owner', 'customer.view', NOW()),
  ('owner', 'customer.view_contact', NOW()),
  ('owner', 'customer.view_history', NOW()),
  ('owner', 'customer.view_notes', NOW()),
  ('owner', 'media.manage', NOW()),
  ('owner', 'notification.manage', NOW()),
  ('owner', 'notification.resend', NOW()),
  ('owner', 'notification.view', NOW()),
  ('owner', 'panel.access', NOW()),
  ('owner', 'privacy.execute', NOW()),
  ('owner', 'privacy.retention', NOW()),
  ('owner', 'privacy.review', NOW()),
  ('owner', 'privacy.view', NOW()),
  ('owner', 'rbac.manage', NOW()),
  ('owner', 'report.export', NOW()),
  ('owner', 'report.financial', NOW()),
  ('owner', 'report.view', NOW()),
  ('owner', 'security.manage_sessions', NOW()),
  ('owner', 'security.view', NOW()),
  ('owner', 'service.manage', NOW()),
  ('owner', 'service.view', NOW()),
  ('owner', 'settings.manage', NOW()),
  ('owner', 'staff.manage', NOW()),
  ('owner', 'staff.view', NOW()),
  ('owner', 'staff.view_contact', NOW()),
  ('owner', 'staff.view_others', NOW()),
  ('receptionist', 'availability.manage', NOW()),
  ('receptionist', 'availability.view', NOW()),
  ('receptionist', 'booking.change_status', NOW()),
  ('receptionist', 'booking.create', NOW()),
  ('receptionist', 'booking.edit_notes', NOW()),
  ('receptionist', 'booking.manage', NOW()),
  ('receptionist', 'booking.reschedule', NOW()),
  ('receptionist', 'booking.view', NOW()),
  ('receptionist', 'booking.view_all', NOW()),
  ('receptionist', 'booking.view_notes', NOW()),
  ('receptionist', 'calendar.manage', NOW()),
  ('receptionist', 'calendar.view', NOW()),
  ('receptionist', 'calendar.view_others', NOW()),
  ('receptionist', 'customer.block_online', NOW()),
  ('receptionist', 'customer.create', NOW()),
  ('receptionist', 'customer.edit', NOW()),
  ('receptionist', 'customer.edit_contact', NOW()),
  ('receptionist', 'customer.edit_custom_fields', NOW()),
  ('receptionist', 'customer.edit_notes', NOW()),
  ('receptionist', 'customer.export', NOW()),
  ('receptionist', 'customer.import', NOW()),
  ('receptionist', 'customer.manage_accounts', NOW()),
  ('receptionist', 'customer.merge', NOW()),
  ('receptionist', 'customer.review_claim', NOW()),
  ('receptionist', 'customer.view', NOW()),
  ('receptionist', 'customer.view_contact', NOW()),
  ('receptionist', 'customer.view_history', NOW()),
  ('receptionist', 'customer.view_notes', NOW()),
  ('receptionist', 'notification.resend', NOW()),
  ('receptionist', 'notification.view', NOW()),
  ('receptionist', 'panel.access', NOW()),
  ('receptionist', 'report.export', NOW()),
  ('receptionist', 'report.view', NOW()),
  ('receptionist', 'service.view', NOW()),
  ('receptionist', 'staff.view', NOW()),
  ('receptionist', 'staff.view_contact', NOW()),
  ('receptionist', 'staff.view_others', NOW()),
  ('staff', 'availability.view', NOW()),
  ('staff', 'booking.change_status', NOW()),
  ('staff', 'booking.reschedule', NOW()),
  ('staff', 'booking.view', NOW()),
  ('staff', 'booking.view_notes', NOW()),
  ('staff', 'calendar.view', NOW()),
  ('staff', 'panel.access', NOW()),
  ('staff', 'report.view', NOW()),
  ('staff', 'service.view', NOW()),
  ('staff', 'staff.view', NOW()),
  ('staff', 'staff.view_contact', NOW())
ON CONFLICT ("roleKey", "permission") DO NOTHING;
