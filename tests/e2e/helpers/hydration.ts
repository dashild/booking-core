import type { Page } from "@playwright/test";

/**
 * Wait until React has hydrated the target element (client props attached).
 *
 * Playwright can interact with server-rendered controls before Next hydration
 * finishes: a click on a submit button or `fill("")` on a textarea (select text
 * + Delete) before hydration either does nothing or loses the selection when
 * React renders the controlled field. Waiting for the specific control to be
 * hydrated avoids fixed sleeps and makes the interaction deterministic.
 */
export async function waitForReactHydration(
  page: Page,
  selector: string,
): Promise<void> {
  await page.waitForFunction((target) => {
    const element = document.querySelector(target);
    return Boolean(
      element &&
        Object.keys(element).some((key) => key.startsWith("__reactProps$")),
    );
  }, selector);
}
