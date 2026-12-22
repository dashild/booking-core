import { NextResponse } from "next/server";

import { prisma } from "../../../lib/prisma";

const ID_PATTERN = /^[A-Za-z0-9]+$/;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!ID_PATTERN.test(id) || id.length > 64) {
    return new NextResponse("No encontrado", { status: 404 });
  }
  const asset = await prisma.mediaAsset.findUnique({
    where: { id },
    select: { data: true, mimeType: true, size: true },
  });
  if (!asset) {
    return new NextResponse("No encontrado", { status: 404 });
  }
  return new NextResponse(new Uint8Array(asset.data), {
    status: 200,
    headers: {
      "Content-Type": asset.mimeType,
      "Content-Length": String(asset.size),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
}
