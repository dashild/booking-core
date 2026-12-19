"use client";

import { useEffect } from "react";

/** Ensures the booking summary is visible after a Server Action redirect. */
export function ScrollToTop() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return null;
}
