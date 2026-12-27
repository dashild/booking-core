import type { ReactNode } from "react";

import { PanelFontApplier } from "../../components/dashild/panel-font-applier";
import {
  getPanelFontOption,
  readPanelAppearance,
} from "../../domain/panel-appearance";
import { prisma } from "../../lib/prisma";
import "./panel-a11y.css";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { appearance: true },
  });
  const appearance = readPanelAppearance(settings?.appearance);
  const font = getPanelFontOption(appearance.font);
  return (
    <div
      data-panel-font={font.id}
      data-panel-scope
      style={font.family ? { fontFamily: font.family } : undefined}
    >
      <PanelFontApplier fontId={font.id} family={font.family} />
      {children}
    </div>
  );
}
