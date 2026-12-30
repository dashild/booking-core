import {
  normalizeCommonField,
  normalizeUrl,
  type CommonFieldType,
} from "@dashild/core";
import { z } from "zod";

export const DAY_NAMES = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
] as const;

const nullableText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullable(),
  );

const textEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((value) => value === "" || z.string().email().safeParse(value).success, "El correo electrónico no es válido.");

function commonText(
  type: CommonFieldType,
  options: { required?: boolean; defaultCountry?: string } = {},
) {
  return z.string().transform((raw, ctx) => {
    const value = raw.trim();
    if (value === "") {
      if (options.required) {
        ctx.addIssue({ code: "custom", message: "Este campo es obligatorio." });
        return z.NEVER;
      }
      return "";
    }
    const result = normalizeCommonField(
      type,
      value,
      options.defaultCountry ? { defaultCountry: options.defaultCountry } : {},
      "es",
    );
    if (!result.ok) {
      ctx.addIssue({
        code: "custom",
        message: result.message ?? "El valor no es válido.",
      });
      return z.NEVER;
    }
    return result.value ?? "";
  });
}

function nullableUrl(max: number) {
  return z.string().transform((raw, ctx) => {
    const value = raw.trim();
    if (value === "") return null;
    if (value.length > max) {
      ctx.addIssue({ code: "custom", message: `Máximo ${max} caracteres.` });
      return z.NEVER;
    }
    const result = normalizeUrl(value, { allowRelative: true }, "es");
    if (!result.ok) {
      ctx.addIssue({
        code: "custom",
        message: result.message ?? "La URL no es válida.",
      });
      return z.NEVER;
    }
    return result.value ?? null;
  });
}

export const generalSettingsSchema = z.object({
  name: z.string().trim().min(1, "El nombre comercial es obligatorio.").max(120),
  legalName: nullableText(160),
  taxId: nullableText(40),
  businessType: z.string().trim().min(1).max(60),
  shortDescription: z.string().trim().max(300),
  longDescription: z.string().trim().max(4000),
  logoUrl: nullableUrl(2048),
  phone: commonText("phone", { defaultCountry: "ES" }),
  whatsapp: commonText("phone", { defaultCountry: "ES" }),
  email: textEmail,
  address: z.string().trim().max(240),
  postalCode: z.string().trim().max(20),
  city: z.string().trim().max(120),
  province: z.string().trim().max(120),
  country: commonText("country", { required: true }),
  timezone: commonText("timezone", { required: true }),
  locale: commonText("locale", { required: true }),
  currency: commonText("currency", { required: true }),
});

export type GeneralSettingsInput = z.infer<typeof generalSettingsSchema>;

export const labelsSchema = z.object({
  staffPlural: z.string().trim().min(1).max(60),
  staffSingular: z.string().trim().min(1).max(60),
  booking: z.string().trim().min(1).max(60),
  customer: z.string().trim().min(1).max(60),
  service: z.string().trim().min(1).max(60),
});

export type BusinessLabels = z.infer<typeof labelsSchema>;

export const DEFAULT_LABELS: BusinessLabels = {
  staffPlural: "Profesionales",
  staffSingular: "Profesional",
  booking: "Reserva",
  customer: "Cliente",
  service: "Servicio",
};

export function readLabels(value: unknown): BusinessLabels {
  const parsed = labelsSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_LABELS;
}

export const PUBLIC_BOOKING_MODES = ["guests", "registered", "both"] as const;
export type PublicBookingMode = (typeof PUBLIC_BOOKING_MODES)[number];

export const bookingSettingsSchema = z.object({
  onlineBooking: z.boolean(),
  allowResourceOnlyPublicBooking: z.boolean().default(false),
  allowGuests: z.boolean(),
  publicRegistration: z.boolean(),
  publicBookingMode: z.enum(PUBLIC_BOOKING_MODES).default("both"),
  allowThirdPartyBookings: z.boolean().default(false),
  allowPublicSeries: z.boolean().default(false),
  autoConfirm: z.boolean(),
  requireGuestVerification: z.boolean(),
  guestVerificationMethod: z.enum(["link", "otp"]),
  allowStaffSelection: z.boolean(),
  allowStaffAssignment: z.boolean(),
  allowStaffOtherAgendas: z.boolean(),
  allowCancellation: z.boolean(),
  allowRescheduling: z.boolean(),
  cancellationMinutes: z.coerce.number().int().min(0).max(525_600),
  reschedulingMinutes: z.coerce.number().int().min(0).max(525_600),
  slotMinutes: z.coerce.number().int().refine((value) => [5, 10, 15, 30].includes(value), "El intervalo debe ser 5, 10, 15 o 30 minutos."),
  minLeadMinutes: z.coerce.number().int().min(0).max(525_600),
  maxLeadDays: z.coerce.number().int().min(1).max(3650),
  gapMinutes: z.coerce.number().int().min(0).max(1440),
  noShowToleranceMinutes: z.coerce.number().int().min(0).max(10080).optional(),
  pendingExpiryMinutes: z.coerce.number().int().min(1).max(10080).optional(),
  confirmationMessage: z.string().trim().max(2000),
});

export type BookingSettingsInput = z.infer<typeof bookingSettingsSchema>;
export type LegacyBookingSettingsInput = Omit<
  BookingSettingsInput,
  "publicBookingMode" | "allowThirdPartyBookings" | "allowResourceOnlyPublicBooking" | "allowPublicSeries"
> &
  Partial<
    Pick<
      BookingSettingsInput,
      "publicBookingMode" | "allowThirdPartyBookings" | "allowResourceOnlyPublicBooking" | "allowPublicSeries"
    >
  >;

export function bookingSettingsError(
  input: LegacyBookingSettingsInput,
  hasOpeningHours: boolean,
): string | null {
  const publicBookingMode = input.publicBookingMode ?? "both";
  if (
    input.onlineBooking &&
    publicBookingMode === "guests" &&
    !input.allowGuests
  ) {
    return "La modalidad solo invitados requiere permitir reservas de invitados para aceptar reservas online.";
  }
  if (publicBookingMode === "guests" && input.publicRegistration) {
    return "La modalidad solo invitados no permite el registro público de clientes.";
  }
  if (
    input.onlineBooking &&
    publicBookingMode !== "registered" &&
    !input.allowGuests &&
    !input.publicRegistration
  ) {
    return "Para aceptar reservas online sin invitados, activa el registro público de clientes.";
  }
  if (
    input.onlineBooking &&
    !input.allowStaffSelection &&
    !input.allowStaffAssignment &&
    input.allowResourceOnlyPublicBooking !== true
  ) {
    return "Activa la selección de profesional, la asignación automática o la reserva solo de recurso para poder reservar.";
  }
  if (input.onlineBooking && !hasOpeningHours) {
    return "Configura al menos una franja de apertura antes de activar las reservas online.";
  }
  return null;
}

export function parseTimeInput(value: unknown, allowEndOfDay = false): number | null {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (match) return Number(match[1]) * 60 + Number(match[2]);
  if (allowEndOfDay && value === "24:00") return 1440;
  return null;
}

export function formatMinute(minute: number): string {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function checkboxValue(formData: FormData, key: string): boolean {
  return formData.get(key) === "on";
}
