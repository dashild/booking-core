import {
  deriveBookingDisplayStatus,
  type BookingDisplayStatus,
} from "../../domain/booking-status-view";

export interface CustomerBookingCardItem {
  id: string;
  serviceName: string;
  staffName: string | null;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  priceCents: number;
  currency: string;
  resourceNames: string[];
}

export interface CustomerBookingCardData {
  id: string;
  reference: string;
  status: BookingDisplayStatus;
  startsAt: Date;
  endsAt: Date;
  priceCents: number;
  currency: string;
  items: CustomerBookingCardItem[];
}

export interface BookingCardSourceItem {
  id: string;
  order?: number;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  priceCents: number;
  currency: string;
  serviceNameSnapshot: string;
  staffNameSnapshot: string | null;
  fulfillment?: string;
  service?: { name: string } | null;
  staff?: { firstName: string; lastName: string } | null;
  resourceExclusiveAllocations?: Array<{
    releasedAt?: Date | null;
    resource?: { name: string; visibleToCustomer?: boolean | null } | null;
  }>;
  resourceSharedUsages?: Array<{
    releasedAt?: Date | null;
    resource?: { name: string; visibleToCustomer?: boolean | null } | null;
  }>;
}

export interface BookingCardSource {
  id: string;
  reference: string;
  commercialStatus: Parameters<typeof deriveBookingDisplayStatus>[0]["commercialStatus"];
  fulfillmentStatus: Parameters<typeof deriveBookingDisplayStatus>[0]["fulfillmentStatus"];
  priceCents: number;
  currency?: string | null;
  envelope?: { envelopeFrom: Date; envelopeUntil: Date } | null;
  items: BookingCardSourceItem[];
}

function itemResourceNames(item: BookingCardSourceItem): string[] {
  const names = new Set<string>();
  for (const allocation of [
    ...(item.resourceExclusiveAllocations ?? []),
    ...(item.resourceSharedUsages ?? []),
  ]) {
    if (allocation.releasedAt) continue;
    const resource = allocation.resource;
    if (resource?.visibleToCustomer && resource.name?.trim()) {
      names.add(resource.name.trim());
    }
  }
  return [...names].sort((left, right) => left.localeCompare(right));
}

function itemStaffName(item: BookingCardSourceItem): string | null {
  const snapshot = item.staffNameSnapshot?.trim();
  if (snapshot) return snapshot;
  if (item.staff) {
    const name = `${item.staff.firstName} ${item.staff.lastName}`.trim();
    if (name) return name;
  }
  return null;
}

/**
 * Proyección de presentación: deriva el estado visual y toma fecha, hora,
 * duración, precio, servicio y profesional de los items activos (con
 * `envelope` como respaldo si no hubiera items). No modifica reglas de dominio.
 */
export function mapBookingCardData(
  source: BookingCardSource,
  fallbackCurrency = "EUR",
): CustomerBookingCardData {
  const status = deriveBookingDisplayStatus({
    commercialStatus: source.commercialStatus,
    fulfillmentStatus: source.fulfillmentStatus,
  });
  const sorted = [...source.items].sort(
    (left, right) => (left.order ?? 0) - (right.order ?? 0),
  );
  const nonCancelled = sorted.filter((item) => item.fulfillment !== "cancelled");
  const visibleItems = nonCancelled.length > 0 ? nonCancelled : sorted;
  const currency = source.currency?.trim() || fallbackCurrency;

  const items: CustomerBookingCardItem[] = visibleItems.map((item) => ({
    id: item.id,
    serviceName:
      item.serviceNameSnapshot?.trim() || item.service?.name?.trim() || "—",
    staffName: itemStaffName(item),
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    durationMinutes: item.durationMinutes,
    priceCents: item.priceCents,
    currency: item.currency?.trim() || currency,
    resourceNames: itemResourceNames(item),
  }));

  const startsAt =
    items.length > 0
      ? new Date(Math.min(...items.map((item) => item.startsAt.getTime())))
      : (source.envelope?.envelopeFrom ?? new Date(0));
  const endsAt =
    items.length > 0
      ? new Date(Math.max(...items.map((item) => item.endsAt.getTime())))
      : (source.envelope?.envelopeUntil ?? startsAt);

  return {
    id: source.id,
    reference: source.reference,
    status,
    startsAt,
    endsAt,
    priceCents: source.priceCents,
    currency,
    items,
  };
}
