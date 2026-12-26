import { NextResponse, type NextRequest } from "next/server";

import { generateSeriesIcs } from "../../../../../domain/ics";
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
  const series = await prisma.series.findUnique({
    where: { id },
    select: {
      id: true,
      customer: { select: { userId: true } },
      staff: { select: { userId: true } },
    },
  });
  if (!series) {
    return NextResponse.json(
      { ok: false, error: "Serie no encontrada." },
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
  const allowed =
    permissions.has("booking.view_all") ||
    permissions.has("booking.view_others") ||
    series.customer.userId === user.id ||
    (permissions.has("booking.view") && series.staff?.userId === user.id);
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: "No autorizado." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const generated = await generateSeriesIcs(series.id);
  if (!generated) {
    return NextResponse.json(
      { ok: false, error: "Serie no encontrada." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return icsResponse(generated.ics, generated.filename);
}
