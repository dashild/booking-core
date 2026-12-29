import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";
import { hashPassword } from "better-auth/crypto";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";

test("Panel: rol personalizado y excepción deny aplican el mismo RBAC que el dominio", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Falta DATABASE_URL para el E2E de RBAC.");
  const suffix = randomUUID().slice(0, 8);
  const roleKey = `e2e_${suffix}`;
  const email = `rbac-${suffix}@example.test`;
  const password = `Rbac-Password-${suffix}-2026`;
  const userId = randomUUID();
  const accountId = randomUUID();

  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Role" ("key", "name", "description", "builtIn", "createdAt", "updatedAt") VALUES ($1, $2, NULL, false, NOW(), NOW())',
      [roleKey, `Rol E2E ${suffix}`],
    );
    for (const permission of ["panel.access", "customer.view"]) {
      await db.query(
        'INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt") VALUES ($1, $2, NOW())',
        [roleKey, permission],
      );
    }
    const passwordHash = await hashPassword(password);
    await db.query(
      'INSERT INTO "User" ("id", "name", "email", "emailVerified", "role", "createdAt", "updatedAt") VALUES ($1, $2, $3, true, $4, NOW(), NOW())',
      [userId, "Usuario RBAC", email, roleKey],
    );
    await db.query(
      `INSERT INTO "Account" ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
       VALUES ($1, $2, 'credential', $3, $4, NOW(), NOW())`,
      [accountId, userId, userId, passwordHash],
    );

    const context = await browser.newContext({
      baseURL: baseUrl,
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    const login = async () => {
      await page.goto("/login");
      await waitForReactHydration(page, "#email");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Contraseña", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Iniciar sesión" }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
    };

    try {
      await login();
      const sidebar = page.locator('[data-slot="sidebar-content"]');
      await expect(sidebar).toContainText("Clientes");
      await expect(sidebar).not.toContainText("Reservas");
      await expect(sidebar).not.toContainText("Configuración");

      await page.goto("/dashboard/customers");
      await expect(page.getByRole("link", { name: "Clientes" }).first()).toBeVisible();
      // Campos de contacto/notas ocultos y sin permiso de creación.
      await expect(page.getByText("Correo", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("link", { name: /Nuevo cliente/i })).toHaveCount(0);

      const settings = await page.goto("/dashboard/settings");
      expect(settings?.status()).toBe(404);
      const calendar = await page.goto("/dashboard/calendar");
      expect(calendar?.status()).toBe(404);
      const audit = await page.goto("/dashboard/audit");
      expect(audit?.status()).toBe(404);

      // Excepción individual deny: pierde customer.view y el recurso desaparece.
      await db.query(
        'INSERT INTO "UserPermission" ("userId", "permission", "effect", "reason", "createdAt", "updatedAt") VALUES ($1, $2, \'deny\', $3, NOW(), NOW())',
        [userId, "customer.view", "Prueba E2E"],
      );
      await page.goto("/dashboard");
      await page.reload();
      await expect(sidebar).not.toContainText("Clientes");
      const deniedResource = await page.goto("/dashboard/customers");
      expect(deniedResource?.status()).toBe(404);
    } finally {
      await context.close();
    }
  } finally {
    await db.query('DELETE FROM "UserPermission" WHERE "userId" = $1', [userId]);
    await db.query('DELETE FROM "Session" WHERE "userId" = $1', [userId]);
    await db.query('DELETE FROM "Account" WHERE "userId" = $1', [userId]);
    await db.query('DELETE FROM "User" WHERE "id" = $1', [userId]);
    await db.query('DELETE FROM "RolePermission" WHERE "roleKey" = $1', [roleKey]);
    await db.query('DELETE FROM "Role" WHERE "key" = $1', [roleKey]);
    await db.end();
  }
});
