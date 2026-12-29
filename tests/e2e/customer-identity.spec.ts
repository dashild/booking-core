import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { createCustomerInPanel } from "./helpers/panel-actions";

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

async function createCustomer(
  page: Page,
  input: { firstName: string; email: string; phone: string },
) {
  await createCustomerInPanel(page, {
    firstName: input.firstName,
    lastName: "Soporte",
    phone: input.phone,
    email: input.email,
  });
}

async function openRowAction(page: Page, rowText: string, actionLabel: string) {
  const card = page.locator('[data-slot="resource-card"]').filter({ hasText: rowText }).first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Acciones" }).click();
  await page.getByRole("menuitem", { name: actionLabel, exact: true }).click();
}

test("Soporte: el panel fusiona dos fichas con motivo y audita la operación", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Falta DATABASE_URL para el E2E de fusión.");
  const ownerEmail = process.env.E2E_OWNER_EMAIL;
  if (!ownerEmail) throw new Error("Falta E2E_OWNER_EMAIL.");

  const suffix = randomUUID().slice(0, 8);
  const sourceName = `Origen ${suffix}`;
  const targetName = `Destino ${suffix}`;
  const sourceEmail = `origen-${suffix}@example.test`;
  const targetEmail = `destino-${suffix}@example.test`;
  const sourcePhone = `+3463${Math.floor(1000000 + Math.random() * 8999999)}`;
  const targetPhone = `+3464${Math.floor(1000000 + Math.random() * 8999999)}`;

  await signInOwner(page);
  await createCustomer(page, {
    firstName: sourceName,
    email: sourceEmail,
    phone: sourcePhone,
  });
  await createCustomer(page, {
    firstName: targetName,
    email: targetEmail,
    phone: targetPhone,
  });

  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  let sourceId = "";
  let targetId = "";
  try {
    const rows = await db.query<{ id: string; first_name: string }>(
      `SELECT c."id", c."firstName" AS first_name
         FROM "Customer" c
         JOIN "CustomerContact" cc ON cc."customerId" = c."id"
        WHERE cc."type" = 'email' AND cc."value" IN ($1, $2)`,
      [sourceEmail, targetEmail],
    );
    const source = rows.rows.find(
      (row: { id: string; first_name: string }) => row.first_name === sourceName,
    );
    const target = rows.rows.find(
      (row: { id: string; first_name: string }) => row.first_name === targetName,
    );
    expect(source).toBeTruthy();
    expect(target).toBeTruthy();
    sourceId = source!.id;
    targetId = target!.id;

    await page.goto(
      `/dashboard/customers?q=${encodeURIComponent(sourceName)}`,
    );
    await openRowAction(page, sourceName, "Fusionar en otra ficha");
    await page.getByLabel("ID de la ficha destino", { exact: true }).fill(target!.id);
    await page.getByLabel("Motivo de la fusión", { exact: true }).fill("Ficha duplicada");
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(page.getByRole("alertdialog")).toBeHidden({ timeout: 20_000 });

    await expect
      .poll(async () => {
        const result = await db.query<{ merged_into: string | null }>(
          'SELECT "mergedIntoId" AS merged_into FROM "Customer" WHERE "id" = $1',
          [source!.id],
        );
        return result.rows[0]?.merged_into ?? null;
      })
      .toBe(target!.id);

    const merge = await db.query<{
      reason: string;
      actor_email: string;
      source_id: string;
      target_id: string;
    }>(
      `SELECT m."reason", u."email" AS actor_email,
              m."sourceCustomerId" AS source_id, m."targetCustomerId" AS target_id
       FROM "CustomerMerge" m
       LEFT JOIN "User" u ON u."id" = m."actorUserId"
       WHERE m."sourceCustomerId" = $1`,
      [source!.id],
    );
    expect(merge.rows).toHaveLength(1);
    expect(merge.rows[0].reason).toBe("Ficha duplicada");
    expect(merge.rows[0].actor_email).toBe(ownerEmail);
    expect(merge.rows[0].target_id).toBe(target!.id);

    const sourceRow = await db.query<{ active: boolean; merged_into: string | null }>(
      'SELECT "active", "mergedIntoId" AS merged_into FROM "Customer" WHERE "id" = $1',
      [source!.id],
    );
    expect(sourceRow.rows[0].active).toBe(false);
    expect(sourceRow.rows[0].merged_into).toBe(target!.id);
  } finally {
    const ids = [sourceId, targetId].filter(Boolean);
    if (ids.length > 0) {
      await db.query(
        'DELETE FROM "CustomerAccountLink" WHERE "customerId" = ANY($1::text[])',
        [ids],
      );
      await db.query(
        'DELETE FROM "CustomerIdentityVerification" WHERE "customerId" = ANY($1::text[])',
        [ids],
      );
      await db.query(
        'DELETE FROM "CustomerMerge" WHERE "sourceCustomerId" = ANY($1::text[]) OR "targetCustomerId" = ANY($1::text[])',
        [ids],
      );
      await db.query(
        'UPDATE "Customer" SET "mergedIntoId" = NULL WHERE "id" = ANY($1::text[]) OR "mergedIntoId" = ANY($1::text[])',
        [ids],
      );
      await db.query(
        'DELETE FROM "CustomerBlockEvent" WHERE "customerId" = ANY($1::text[])',
        [ids],
      );
      await db.query('DELETE FROM "Customer" WHERE "id" = ANY($1::text[])', [
        ids,
      ]);
    } else {
      await db.query(
        `DELETE FROM "Customer"
          WHERE "id" IN (
            SELECT "customerId" FROM "CustomerContact"
             WHERE "type" = 'email' AND "value" IN ($1, $2)
          )`,
        [sourceEmail, targetEmail],
      );
    }
    await db.end();
  }
});
