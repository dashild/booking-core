import { NextResponse, type NextRequest } from "next/server";

import { generateSessionIcs } from "../../../../../domain/ics";
import { icsResponse } from "../../../../../lib/ics-response";
import { prisma } from "../../../../../lib/prisma";
import { getCurrentUser } from "../../../../../lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const session = await prisma.groupSession.findUnique({
    where: { id },
    select: {
      id: true,
      staff: { select: { userId: true } },
      enrollments: {
        where: { status: { not: "cancelled" } },
        select: { customer: { select: { userId: true } } },
      },
    },
  });
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sesión no encontrada." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "No autorizado." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  const permissions = new Set(user.permissions);
  let allowed =
    permissions.has("booking.view_all") ||
    permissions.has("booking.view_others") ||
    permissions.has("service.view") ||
    (permissions.has("booking.view") &&
      session.staff?.userId === user.id) ||
    session.enrollments.some(
      (enrollment) => enrollment.customer.userId === user.id,
    );
  if (!allowed && permissions.has("availability.view")) allowed = true;
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: "No autorizado." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const generated = await generateSessionIcs(session.id);
  if (!generated) {
    return NextResponse.json(
      { ok: false, error: "Sesión no encontrada." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return icsResponse(generated.ics, generated.filename);
}
