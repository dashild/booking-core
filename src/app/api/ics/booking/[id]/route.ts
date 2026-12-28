import { NextResponse, type NextRequest } from "next/server";

import { hashBookingAccessToken } from "../../../../../domain/guest-access";
import { generateBookingIcs } from "../../../../../domain/ics";
import { icsResponse } from "../../../../../lib/ics-response";
import { prisma } from "../../../../../lib/prisma";
import { getCurrentUser } from "../../../../../lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const icsHeaders = { "Cache-Control": "no-store" };

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const booking = await prisma.booking.findUnique({
    where: { id },
    select: {
      id: true,
      customer: { select: { userId: true } },
      items: {
        select: {
          staff: { select: { userId: true } },
        },
      },
      allocations: {
        where: { releasedAt: null },
        select: {
          staff: { select: { userId: true } },
        },
      },
      envelope: {
        select: {
          staff: { select: { userId: true } },
        },
      },
    },
  });
  if (!booking) {
    return NextResponse.json(
      { ok: false, error: "Reserva no encontrada." },
      { status: 404, headers: icsHeaders },
    );
  }
  const token = request.nextUrl.searchParams.get("token");
  const user = await getCurrentUser();
  let allowed = false;
  if (user) {
    const permissions = new Set(user.permissions);
    if (
      permissions.has("booking.view_all") ||
      permissions.has("booking.view_others")
    ) {
      allowed = true;
    } else if (
      permissions.has("booking.view") &&
      (booking.items.some((item) => item.staff?.userId === user.id) ||
        booking.allocations.some((allocation) => allocation.staff.userId === user.id) ||
        booking.envelope?.staff?.userId === user.id)
    ) {
      allowed = true;
    } else if (booking.customer.userId === user.id) {
      allowed = true;
    }
  }
  if (!allowed && token) {
    const access = await prisma.bookingAccessToken.findFirst({
      where: {
        bookingId: booking.id,
        tokenHash: hashBookingAccessToken(token),
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    allowed = Boolean(access);
  }
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: "No autorizado." },
      { status: user || token ? 403 : 401, headers: icsHeaders },
    );
  }
  const generated = await generateBookingIcs(booking.id, {
    locale: request.nextUrl.searchParams.get("locale"),
  });
  if (!generated) {
    return NextResponse.json(
      { ok: false, error: "Reserva no encontrada." },
      { status: 404, headers: icsHeaders },
    );
  }
  return icsResponse(generated.ics, generated.filename);
}
