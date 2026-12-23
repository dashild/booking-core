"use client";

import { useEffect } from "react";

/** Keeps the selected panel font on the root element so portals inherit it. */
export function PanelFontApplier({
  fontId,
  family,
}: {
  fontId: string;
  family: string | null;
}) {
  useEffect(() => {
    const root = document.documentElement;
    const previousFamily = root.style.fontFamily;
    const previousId = root.dataset.panelFont;
    root.dataset.panelFont = fontId;
    if (family) root.style.fontFamily = family;
    else root.style.removeProperty("font-family");
    return () => {
      if (previousFamily) root.style.fontFamily = previousFamily;
      else root.style.removeProperty("font-family");
      if (previousId) root.dataset.panelFont = previousId;
      else delete root.dataset.panelFont;
    };
  }, [fontId, family]);
  return null;
}
