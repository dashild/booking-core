import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";

async function signIn(page: Page) {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.goto("/login");
  await waitForReactHydration(page, "#email");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("Configuración: guarda datos, etiquetas, valida reservas y gestiona franjas", async ({ page }) => {
  await signIn(page);
  const businessName = `Negocio ${randomUUID().slice(0, 8)}`;

  await page.goto("/dashboard/settings?tab=general");
  await expect(page.getByRole("combobox", { name: "País", exact: true })).toContainText("España");
  await expect(page.getByRole("combobox", { name: "Zona horaria", exact: true })).toContainText(/Europe\/Madrid/);
  await expect(page.getByRole("combobox", { name: "Idioma", exact: true })).toContainText(/español/i);
  await expect(page.getByRole("combobox", { name: "Moneda (ISO)", exact: true })).toContainText(/Euro/i);
  await expect(page.getByRole("combobox", { name: "Prefijo telefónico", exact: true })).toHaveCount(2);
  await page.getByLabel("Nombre comercial", { exact: true }).fill(businessName);
  await page.getByRole("button", { name: "Guardar información general" }).click();
  await expect(page).toHaveURL(/tab=general&saved=1/);
  await expect(page.getByRole("status").filter({ hasText: "Cambios guardados" })).toBeVisible();

  await page.goto("/dashboard/settings?tab=labels");
  await page.getByLabel("Reserva", { exact: true }).fill("Cita");
  await page.getByRole("button", { name: "Guardar terminología" }).click();
  await expect(page).toHaveURL(/tab=labels&saved=1/);
  await page.reload();
  await expect(page.getByLabel("Reserva", { exact: true })).toHaveValue("Cita");

  await page.goto("/dashboard/settings?tab=booking");
  await page.getByLabel("Permitir reservas online", { exact: true }).check();
  await page.getByLabel("Permitir registro público de clientes", { exact: true }).uncheck();
  await page.getByLabel("Permitir reservas como invitado", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Guardar configuración de reservas" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "activa el registro público" })).toBeVisible();

  await page.getByLabel("Permitir reservas como invitado", { exact: true }).check();
  await page.getByRole("button", { name: "Guardar configuración de reservas" }).click();
  await expect(page).toHaveURL(/tab=booking&saved=1/);

  await page.goto("/dashboard/settings?tab=hours");
  await page.getByRole("combobox", { name: "Día", exact: true }).selectOption("6");
  await page.getByLabel("Apertura", { exact: true }).fill("10:00");
  await page.getByLabel("Cierre", { exact: true }).fill("14:00");
  await page.getByRole("button", { name: "Añadir franja" }).click();
  await expect(page).toHaveURL(/tab=hours&saved=1/);
  await expect(page.getByText(/Sábado · 10:00–14:00/).first()).toBeVisible();

  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});


test("Panel: tema, logo y tipografía se guardan y se aplican", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );

  await page.goto("/dashboard/settings?tab=panel");
  await expect(page.getByRole("radiogroup", { name: "Modo del tema" })).toBeVisible();
  await page.getByRole("radio", { name: "Oscuro", exact: true }).check();
  await page.getByRole("radio", { name: "Esmeralda", exact: true }).check();
  await page.getByRole("radio", { name: "Inter", exact: true }).check();
  await page.locator('input[type="file"]').setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: pixel,
  });
  await expect(page.getByText("Imagen subida a la biblioteca del negocio.")).toBeVisible();
  await page.getByRole("button", { name: "Guardar apariencia del panel" }).click();
  await expect(page).toHaveURL(/tab=panel&saved=1/);
  await expect(page.getByRole("status").filter({ hasText: "Cambios guardados" })).toBeVisible();

  await page.goto("/dashboard", { waitUntil: "networkidle" });
  await expect(page.locator('[data-slot="sidebar-header"] img')).toHaveAttribute("src", /^\/media\//);
  await expect
    .poll(() =>
      page.evaluate(() => ({
        dark: document.documentElement.classList.contains("dark"),
        font: document.documentElement.style.fontFamily,
        panelFont: document.documentElement.dataset.panelFont,
        primary: getComputedStyle(document.documentElement).getPropertyValue("--sidebar-primary").trim(),
      })),
    )
    .toMatchObject({ dark: true, panelFont: "inter" });
  const applied = await page.evaluate(() => ({
    font: document.documentElement.style.fontFamily,
    primary: getComputedStyle(document.documentElement).getPropertyValue("--sidebar-primary").trim(),
  }));
  expect(applied.font).toContain("Inter");
  expect(applied.primary.toLowerCase()).toContain("34d399");

  await page.goto("/dashboard/settings?tab=panel", { waitUntil: "networkidle" });
  await expect(page.getByRole("radio", { name: "Oscuro", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Esmeralda", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Inter", exact: true })).toBeChecked();
});

test("Header: el tema es un dropdown con Sistema, Claro y Oscuro", async ({ page, context }) => {
  await signIn(page);
  await page.setViewportSize({ width: 1280, height: 900 });

  const trigger = page.getByRole("button", { name: /^Cambiar tema: / });
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");

  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu).toContainText("Tema");
  await expect(page.getByRole("menuitem", { name: "Sistema" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Claro" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Oscuro" })).toBeVisible();

  await page.getByRole("menuitem", { name: "Claro", exact: true }).click();
  await expect
    .poll(async () => (await context.cookies()).find((cookie) => cookie.name === "dashild_theme")?.value)
    .toBe("light");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
    .toBe(false);
  await expect(page.getByRole("button", { name: "Cambiar tema: Claro" })).toBeVisible();

  await page.getByRole("button", { name: "Cambiar tema: Claro" }).click();
  await expect(page.getByRole("menuitem", { name: "Claro", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.getByRole("menuitem", { name: "Oscuro", exact: true }).click();
  await expect
    .poll(async () => (await context.cookies()).find((cookie) => cookie.name === "dashild_theme")?.value)
    .toBe("dark");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
    .toBe(true);
  await expect(page.getByRole("button", { name: "Cambiar tema: Oscuro" })).toBeVisible();

  await page.getByRole("button", { name: "Cambiar tema: Oscuro" }).click();
  await page.getByRole("menuitem", { name: "Sistema", exact: true }).click();
  await expect
    .poll(async () => (await context.cookies()).find((cookie) => cookie.name === "dashild_theme")?.value)
    .toBe("system");
  await expect(page.getByRole("button", { name: "Cambiar tema: Sistema" })).toBeVisible();
});
