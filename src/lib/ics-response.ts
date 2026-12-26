import { NextResponse } from "next/server";

export function icsResponse(ics: string, filename: string): NextResponse {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
