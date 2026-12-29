import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

async function signInOwner(page: Page) {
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

test("Panel: dashboard limpio, grupos del sidebar, Mi cuenta y reservas", async ({ page }) => {
  await signInOwner(page);
  await page.setViewportSize({ width: 1280, height: 900 });

  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.getByText("Los widgets y recursos que declares en panel.ts")).toHaveCount(0);
  await expect(page.getByText(/Modelo\s+(Service|Booking|Customer|Staff|NotificationMessage)/)).toHaveCount(0);

  const sidebar = (await page.locator('[data-slot="sidebar-content"]').innerText()).replace(/\s+/g, " ");
  const ordered = [
    "Panel",
    "Dashboard",
    "Calendario",
    "Operaciones",
    "Clientes",
    "Reservas",
    "Negocio",
    "Personal",
    "Servicios",
    "Notificaciones",
    "Configuración",
  ];
  let previous = -1;
  for (const label of ordered) {
    const index = sidebar.indexOf(label, previous + 1);
    expect(index, `El sidebar debe respetar el orden en «${label}»`).toBeGreaterThan(previous);
    previous = index;
  }

  const quickAction = page
    .getByRole("navigation", { name: "Acciones rápidas" })
    .getByRole("link", { name: "Nueva reserva" });
  await expect(quickAction).toHaveClass(/bg-background/);
  await expect(quickAction).toHaveClass(/text-foreground/);

  await page.locator('[data-slot="sidebar-footer"] button').click();
  await page.getByRole("menuitem", { name: "Mi cuenta" }).click();
  await expect(page).toHaveURL(/\/dashboard\/cuenta$/);
  await expect(page.getByRole("heading", { name: "Mi cuenta", exact: true })).toBeVisible();
  await expect(page.getByText("Administrador").first()).toBeVisible();

  await page.goto("/dashboard/bookings");
  await expect(page.getByRole("link", { name: "Nueva reserva" })).toHaveAttribute(
    "href",
    "/dashboard/calendar?new=1",
  );
  const commercialStatusOptions = await page
    .locator('select[name="commercialStatus"] option')
    .allInnerTexts();
  expect(commercialStatusOptions).toEqual(
    expect.arrayContaining(["Pendiente", "Confirmada", "Cancelada", "Caducada"]),
  );
  const fulfillmentStatusOptions = await page
    .locator('select[name="fulfillmentStatus"] option')
    .allInnerTexts();
  expect(fulfillmentStatusOptions).toEqual(
    expect.arrayContaining([
      "Programada",
      "En curso",
      "Completada",
      "No presentada",
      "Interrumpida",
      "Cancelada",
    ]),
  );
  const sourceOptions = await page.locator('select[name="source"] option').allInnerTexts();
  expect(sourceOptions).toEqual(expect.arrayContaining(["Online", "Panel", "Presencial"]));
});

test("Personal: foto subida y rol de administrador para un miembro del equipo", async ({ page, request }) => {
  test.setTimeout(120_000);
  await signInOwner(page);
  const suffix = randomUUID().slice(0, 8);
  const firstName = `Equipo UI ${suffix}`;
  const email = `equipo-ui-${suffix}@example.test`;
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );

  await page.goto("/dashboard/staff/create");
  await page.getByLabel("Nombre", { exact: true }).fill(firstName);
  await page.getByLabel("Apellidos", { exact: true }).fill("Staff");
  await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
  await page.getByLabel("Color del calendario", { exact: true }).fill("#abc");
  await page.getByLabel("Acceso al panel", { exact: true }).selectOption("staff");
  await page.locator('input[type="file"]').setInputFiles({
    name: "foto.png",
    mimeType: "image/png",
    buffer: pixel,
  });
  await expect(page.getByText("Imagen subida a la biblioteca del negocio.")).toBeVisible();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/staff(?:\?flash=saved)?$/);

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  let staffId = "";
  let photoUrl = "";
  try {
    const row = await db.query(
      `SELECT s.id, s."photoUrl", s."panelRole"::text AS "panelRole", s.color, u.role::text AS "userRole"
         FROM "Staff" s JOIN "User" u ON u.id = s."userId"
        WHERE s.email = $1`,
      [email],
    );
    expect(row.rows).toHaveLength(1);
    staffId = row.rows[0].id as string;
    photoUrl = row.rows[0].photoUrl as string;
    expect(row.rows[0].panelRole).toBe("staff");
    expect(row.rows[0].userRole).toBe("staff");
    expect(row.rows[0].color).toBe("#AABBCC");
    expect(photoUrl).toMatch(/^\/media\//);
    const media = await request.get(photoUrl);
    expect(media.status()).toBe(200);
    expect(media.headers()["content-type"]).toBe("image/png");

    await page.goto(`/dashboard/staff/${staffId}/edit`);
    await page.waitForLoadState("networkidle");
    const roleSelect = page.getByLabel("Acceso al panel", { exact: true });
    await roleSelect.selectOption("owner");
    await expect(roleSelect).toHaveValue("owner");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page).toHaveURL(/\/dashboard\/staff(?:\?flash=saved)?$/);

    await expect
      .poll(async () => {
        const result = await db.query(
          `SELECT u.role::text AS "userRole", s."panelRole"::text AS "panelRole"
             FROM "Staff" s JOIN "User" u ON u.id = s."userId"
            WHERE s.id = $1`,
          [staffId],
        );
        return result.rows[0];
      })
      .toEqual({ userRole: "owner", panelRole: "owner" });
  } finally {
    await db.end();
  }
});
