import { randomBytes, randomUUID, scryptSync } from "node:crypto";

import { expect, type Page, type Route, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";

interface PgResult {
  rows: Array<Record<string, unknown>>;
}

interface PgClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<PgResult>;
}

function suffixOf(): string {
  return randomUUID().slice(0, 8);
}

function uniquePhone(prefix = "+3470"): string {
  return `${prefix}${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
}

function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Better Auth (v1.7) usa scrypt N=16384,r=16,p=1,dkLen=64 con sal aleatoria
 * hexadecimal y formato `${salt}:${hashHex}` (ver @better-auth/utils/password).
 */
function hashBetterAuthPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password.normalize("NFKC"), salt, 64, {
    N: 16384,
    r: 16,
    p: 1,
    maxmem: 128 * 16384 * 16 * 2,
  });
  return `${salt}:${key.toString("hex")}`;
}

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

async function ownerUserId(db: PgClient): Promise<string> {
  const email = process.env.E2E_OWNER_EMAIL;
  if (!email) throw new Error("Falta E2E_OWNER_EMAIL.");
  const result = await db.query('SELECT "id" FROM "User" WHERE "email" = $1', [
    email,
  ]);
  const id = result.rows[0]?.id;
  if (typeof id !== "string") {
    throw new Error("No se encontró el usuario propietario E2E.");
  }
  return id;
}

async function insertCustomerFixture(
  db: PgClient,
  input: {
    id?: string;
    firstName: string;
    lastName: string;
    phone: string;
    email?: string | null;
    userId?: string | null;
  },
): Promise<string> {
  const id = input.id ?? `e2e-h4-cus-${suffixOf()}`;
  await db.query(
    `INSERT INTO "Customer" ("id","firstName","lastName","active","userId","updatedAt")
     VALUES ($1,$2,$3,true,$4,NOW())`,
    [id, input.firstName, input.lastName, input.userId ?? null],
  );
  await db.query(
    `INSERT INTO "CustomerContact" ("id","customerId","type","value","isPrimary","updatedAt")
     VALUES ($1,$2,'phone',$3,true,NOW())`,
    [`${id}-phone`, id, input.phone],
  );
  if (input.email) {
    await db.query(
      `INSERT INTO "CustomerContact" ("id","customerId","type","value","isPrimary","updatedAt")
       VALUES ($1,$2,'email',$3,true,NOW())`,
      [`${id}-email`, id, input.email],
    );
  }
  return id;
}

async function snapshotIds(db: PgClient, table: string): Promise<string[]> {
  const result = await db.query(`SELECT "id" FROM "${table}"`);
  return result.rows
    .map((row) => row.id)
    .filter((id): id is string => typeof id === "string");
}

test.describe("H4 — Seguridad, privacidad, clientes, notificaciones y CSV", () => {
  test("H4 seguridad: sesiones propias sin token, step-up y política MFA", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      await signInOwner(page);
      const owner = await ownerUserId(db);
      const session = await db.query(
        `SELECT "token" FROM "Session" WHERE "userId" = $1 ORDER BY "createdAt" DESC, "id" DESC LIMIT 1`,
        [owner],
      );
      const token = session.rows[0]?.token;
      expect(typeof token).toBe("string");
      expect((token as string).length).toBeGreaterThan(20);

      await page.goto("/dashboard/seguridad");
      await expect(
        page.getByRole("heading", { level: 1, name: "Seguridad" }).first(),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Sesiones activas", exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Sesión actual", { exact: true })).toBeVisible();

      // El token real de sesión (BD) nunca debe aparecer en el HTML servido.
      const html = await page.content();
      expect(html).not.toContain(token as string);

      const stepUp = page
        .locator("section")
        .filter({ hasText: "Confirmar identidad (reautenticación)" })
        .first();
      await expect(stepUp).toBeVisible();
      await expect(
        stepUp.getByLabel("Contraseña actual", { exact: true }),
      ).toBeVisible();
      await expect(
        stepUp.getByRole("button", { name: "Confirmar identidad", exact: true }),
      ).toBeVisible();

      await expect(
        page.getByRole("heading", { name: "Verificación en dos pasos (TOTP)" }),
      ).toBeVisible();
      await expect(page.getByText(/^(Activada|Desactivada)$/).first()).toBeVisible();

      const policySection = page
        .locator("section")
        .filter({ hasText: "Política de seguridad del negocio" })
        .first();
      await expect(policySection).toBeVisible();
      await expect(
        policySection.getByLabel("Exigir verificación en dos pasos al personal", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        policySection.getByLabel("Vigencia de la verificación adicional (min)", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        policySection.getByLabel("Sesiones concurrentes máx.", { exact: true }),
      ).toBeVisible();
      await expect(
        policySection.getByLabel("Duración máxima (días)", { exact: true }),
      ).toBeVisible();
      await expect(
        policySection.getByRole("button", { name: "Guardar política", exact: true }),
      ).toBeVisible();
    } finally {
      await db.end();
    }
  });

  test("H4 privacidad: solicitud, revisión/aprobación, legal hold, retención y export temporal", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const suffix = suffixOf();
    const customerId = `e2e-h4-priv-cus-${suffix}`;
    const reason = `Solicitud privacidad E2E ${suffix}`;
    const policyName = `Retención E2E ${suffix}`;
    const phone = uniquePhone("+3470");
    const exportTokenIdsBefore = await snapshotIds(db, "CsvExportToken").catch(() => []);
    let owner = "";
    try {
      await signInOwner(page);
      owner = await ownerUserId(db);
      await insertCustomerFixture(db, {
        id: customerId,
        firstName: "Privacidad",
        lastName: `E2E ${suffix}`,
        phone,
        email: `priv-${suffix}@example.test`,
      });

      await page.goto("/dashboard/privacidad");
      await expect(page.getByRole("heading", { name: "Privacidad" }).first()).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Solicitudes de privacidad", exact: true }),
      ).toBeVisible();

      const createForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Crear solicitud administrativa", exact: true }) });
      await createForm.getByLabel("Cliente (customerId)", { exact: true }).fill(customerId);
      await createForm.getByRole("combobox", { name: "Tipo de solicitud", exact: true }).selectOption("access");
      await createForm.getByLabel("Motivo", { exact: true }).fill(reason);
      await createForm
        .getByRole("button", { name: "Crear solicitud administrativa", exact: true })
        .click();
      await expect(
        createForm.getByRole("status").filter({ hasText: "Solicitud de privacidad creada." }),
      ).toBeVisible();

      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "status" FROM "PrivacyRequest" WHERE "customerId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
            [customerId, reason],
          );
          return result.rows[0]?.status ?? null;
        })
        .toBe("pending");

      const requestCard = () =>
        page.locator("li").filter({ hasText: reason }).first();
      await expect(requestCard()).toBeVisible();
      await expect(requestCard().getByText("Pendiente", { exact: true }).first()).toBeVisible();

      // Iniciar revisión.
      await requestCard()
        .getByLabel("Nota de inicio de revisión (opcional)", { exact: true })
        .fill("Revisión iniciada E2E");
      await requestCard()
        .getByRole("button", { name: "Iniciar revisión", exact: true })
        .click();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "status" FROM "PrivacyRequest" WHERE "customerId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
            [customerId, reason],
          );
          return result.rows[0]?.status ?? null;
        })
        .toBe("review");
      await expect(
        requestCard().getByText("En revisión", { exact: true }).first(),
      ).toBeVisible();

      // Aprobar.
      await requestCard()
        .getByLabel("Nota de aprobación", { exact: true })
        .fill("Aprobada E2E");
      await requestCard().getByRole("button", { name: "Aprobar", exact: true }).click();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "status" FROM "PrivacyRequest" WHERE "customerId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
            [customerId, reason],
          );
          return result.rows[0]?.status ?? null;
        })
        .toBe("approved");
      await expect(
        requestCard().getByText("Aprobada", { exact: true }).first(),
      ).toBeVisible();

      // Legal hold bloquea la ejecución.
      await requestCard()
        .getByLabel("Activar retención legal (motivo obligatorio)", { exact: true })
        .fill("Conservación legal E2E");
      await requestCard()
        .getByRole("button", { name: "Activar retención legal", exact: true })
        .click();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "legalHold" FROM "PrivacyRequest" WHERE "customerId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
            [customerId, reason],
          );
          return result.rows[0]?.legalHold ?? null;
        })
        .toBe(true);
      await expect(
        requestCard().getByText("Retención legal activa", { exact: true }).first(),
      ).toBeVisible();

      await requestCard()
        .getByRole("button", { name: "Ejecutar solicitud", exact: true })
        .click();
      await expect(
        requestCard().getByRole("alert").filter({ hasText: /retención legal/i }),
      ).toBeVisible();
      const blocked = await db.query(
        'SELECT "status","legalHold" FROM "PrivacyRequest" WHERE "customerId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
        [customerId, reason],
      );
      expect(blocked.rows[0]?.status).toBe("approved");
      expect(blocked.rows[0]?.legalHold).toBe(true);

      // Retirar legal hold.
      await requestCard()
        .getByRole("button", { name: "Retirar retención legal", exact: true })
        .click();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "legalHold" FROM "PrivacyRequest" WHERE "customerId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
            [customerId, reason],
          );
          return result.rows[0]?.legalHold ?? null;
        })
        .toBe(false);
      await expect(
        requestCard().getByText("Retención legal activa", { exact: true }),
      ).toHaveCount(0);

      // Retención: política acotada (3650 días) para dry-run y ejecución sin borrar datos.
      const policyForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Crear política de retención", exact: true }) });
      await policyForm.getByLabel("Nombre", { exact: true }).fill(policyName);
      await policyForm.getByRole("combobox", { name: "Ámbito", exact: true }).selectOption("privacy_request");
      await policyForm.getByLabel("Días de retención", { exact: true }).fill("3650");
      await policyForm.getByRole("combobox", { name: "Estado", exact: true }).selectOption("true");
      await policyForm
        .getByRole("button", { name: "Crear política de retención", exact: true })
        .click();
      await expect(
        policyForm.getByRole("status").filter({ hasText: "Política de retención creada." }),
      ).toBeVisible();

      const policyRow = await db.query(
        'SELECT "id" FROM "RetentionPolicy" WHERE "name" = $1 ORDER BY "createdAt" DESC LIMIT 1',
        [policyName],
      );
      const policyId = policyRow.rows[0]?.id;
      expect(typeof policyId).toBe("string");
      const policyCard = page
        .locator("li")
        .filter({ has: page.locator(`input[name="policyId"][value="${policyId as string}"]`) })
        .first();
      await expect(policyCard).toBeVisible();

      await policyCard.getByRole("button", { name: "Simular (dry-run)", exact: true }).click();
      await expect(
        policyCard.getByRole("status").filter({ hasText: /Simulación completada: \d+ registros coincidirían/ }),
      ).toBeVisible();

      await policyCard
        .getByRole("button", { name: "Ejecutar retención", exact: true })
        .click();
      await expect(
        policyCard.getByRole("status").filter({ hasText: /Retención ejecutada: \d+ registros procesados/ }),
      ).toBeVisible();

      const runs = await db.query(
        'SELECT "mode" FROM "RetentionRun" WHERE "policyId" = $1 ORDER BY "createdAt" ASC',
        [policyId],
      );
      const modes = runs.rows.map((row) => row.mode);
      expect(modes).toEqual(expect.arrayContaining(["dry_run", "execute"]));

      // Exportación administrativa: enlace temporal de un solo uso.
      const exportForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Generar exportación", exact: true }) });
      await exportForm.getByLabel("Cliente (customerId)", { exact: true }).fill(customerId);
      await exportForm
        .getByRole("button", { name: "Generar exportación", exact: true })
        .click();
      await expect(
        exportForm
          .getByRole("status")
          .filter({ hasText: "Exportación administrativa preparada." }),
      ).toBeVisible();
      const link = exportForm.getByRole("link", {
        name: "Descargar exportación JSON",
        exact: true,
      });
      await expect(link).toBeVisible();
      const href = await link.getAttribute("href");
      expect(href).toMatch(/^\/api\/privacy-export\//);

      const first = await page.request.get(absoluteUrl(href as string));
      expect(first.status()).toBe(200);
      expect(first.headers()["content-type"]).toContain("application/json");
      expect(first.headers()["content-disposition"]).toContain("attachment");
      const exported = await first.text();
      expect(exported).toContain(customerId);

      const second = await page.request.get(absoluteUrl(href as string));
      expect(second.status()).toBe(404);
    } finally {
      await db.query('DELETE FROM "PrivacyRequest" WHERE "customerId" = $1', [customerId]);
      await db.query(
        'DELETE FROM "RetentionRun" WHERE "policyId" IN (SELECT "id" FROM "RetentionPolicy" WHERE "name" = $1)',
        [policyName],
      );
      await db.query('DELETE FROM "RetentionPolicy" WHERE "name" = $1', [policyName]);
      if (owner) {
        await db.query(
          `DELETE FROM "CsvExportToken"
           WHERE NOT ("id" = ANY($1::text[]))
             AND ("actorUserId" = $2 OR "filters"->>'customerId' = $3)`,
          [exportTokenIdsBefore, owner, customerId],
        );
      } else {
        await db.query(
          `DELETE FROM "CsvExportToken" WHERE "filters"->>'customerId' = $1`,
          [customerId],
        );
      }
      await db.query('DELETE FROM "Customer" WHERE "id" = $1', [customerId]);
      await db.end();
    }
  });

  test("H4 privacidad: la anonimización exige step-up y queda bloqueada con sesión caducada", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const suffix = suffixOf();
    const customerId = `e2e-h4-anon-cus-${suffix}`;
    const reason = `Anonimización E2E ${suffix}`;
    const phone = uniquePhone("+3470");
    let owner = "";
    try {
      const password = process.env.E2E_OWNER_PASSWORD;
      if (!password) throw new Error("Falta E2E_OWNER_PASSWORD.");
      await signInOwner(page);
      owner = await ownerUserId(db);
      await insertCustomerFixture(db, {
        id: customerId,
        firstName: "Anonimizar",
        lastName: `E2E ${suffix}`,
        phone,
        email: `anon-${suffix}@example.test`,
      });

      // Sesión no fresca: la acción crítica debe rechazarse antes de tocar datos.
      await db.query(
        'UPDATE "Session" SET "lastActiveAt" = NOW() - INTERVAL \'2 hours\' WHERE "userId" = $1',
        [owner],
      );

      await page.goto("/dashboard/privacidad");
      const anonymizeForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Anonimizar cliente", exact: true }) });
      await anonymizeForm.getByLabel("Cliente (customerId)", { exact: true }).fill(customerId);
      await anonymizeForm
        .getByLabel("Motivo de la anonimización", { exact: true })
        .fill(reason);
      await anonymizeForm
        .getByLabel("Confirmo que la anonimización es irreversible.", { exact: true })
        .check();
      await anonymizeForm
        .getByLabel("Escribe ANONIMIZAR para confirmar", { exact: true })
        .fill("ANONIMIZAR");
      await anonymizeForm
        .getByRole("button", { name: "Anonimizar cliente", exact: true })
        .click();
      await expect(
        anonymizeForm.getByRole("alert").filter({ hasText: /verificar tu identidad/i }),
      ).toBeVisible();
      const untouched = await db.query(
        `SELECT c."firstName","lastName",
                (SELECT cc."value" FROM "CustomerContact" cc
                  WHERE cc."customerId" = c."id" AND cc."type" = 'email'
                  ORDER BY cc."isPrimary" DESC, cc."createdAt" ASC LIMIT 1) AS email
           FROM "Customer" c WHERE c."id" = $1`,
        [customerId],
      );
      expect(untouched.rows[0]?.firstName).toBe("Anonimizar");
      expect(untouched.rows[0]?.email).toBe(`anon-${suffix}@example.test`);

      // Reautenticación y reintento de la operación crítica.
      await page.goto("/dashboard/seguridad");
      const stepUp = page
        .locator("section")
        .filter({ hasText: "Confirmar identidad (reautenticación)" })
        .first();
      await stepUp.getByLabel("Contraseña actual", { exact: true }).fill(password);
      await stepUp
        .getByRole("button", { name: "Confirmar identidad", exact: true })
        .click();
      await expect(
        stepUp
          .getByRole("status")
          .filter({ hasText: /Identidad confirmada/i }),
      ).toBeVisible();

      await page.goto("/dashboard/privacidad");
      const retryForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Anonimizar cliente", exact: true }) });
      await retryForm.getByLabel("Cliente (customerId)", { exact: true }).fill(customerId);
      await retryForm
        .getByLabel("Motivo de la anonimización", { exact: true })
        .fill(reason);
      await retryForm
        .getByLabel("Confirmo que la anonimización es irreversible.", { exact: true })
        .check();
      await retryForm
        .getByLabel("Escribe ANONIMIZAR para confirmar", { exact: true })
        .fill("ANONIMIZAR");
      await retryForm
        .getByRole("button", { name: "Anonimizar cliente", exact: true })
        .click();
      await expect(
        retryForm
          .getByRole("status")
          .filter({ hasText: "Cliente anonimizado correctamente." }),
      ).toBeVisible();
      const scrubbed = await db.query(
        'SELECT "firstName","lastName" FROM "Customer" WHERE "id" = $1',
        [customerId],
      );
      expect(scrubbed.rows[0]?.firstName).toBe("Cliente");
      expect(scrubbed.rows[0]?.lastName).toBe("Anonimizado");
      const scrubbedEmail = await db.query(
        `SELECT "value" FROM "CustomerContact"
          WHERE "customerId" = $1 AND "type" = 'email'
          ORDER BY "isPrimary" DESC, "createdAt" ASC LIMIT 1`,
        [customerId],
      );
      expect(String(scrubbedEmail.rows[0]?.value ?? "")).toMatch(/^redacted:/);
      expect(scrubbedEmail.rows[0]?.value).not.toBe(`anon-${suffix}@example.test`);
    } finally {
      if (owner) {
        await db.query(
          'UPDATE "Session" SET "lastActiveAt" = NOW() WHERE "userId" = $1',
          [owner],
        );
      }
      await db.query('DELETE FROM "AnonymizationRecord" WHERE "customerId" = $1', [
        customerId,
      ]);
      await db.query('DELETE FROM "Customer" WHERE "id" = $1', [customerId]);
      await db.end();
    }
  });

  test("H4 privacidad: rectificación, retención y retención legal exigen step-up", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const suffix = suffixOf();
    const customerId = `e2e-h4-step-cus-${suffix}`;
    const requestReason = `Solicitud step-up E2E ${suffix}`;
    const policyName = `Retención step-up E2E ${suffix}`;
    const updatedPolicyName = `${policyName} editada`;
    const phone = uniquePhone("+3471");
    let owner = "";
    let requestId = "";
    let policyId = "";
    try {
      const password = process.env.E2E_OWNER_PASSWORD;
      if (!password) throw new Error("Falta E2E_OWNER_PASSWORD.");
      await signInOwner(page);
      owner = await ownerUserId(db);
      await insertCustomerFixture(db, {
        id: customerId,
        firstName: "Original",
        lastName: `E2E ${suffix}`,
        phone,
        email: `step-${suffix}@example.test`,
      });

      // La creación de la solicitud no exige step-up; se usa para probar el legal hold.
      await page.goto("/dashboard/privacidad");
      const createForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Crear solicitud administrativa", exact: true }) });
      await createForm.getByLabel("Cliente (customerId)", { exact: true }).fill(customerId);
      await createForm.getByLabel("Motivo", { exact: true }).fill(requestReason);
      await createForm
        .getByRole("button", { name: "Crear solicitud administrativa", exact: true })
        .click();
      await expect(
        createForm.getByRole("status").filter({ hasText: "Solicitud de privacidad creada." }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "id" FROM "PrivacyRequest" WHERE "customerId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
            [customerId, requestReason],
          );
          requestId = typeof result.rows[0]?.id === "string" ? (result.rows[0].id as string) : "";
          return requestId;
        })
        .not.toBe("");

      // Sesión no fresca: todas las acciones críticas deben rechazarse sin mutar.
      await db.query(
        'UPDATE "Session" SET "lastActiveAt" = NOW() - INTERVAL \'2 hours\' WHERE "userId" = $1',
        [owner],
      );
      await page.goto("/dashboard/privacidad");

      const rectifyForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Aplicar rectificación verificada", exact: true }) });
      await rectifyForm.getByLabel("Cliente (customerId)", { exact: true }).fill(customerId);
      await rectifyForm.getByLabel("Nombre", { exact: true }).fill("Rectificado");
      await rectifyForm
        .getByLabel("Motivo de la rectificación", { exact: true })
        .fill(`Rectificación E2E ${suffix}`);
      await rectifyForm
        .getByRole("button", { name: "Aplicar rectificación verificada", exact: true })
        .click();
      await expect(
        rectifyForm.getByRole("alert").filter({ hasText: /verificar tu identidad/i }),
      ).toBeVisible();
      const untouched = await db.query(
        'SELECT "firstName" FROM "Customer" WHERE "id" = $1',
        [customerId],
      );
      expect(untouched.rows[0]?.firstName).toBe("Original");

      const requestCard = () => page.locator("li").filter({ hasText: requestReason }).first();
      await requestCard()
        .getByLabel("Activar retención legal (motivo obligatorio)", { exact: true })
        .fill("Conservación legal step-up E2E");
      await requestCard()
        .getByRole("button", { name: "Activar retención legal", exact: true })
        .click();
      await expect(
        requestCard().getByRole("alert").filter({ hasText: /verificar tu identidad/i }),
      ).toBeVisible();
      const holdUntouched = await db.query(
        'SELECT "legalHold" FROM "PrivacyRequest" WHERE "id" = $1',
        [requestId],
      );
      expect(holdUntouched.rows[0]?.legalHold).toBe(false);

      const policyForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Crear política de retención", exact: true }) });
      await policyForm.getByLabel("Nombre", { exact: true }).fill(policyName);
      await policyForm.getByRole("combobox", { name: "Ámbito", exact: true }).selectOption("privacy_request");
      await policyForm.getByLabel("Días de retención", { exact: true }).fill("3650");
      await policyForm
        .getByRole("button", { name: "Crear política de retención", exact: true })
        .click();
      await expect(
        policyForm.getByRole("alert").filter({ hasText: /verificar tu identidad/i }),
      ).toBeVisible();
      const stalePolicies = await db.query(
        'SELECT "id" FROM "RetentionPolicy" WHERE "name" = $1',
        [policyName],
      );
      expect(stalePolicies.rows.length).toBe(0);

      // Reautenticación y reintento con sesión fresca.
      await page.goto("/dashboard/seguridad");
      const stepUp = page
        .locator("section")
        .filter({ hasText: "Confirmar identidad (reautenticación)" })
        .first();
      await stepUp.getByLabel("Contraseña actual", { exact: true }).fill(password);
      await stepUp
        .getByRole("button", { name: "Confirmar identidad", exact: true })
        .click();
      await expect(
        stepUp.getByRole("status").filter({ hasText: /Identidad confirmada/i }),
      ).toBeVisible();

      await page.goto("/dashboard/privacidad");
      const retryRectify = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Aplicar rectificación verificada", exact: true }) });
      await retryRectify.getByLabel("Cliente (customerId)", { exact: true }).fill(customerId);
      await retryRectify.getByLabel("Nombre", { exact: true }).fill("Rectificado");
      await retryRectify
        .getByLabel("Motivo de la rectificación", { exact: true })
        .fill(`Rectificación E2E ${suffix}`);
      await retryRectify
        .getByRole("button", { name: "Aplicar rectificación verificada", exact: true })
        .click();
      await expect(
        retryRectify.getByRole("status").filter({ hasText: /Datos rectificados/ }),
      ).toBeVisible();
      const rectified = await db.query(
        'SELECT "firstName" FROM "Customer" WHERE "id" = $1',
        [customerId],
      );
      expect(rectified.rows[0]?.firstName).toBe("Rectificado");

      const retryRequestCard = () =>
        page.locator("li").filter({ hasText: requestReason }).first();
      await retryRequestCard()
        .getByLabel("Activar retención legal (motivo obligatorio)", { exact: true })
        .fill("Conservación legal step-up E2E");
      await retryRequestCard()
        .getByRole("button", { name: "Activar retención legal", exact: true })
        .click();
      await expect(
        retryRequestCard()
          .getByRole("status")
          .filter({ hasText: "Retención legal activada." }),
      ).toBeVisible();
      const holdApplied = await db.query(
        'SELECT "legalHold" FROM "PrivacyRequest" WHERE "id" = $1',
        [requestId],
      );
      expect(holdApplied.rows[0]?.legalHold).toBe(true);

      const retryPolicyForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Crear política de retención", exact: true }) });
      await retryPolicyForm.getByLabel("Nombre", { exact: true }).fill(policyName);
      await retryPolicyForm.getByRole("combobox", { name: "Ámbito", exact: true }).selectOption("privacy_request");
      await retryPolicyForm.getByLabel("Días de retención", { exact: true }).fill("3650");
      await retryPolicyForm
        .getByRole("button", { name: "Crear política de retención", exact: true })
        .click();
      await expect(
        retryPolicyForm.getByRole("status").filter({ hasText: "Política de retención creada." }),
      ).toBeVisible();
      const policyRow = await db.query(
        'SELECT "id" FROM "RetentionPolicy" WHERE "name" = $1 ORDER BY "createdAt" DESC LIMIT 1',
        [policyName],
      );
      policyId = typeof policyRow.rows[0]?.id === "string" ? (policyRow.rows[0].id as string) : "";
      expect(policyId).not.toBe("");

      const policyCard = () =>
        page
          .locator("li")
          .filter({ has: page.locator(`input[name="policyId"][value="${policyId}"]`) })
          .first();
      await policyCard().locator('input[name="name"]').fill(updatedPolicyName);
      await policyCard().getByRole("button", { name: "Guardar política", exact: true }).click();
      await expect(
        policyCard()
          .getByRole("status")
          .filter({ hasText: "Política de retención actualizada." }),
      ).toBeVisible();
      const updatedPolicy = await db.query(
        'SELECT "name" FROM "RetentionPolicy" WHERE "id" = $1',
        [policyId],
      );
      expect(updatedPolicy.rows[0]?.name).toBe(updatedPolicyName);

      // La eliminación de política también exige sesión fresca.
      await db.query(
        'UPDATE "Session" SET "lastActiveAt" = NOW() - INTERVAL \'2 hours\' WHERE "userId" = $1',
        [owner],
      );
      await policyCard().getByRole("button", { name: "Eliminar política", exact: true }).click();
      await expect(
        policyCard().getByRole("alert").filter({ hasText: /verificar tu identidad/i }),
      ).toBeVisible();
      const stillThere = await db.query(
        'SELECT "id" FROM "RetentionPolicy" WHERE "id" = $1',
        [policyId],
      );
      expect(stillThere.rows.length).toBe(1);

      await page.goto("/dashboard/seguridad");
      const secondStepUp = page
        .locator("section")
        .filter({ hasText: "Confirmar identidad (reautenticación)" })
        .first();
      await secondStepUp.getByLabel("Contraseña actual", { exact: true }).fill(password);
      await secondStepUp
        .getByRole("button", { name: "Confirmar identidad", exact: true })
        .click();
      await expect(
        secondStepUp.getByRole("status").filter({ hasText: /Identidad confirmada/i }),
      ).toBeVisible();

      await page.goto("/dashboard/privacidad");
      await policyCard()
        .getByRole("button", { name: "Eliminar política", exact: true })
        .click();
      await expect(
        page.locator("li").filter({
          has: page.locator(`input[name="policyId"][value="${policyId}"]`),
        }),
      ).toHaveCount(0);
      const deletedPolicy = await db.query(
        'SELECT "id" FROM "RetentionPolicy" WHERE "id" = $1',
        [policyId],
      );
      expect(deletedPolicy.rows.length).toBe(0);
    } finally {
      if (owner) {
        await db.query(
          'UPDATE "Session" SET "lastActiveAt" = NOW() WHERE "userId" = $1',
          [owner],
        );
      }
      await db.query(
        'DELETE FROM "RetentionRun" WHERE "policyId" = $1',
        [policyId || ""],
      );
      await db.query(
        'DELETE FROM "RetentionPolicy" WHERE "name" IN ($1, $2) OR "id" = $3',
        [policyName, updatedPolicyName, policyId || ""],
      );
      // AuditEvent es append-only (trigger de BD): no se intenta borrar.
      await db.query('DELETE FROM "PrivacyRequest" WHERE "customerId" = $1', [customerId]);
      await db.query('DELETE FROM "Customer" WHERE "id" = $1', [customerId]);
      await db.end();
    }
  });

  test("H4 seguridad: configuración y disponibilidad exigen sesión fresca", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const suffix = suffixOf();
    const blockReason = `Bloqueo step-up E2E ${suffix}`;
    const today = new Date().toISOString().slice(0, 10);
    let owner = "";
    let originalName: string | null = null;
    try {
      const password = process.env.E2E_OWNER_PASSWORD;
      if (!password) throw new Error("Falta E2E_OWNER_PASSWORD.");
      await signInOwner(page);
      owner = await ownerUserId(db);
      const settingsRow = await db.query(
        'SELECT "name" FROM "BusinessSettings" WHERE "id" = 1',
      );
      originalName =
        typeof settingsRow.rows[0]?.name === "string"
          ? (settingsRow.rows[0].name as string)
          : null;
      if (!originalName) throw new Error("No se encontró BusinessSettings id=1.");
      const updatedName = `${originalName} (E2E ${suffix})`.slice(0, 120);

      await db.query(
        'UPDATE "Session" SET "lastActiveAt" = NOW() - INTERVAL \'2 hours\' WHERE "userId" = $1',
        [owner],
      );

      await page.goto("/dashboard/settings?tab=general");
      await page.getByLabel("Nombre comercial", { exact: true }).fill(updatedName);
      await page
        .getByRole("button", { name: "Guardar información general", exact: true })
        .click();
      await expect(
        page.getByRole("alert").filter({ hasText: /verificar tu identidad/i }),
      ).toBeVisible();
      const staleSettings = await db.query(
        'SELECT "name" FROM "BusinessSettings" WHERE "id" = 1',
      );
      expect(staleSettings.rows[0]?.name).toBe(originalName);

      const fillBlock = async () => {
        const blockForm = page
          .locator("form")
          .filter({ has: page.getByRole("button", { name: "Bloquear franja", exact: true }) });
        await blockForm.locator('input[name="reason"]').fill(blockReason);
        await blockForm.locator('input[name="startDate"]').fill(today);
        await blockForm.locator('input[name="startTime"]').fill("10:00");
        await blockForm.locator('input[name="endDate"]').fill(today);
        await blockForm.locator('input[name="endTime"]').fill("11:00");
        await blockForm.getByRole("button", { name: "Bloquear franja", exact: true }).click();
      };

      await page.goto("/dashboard/availability");
      await fillBlock();
      await expect(
        page.getByRole("alert").filter({ hasText: /verificar tu identidad/i }),
      ).toBeVisible();
      const staleBlocks = await db.query(
        'SELECT "id" FROM "ManualBlock" WHERE "reason" = $1',
        [blockReason],
      );
      expect(staleBlocks.rows.length).toBe(0);

      await page.goto("/dashboard/seguridad");
      const stepUp = page
        .locator("section")
        .filter({ hasText: "Confirmar identidad (reautenticación)" })
        .first();
      await stepUp.getByLabel("Contraseña actual", { exact: true }).fill(password);
      await stepUp
        .getByRole("button", { name: "Confirmar identidad", exact: true })
        .click();
      await expect(
        stepUp.getByRole("status").filter({ hasText: /Identidad confirmada/i }),
      ).toBeVisible();

      await page.goto("/dashboard/settings?tab=general");
      await page.getByLabel("Nombre comercial", { exact: true }).fill(updatedName);
      await page
        .getByRole("button", { name: "Guardar información general", exact: true })
        .click();
      await expect(
        page.getByRole("status").filter({ hasText: "Cambios guardados." }),
      ).toBeVisible();
      const savedSettings = await db.query(
        'SELECT "name" FROM "BusinessSettings" WHERE "id" = 1',
      );
      expect(savedSettings.rows[0]?.name).toBe(updatedName);

      await page.goto("/dashboard/availability");
      await fillBlock();
      await expect(
        page.getByRole("status").filter({ hasText: "Cambios guardados." }),
      ).toBeVisible();
      const createdBlocks = await db.query(
        'SELECT "id" FROM "ManualBlock" WHERE "reason" = $1',
        [blockReason],
      );
      expect(createdBlocks.rows.length).toBe(1);
    } finally {
      if (owner) {
        await db.query(
          'UPDATE "Session" SET "lastActiveAt" = NOW() WHERE "userId" = $1',
          [owner],
        );
      }
      if (originalName !== null) {
        await db.query(
          'UPDATE "BusinessSettings" SET "name" = $1 WHERE "id" = 1',
          [originalName],
        );
      }
      await db.query('DELETE FROM "ManualBlock" WHERE "reason" = $1', [blockReason]);
      await db.end();
    }
  });

  test("H4 clientes: extensiones, campo clínico rechazado, valores, consentimiento, preferencias y contacto", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const suffix = suffixOf();
    const customerId = `e2e-h4-ext-cus-${suffix}`;
    const fieldKey = `gusto_${suffix}`;
    const labelEs = `Gusto preferido ${suffix}`;
    const clinicalKey = `alergias-${suffix}`;
    const valueText = `Valor personalizado ${suffix}`;
    const contactEmail = `contacto-${suffix}@example.test`;
    const consentIdsBefore = await snapshotIds(db, "ConsentDefinition").catch(() => []);
    let originalThirdParty: boolean | null = null;
    try {
      await signInOwner(page);
      const settings = await db.query(
        'SELECT "allowThirdPartyBookings" FROM "BusinessSettings" WHERE "id" = 1',
      );
      originalThirdParty = Boolean(settings.rows[0]?.allowThirdPartyBookings ?? false);
      await db.query(
        'UPDATE "BusinessSettings" SET "allowThirdPartyBookings" = false WHERE "id" = 1',
      );

      await insertCustomerFixture(db, {
        id: customerId,
        firstName: "Cliente",
        lastName: `Extensión ${suffix}`,
        phone: uniquePhone("+3471"),
        email: `ext-${suffix}@example.test`,
      });

      await page.goto("/dashboard/clientes-extensiones");
      await expect(
        page.getByRole("heading", { name: "Clientes: extensiones" }).first(),
      ).toBeVisible();
      // Terceros desactivado por defecto: aviso visible.
      await expect(
        page.getByRole("heading", { name: "Reservas para terceros", exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: "Las reservas para terceros están desactivadas" }),
      ).toBeVisible();

      // Crear definición de campo personalizado.
      const fieldScope = page.locator("#campos");
      await fieldScope.getByLabel("Clave").fill(fieldKey);
      await fieldScope.getByLabel("Etiqueta (ES)", { exact: true }).fill(labelEs);
      await fieldScope
        .getByLabel("Etiqueta (EN)", { exact: true })
        .fill(`Preferred taste ${suffix}`);
      await fieldScope.getByRole("button", { name: "Crear campo", exact: true }).click();
      await expect(
        fieldScope.getByRole("status").filter({ hasText: "Campo personalizado creado." }),
      ).toBeVisible();

      await page.reload();
      await expect(
        page.getByRole("cell", { name: fieldKey, exact: true }),
      ).toBeVisible();

      // Campo clínico (alergias) rechazado.
      const clinicalScope = page.locator("#campos");
      await clinicalScope.getByLabel("Clave").fill(clinicalKey);
      await clinicalScope.getByLabel("Etiqueta (ES)", { exact: true }).fill("Alergias");
      await clinicalScope.getByRole("button", { name: "Crear campo", exact: true }).click();
      await expect(
        clinicalScope
          .getByRole("alert")
          .filter({ hasText: "No se permiten campos clínicos o de salud en esta versión." }),
      ).toBeVisible();
      const clinicalCount = await db.query(
        'SELECT count(*)::int AS count FROM "CustomFieldDefinition" WHERE "key" = $1',
        [clinicalKey],
      );
      expect(Number(clinicalCount.rows[0]?.count ?? -1)).toBe(0);
      await expect(
        page.getByRole("cell", { name: clinicalKey, exact: true }),
      ).toHaveCount(0);

      // Cliente fixture: valores, consentimiento, preferencias y contacto.
      await page.goto(
        `/dashboard/clientes-extensiones?cliente=${encodeURIComponent(customerId)}`,
      );
      await expect(page.getByText(`Cliente Extensión ${suffix}`).first()).toBeVisible();

      const valuesForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Guardar valores", exact: true }) });
      await valuesForm.getByLabel(labelEs).fill(valueText);
      await valuesForm.getByRole("button", { name: "Guardar valores", exact: true }).click();
      await expect(
        valuesForm.getByRole("status").filter({ hasText: /Valores guardados/ }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const result = await db.query(
            `SELECT v."value"
             FROM "CustomerCustomFieldValue" v
             JOIN "CustomFieldDefinition" d ON d."id" = v."definitionId"
             WHERE v."customerId" = $1 AND d."key" = $2`,
            [customerId, fieldKey],
          );
          return result.rows[0]?.value ?? null;
        })
        .toBe(valueText);
      await page.reload();
      const valuesFormReloaded = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Guardar valores", exact: true }) });
      await expect(valuesFormReloaded.getByLabel(labelEs)).toHaveValue(valueText);

      const consentSection = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "Consentimientos del cliente", exact: true }) })
        .first();
      const consentForm = consentSection
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Registrar aceptación", exact: true }) });
      await consentForm.getByRole("combobox", { name: "Consentimiento", exact: true }).selectOption("marketing");
      await consentForm
        .getByRole("button", { name: "Registrar aceptación", exact: true })
        .click();
      await expect(
        consentSection.getByRole("status").filter({ hasText: /Consentimiento marketing registrado/ }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const result = await db.query(
            `SELECT c."granted"
             FROM "CustomerConsent" c
             JOIN "ConsentDefinition" d ON d."id" = c."definitionId"
             WHERE c."customerId" = $1 AND d."slug" = 'marketing'`,
            [customerId],
          );
          return result.rows[0]?.granted ?? null;
        })
        .toBe(true);
      await expect(
        consentSection.getByRole("cell", { name: "Aceptado", exact: true }).first(),
      ).toBeVisible();

      const prefsSection = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "Preferencias del cliente", exact: true }) })
        .first();
      const prefsForm = prefsSection
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Guardar preferencias", exact: true }) });
      await prefsForm.getByRole("combobox", { name: "Idioma", exact: true }).selectOption("en");
      const emailChannel = prefsForm.getByLabel("Recibir avisos por correo", { exact: true });
      await expect(emailChannel).toBeChecked();
      await emailChannel.uncheck();
      await prefsForm
        .getByRole("button", { name: "Guardar preferencias", exact: true })
        .click();
      await expect(
        prefsForm.getByRole("status").filter({ hasText: /Preferencias guardadas \(idioma: en\)/ }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "locale","channelEmail" FROM "CustomerPreference" WHERE "customerId" = $1',
            [customerId],
          );
          return result.rows[0] ?? null;
        })
        .toEqual({ locale: "en", channelEmail: false });
      await page.reload();
      const prefsFormReloaded = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Guardar preferencias", exact: true }) });
      await expect(prefsFormReloaded.getByRole("combobox", { name: "Idioma", exact: true })).toHaveValue("en");
      await expect(
        prefsFormReloaded.getByLabel("Recibir avisos por correo", { exact: true }),
      ).not.toBeChecked();

      const contactsSection = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "Contactos y verificación", exact: true }) })
        .first();
      const addContactForm = contactsSection
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Añadir contacto", exact: true }) });
      await expect(addContactForm.getByRole("combobox", { name: "Tipo", exact: true })).toHaveValue("email");
      await addContactForm.getByLabel("Valor", { exact: true }).fill(contactEmail);
      await addContactForm
        .getByRole("button", { name: "Añadir contacto", exact: true })
        .click();
      await expect(
        contactsSection.getByRole("status").filter({ hasText: "Contacto añadido." }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const result = await db.query(
            `SELECT "id" FROM "CustomerContact"
             WHERE "customerId" = $1 AND "type" = 'email' AND "value" = $2`,
            [customerId, contactEmail],
          );
          return result.rows[0]?.id ?? null;
        })
        .not.toBeNull();
      await expect(page.getByText(`Correo: ${contactEmail}`).first()).toBeVisible();
    } finally {
      await db.query(
        'DELETE FROM "CustomerCustomFieldValue" WHERE "customerId" = $1',
        [customerId],
      );
      await db.query('DELETE FROM "CustomerConsent" WHERE "customerId" = $1', [customerId]);
      await db.query('DELETE FROM "CustomerPreference" WHERE "customerId" = $1', [customerId]);
      await db.query('DELETE FROM "CustomerContact" WHERE "customerId" = $1', [customerId]);
      await db.query('DELETE FROM "Customer" WHERE "id" = $1', [customerId]);
      await db.query(
        'DELETE FROM "CustomFieldDefinition" WHERE "key" = ANY($1::text[])',
        [[fieldKey, clinicalKey]],
      );
      await db.query(
        'DELETE FROM "ConsentDefinition" WHERE NOT ("id" = ANY($1::text[]))',
        [consentIdsBefore],
      );
      if (originalThirdParty !== null) {
        await db.query(
          'UPDATE "BusinessSettings" SET "allowThirdPartyBookings" = $1 WHERE "id" = 1',
          [originalThirdParty],
        );
      }
      await db.end();
    }
  });

  test("H4 notificaciones: plantillas ES/EN, reglas 1440/30, preview/versión y preferencias de cliente", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const suffix = suffixOf();
    const customerId = `e2e-h4-notif-cus-${suffix}`;
    const newSubject = `Recordatorio E2E ${suffix} · {{reference}}`;
    const templatesBefore = await db
      .query(
        `SELECT "id","key","locale","channel","subject","bodyText","bodyHtml","version","active","updatedByUserId","updatedAt"
         FROM "NotificationTemplate"`,
      )
      .then((result) => result.rows)
      .catch(() => [] as Array<Record<string, unknown>>);
    const templateIdsBefore = templatesBefore
      .map((row) => row.id)
      .filter((id): id is string => typeof id === "string");
    const versionIdsBefore = await snapshotIds(db, "NotificationTemplateVersion").catch(() => []);
    const reminderIdsBefore = await snapshotIds(db, "NotificationReminderRule").catch(() => []);
    try {
      await signInOwner(page);
      await insertCustomerFixture(db, {
        id: customerId,
        firstName: "Cliente",
        lastName: `Notif ${suffix}`,
        phone: uniquePhone("+3472"),
        email: `notif-${suffix}@example.test`,
      });

      await page.goto("/dashboard/notificaciones");
      await expect(
        page.getByRole("heading", { level: 1, name: "Notificaciones" }).first(),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Plantillas de notificación", exact: true }),
      ).toHaveCount(0);

      await page.goto("/dashboard/settings?tab=notifications");
      await expect(
        page.getByRole("heading", { level: 1, name: "Configuración del negocio" }).first(),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Plantillas de notificación", exact: true }),
      ).toBeVisible();

      // Plantillas ES/EN listadas.
      await expect(
        page.getByRole("heading", { level: 3, name: "booking_reminder · ES", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 3, name: "booking_reminder · EN", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 3, name: "booking_created · ES", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 3, name: "booking_created · EN", exact: true }),
      ).toBeVisible();

      // Reglas de recordatorio por defecto 1440 y 30 minutos.
      const ruleOffsets = await page
        .locator('#recordatorios ul li input[name="offsetMinutes"]')
        .evaluateAll((inputs) =>
          inputs.map((input) => (input as HTMLInputElement).value),
        );
      expect(ruleOffsets).toEqual(expect.arrayContaining(["1440", "30"]));
      const defaultRules = await db.query(
        `SELECT "offsetMinutes","enabled"
         FROM "NotificationReminderRule"
         WHERE "scope" = 'business' AND "serviceId" IS NULL AND "offsetMinutes" = ANY($1::int[])
         ORDER BY "offsetMinutes" DESC`,
        [[1440, 30]],
      );
      const ruleMap = Object.fromEntries(
        defaultRules.rows.map((row) => [Number(row.offsetMinutes), row.enabled]),
      );
      expect(ruleMap[1440]).toBe(true);
      expect(ruleMap[30]).toBe(true);

      const templateSection = page
        .getByRole("heading", {
          level: 3,
          name: "booking_reminder · ES",
          exact: true,
        })
        .locator("xpath=ancestor::section[1]");

      // Vista previa.
      await templateSection
        .getByRole("button", { name: "Previsualizar", exact: true })
        .click();
      await expect(
        templateSection.getByText("Vista previa generada.", { exact: true }),
      ).toBeVisible();
      await expect(
        templateSection.getByRole("heading", { name: "Vista previa", exact: true }),
      ).toBeVisible();
      await expect(
        templateSection.getByTitle("Vista previa HTML de booking_reminder"),
      ).toBeVisible();
      await expect(
        templateSection.getByText(/Hola Cliente de ejemplo/).first(),
      ).toBeVisible();

      // Guardar nueva versión.
      const initialRow = await db.query(
        `SELECT "version" FROM "NotificationTemplate"
         WHERE "key" = 'booking_reminder' AND "locale" = 'es' AND "channel" = 'email'`,
      );
      const initialVersion = Number(initialRow.rows[0]?.version ?? 0);
      await templateSection.getByLabel("Asunto", { exact: true }).fill(newSubject);
      await templateSection
        .getByRole("button", { name: "Guardar nueva versión", exact: true })
        .click();
      await expect
        .poll(async () => {
          const result = await db.query(
            `SELECT "subject","version" FROM "NotificationTemplate"
             WHERE "key" = 'booking_reminder' AND "locale" = 'es' AND "channel" = 'email'`,
          );
          return Number(result.rows[0]?.version ?? 0) > initialVersion
            ? result.rows[0]?.subject
            : null;
        })
        .toBe(newSubject);
      await page.reload();
      const templateSectionReloaded = page
        .getByRole("heading", {
          level: 3,
          name: "booking_reminder · ES",
          exact: true,
        })
        .locator("xpath=ancestor::section[1]");
      await expect(
        templateSectionReloaded.getByLabel("Asunto", { exact: true }),
      ).toHaveValue(newSubject);

      // Preferencias de notificación de un cliente fixture.
      const lookupForm = page
        .locator("#preferencias form")
        .filter({ has: page.getByRole("button", { name: "Consultar preferencias", exact: true }) });
      await lookupForm.getByLabel("ID de cliente", { exact: true }).fill(customerId);
      await lookupForm
        .getByRole("button", { name: "Consultar preferencias", exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`cliente=${customerId}`));

      const prefsForm = page
        .locator("#preferencias form")
        .filter({ has: page.getByRole("button", { name: "Guardar preferencias", exact: true }) });
      const marketingEmail = prefsForm.getByLabel("Marketing · Correo electrónico", {
        exact: true,
      });
      await expect(marketingEmail).not.toBeChecked();
      await marketingEmail.check();
      await prefsForm
        .getByRole("button", { name: "Guardar preferencias", exact: true })
        .click();
      await expect(
        prefsForm.getByRole("status").filter({ hasText: /preferencia\(s\) actualizada\(s\)/ }),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const result = await db.query(
            `SELECT "enabled" FROM "NotificationPreference"
             WHERE "customerId" = $1 AND "category" = 'marketing' AND "channel" = 'email'`,
            [customerId],
          );
          return result.rows[0]?.enabled ?? null;
        })
        .toBe(true);
      await page.reload();
      const prefsFormReloaded = page
        .locator("#preferencias form")
        .filter({ has: page.getByRole("button", { name: "Guardar preferencias", exact: true }) });
      await expect(
        prefsFormReloaded.getByLabel("Marketing · Correo electrónico", { exact: true }),
      ).toBeChecked();
    } finally {
      await db.query('DELETE FROM "NotificationPreference" WHERE "customerId" = $1', [
        customerId,
      ]);
      await db.query('DELETE FROM "Customer" WHERE "id" = $1', [customerId]);
      await db.query(
        'DELETE FROM "NotificationTemplateVersion" WHERE NOT ("id" = ANY($1::text[]))',
        [versionIdsBefore],
      );
      await db.query(
        'DELETE FROM "NotificationTemplate" WHERE NOT ("id" = ANY($1::text[]))',
        [templateIdsBefore],
      );
      for (const row of templatesBefore) {
        await db.query(
          `UPDATE "NotificationTemplate"
           SET "subject" = $1, "bodyText" = $2, "bodyHtml" = $3, "version" = $4,
               "active" = $5, "updatedByUserId" = $6, "updatedAt" = $7
           WHERE "id" = $8`,
          [
            row.subject,
            row.bodyText,
            row.bodyHtml,
            row.version,
            row.active,
            row.updatedByUserId,
            row.updatedAt,
            row.id,
          ],
        );
      }
      await db.query(
        'DELETE FROM "NotificationReminderRule" WHERE NOT ("id" = ANY($1::text[]))',
        [reminderIdsBefore],
      );
      await db.end();
    }
  });

  test("H4 configuración: modalidad pública y terceros se guardan y persisten; restaura valores previos", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    let original: {
      publicBookingMode: string;
      allowThirdPartyBookings: boolean;
      allowGuests: boolean;
      publicRegistration: boolean;
      onlineBooking: boolean;
    } | null = null;
    try {
      await signInOwner(page);
      const settings = await db.query(
        `SELECT "publicBookingMode","allowThirdPartyBookings","allowGuests","publicRegistration","onlineBooking"
         FROM "BusinessSettings" WHERE "id" = 1`,
      );
      const row = settings.rows[0];
      if (!row) throw new Error("No existe BusinessSettings id=1.");
      original = {
        publicBookingMode: String(row.publicBookingMode ?? "both"),
        allowThirdPartyBookings: Boolean(row.allowThirdPartyBookings),
        allowGuests: Boolean(row.allowGuests),
        publicRegistration: Boolean(row.publicRegistration),
        onlineBooking: Boolean(row.onlineBooking),
      };

      // Evita combinaciones incoherentes rechazadas por bookingSettingsError.
      const targetMode =
        original.publicBookingMode === "registered" ? "both" : "registered";
      const adjustGuests =
        targetMode === "both" &&
        original.onlineBooking &&
        !original.allowGuests &&
        !original.publicRegistration;
      const targetThirdParty = !original.allowThirdPartyBookings;

      await page.goto("/dashboard/settings?tab=booking");
      await expect(
        page.getByRole("heading", { name: "Configuración del negocio" }).first(),
      ).toBeVisible();
      await page.getByLabel("Modalidad de reserva pública").selectOption(targetMode);
      const thirdParty = page.getByLabel("Permitir reservas para terceros", {
        exact: true,
      });
      if (targetThirdParty) await thirdParty.check();
      else await thirdParty.uncheck();
      if (adjustGuests) {
        await page.getByLabel("Permitir reservas como invitado", { exact: true }).check();
      }
      await page
        .getByRole("button", { name: "Guardar configuración de reservas", exact: true })
        .click();
      await expect(page).toHaveURL(/tab=booking&saved=1/);
      await expect(
        page.getByRole("status").filter({ hasText: "Cambios guardados" }),
      ).toBeVisible();

      await page.reload();
      await expect(page.getByLabel("Modalidad de reserva pública")).toHaveValue(
        targetMode,
      );
      if (targetThirdParty) {
        await expect(
          page.getByLabel("Permitir reservas para terceros", { exact: true }),
        ).toBeChecked();
      } else {
        await expect(
          page.getByLabel("Permitir reservas para terceros", { exact: true }),
        ).not.toBeChecked();
      }
      if (adjustGuests) {
        await expect(
          page.getByLabel("Permitir reservas como invitado", { exact: true }),
        ).toBeChecked();
      }

      const saved = await db.query(
        'SELECT "publicBookingMode","allowThirdPartyBookings" FROM "BusinessSettings" WHERE "id" = 1',
      );
      expect(saved.rows[0]?.publicBookingMode).toBe(targetMode);
      expect(saved.rows[0]?.allowThirdPartyBookings).toBe(targetThirdParty);
    } finally {
      if (original) {
        await db.query(
          `UPDATE "BusinessSettings"
           SET "publicBookingMode" = $1::"PublicBookingMode",
               "allowThirdPartyBookings" = $2,
               "allowGuests" = $3
           WHERE "id" = 1`,
          [original.publicBookingMode, original.allowThirdPartyBookings, original.allowGuests],
        );
      }
      await db.end();
    }
  });

  test("H4 CSV clientes: vista previa, importación parcial con jobId y exportación con cabeceras/CSV", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const suffix = suffixOf();
    const firstName = `CSV ${suffix}`;
    const lastName = "Import";
    const phone = uniquePhone("+3473");
    const email = `csv-${suffix}@example.test`;
    const errorEmail = `csv-error-${suffix}@example.test`;
    const filename = `clientes-e2e-${suffix}.csv`;
    const exportTokenIdsBefore = await snapshotIds(db, "CsvExportToken").catch(() => []);
    let jobId = "";
    let owner = "";
    try {
      await signInOwner(page);
      owner = await ownerUserId(db);

      await page.goto("/dashboard/customers");
      await expect(
        page.getByRole("heading", { name: "Clientes" }).first(),
      ).toBeVisible();

      // Vista previa CSV: 1 válida, 1 duplicada y 1 errónea.
      const csvText = [
        "firstName,lastName,phone,email",
        `${firstName},${lastName},${phone},${email}`,
        `CSV Duplicado,${lastName},${phone},${email}`,
        `CSV Error,${lastName},123,${errorEmail}`,
      ].join("\r\n");

      await page
        .getByRole("button", { name: "Vista previa CSV", exact: true })
        .click();
      const previewDialog = page.getByRole("alertdialog");
      await expect(previewDialog).toBeVisible();
      await previewDialog
        .getByLabel("Contenido CSV (UTF-8, máx. 2 MB / 1.000 filas)", {
          exact: true,
        })
        .fill(csvText);
      await previewDialog.getByLabel("Nombre del archivo", { exact: true }).fill(filename);
      await expect(
        previewDialog.getByLabel("Modo de importación", { exact: true }),
      ).toHaveValue("partial");
      await previewDialog
        .getByRole("button", { name: "Confirmar", exact: true })
        .click();

      const previewToast = page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Vista previa lista" })
        .first();
      await expect(previewToast).toBeVisible();
      await expect(previewToast).toContainText(/1 válidas, 1 con error y 1 duplicadas/);
      const toastText = await previewToast.innerText();
      const jobMatch = toastText.match(/lote\s+([A-Za-z0-9_-]+)/);
      jobId = jobMatch?.[1] ?? "";

      if (!jobId) {
        const jobs = await db.query(
          `SELECT "id" FROM "CsvImportJob"
           WHERE "actorUserId" = $1 AND "filename" = $2
           ORDER BY "createdAt" DESC LIMIT 1`,
          [owner, filename],
        );
        jobId = (jobs.rows[0]?.id as string | undefined) ?? "";
      }
      expect(jobId).toBeTruthy();
      await expect
        .poll(async () => {
          const result = await db.query(
            `SELECT "status", ("summary"->>'valid')::int AS valid,
                    ("summary"->>'error')::int AS error,
                    ("summary"->>'duplicate')::int AS duplicate
             FROM "CsvImportJob" WHERE "id" = $1`,
            [jobId],
          );
          return result.rows[0] ?? null;
        })
        .toEqual({ status: "preview", valid: 1, error: 1, duplicate: 1 });

      // Confirmar importación parcial por jobId.
      await page
        .getByRole("button", { name: "Confirmar importación CSV", exact: true })
        .click();
      const confirmDialog = page.getByRole("alertdialog");
      await expect(confirmDialog).toBeVisible();
      await confirmDialog
        .getByLabel("ID del lote de vista previa", { exact: true })
        .fill(jobId);
      await expect(
        confirmDialog.getByLabel("Modo de importación", { exact: true }),
      ).toHaveValue("partial");
      await confirmDialog
        .getByRole("button", { name: "Confirmar", exact: true })
        .click();

      const importToast = page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Importación completada" })
        .first();
      await expect(importToast).toBeVisible();
      await expect(importToast).toContainText(
        /1 importadas, 1 con error y 1 duplicadas/,
      );
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "status" FROM "CsvImportJob" WHERE "id" = $1',
            [jobId],
          );
          return result.rows[0]?.status ?? null;
        })
        .toBe("completed");
      const importedCustomer = await db.query(
        `SELECT c."id", c."firstName", c."lastName", cc."value" AS email
           FROM "Customer" c
           JOIN "CustomerContact" cc
             ON cc."customerId" = c."id" AND cc."type" = 'email' AND cc."value" = $1
          ORDER BY c."createdAt" DESC
          LIMIT 1`,
        [email],
      );
      expect(importedCustomer.rows[0]?.firstName).toBe(firstName);
      expect(importedCustomer.rows[0]?.lastName).toBe(lastName);
      expect(importedCustomer.rows[0]?.email).toBe(email);

      // Exportación CSV: capturamos el href /api/csv-export/... que navega
      // Dashild sin consumir el token de un solo uso, y verificamos la ruta real
      // con las cookies del contexto.
      const exportUrls: string[] = [];
      const exportRouteHandler = async (route: Route) => {
        exportUrls.push(route.request().url());
        await route.fulfill({ status: 204, body: "" });
      };
      await page.route("**/api/csv-export/**", exportRouteHandler);
      await page
        .getByRole("button", { name: "Exportar CSV", exact: true })
        .click();
      const exportToast = page
        .locator("[data-sonner-toast]")
        .filter({ hasText: /Exportación preparada/ })
        .first();
      await expect(exportToast).toBeVisible();
      await expect.poll(() => exportUrls.length).toBeGreaterThan(0);
      const exportUrl = exportUrls[0];
      if (!exportUrl) throw new Error("No se capturó el enlace /api/csv-export/.");
      expect(exportUrl).toContain("/api/csv-export/");

      const exportResponse = await page.request.get(exportUrl);
      expect(exportResponse.status()).toBe(200);
      expect(exportResponse.headers()["content-type"]).toContain("text/csv");
      expect(exportResponse.headers()["content-disposition"]).toContain("attachment");
      expect(exportResponse.headers()["content-disposition"]).toContain(".csv");
      expect(exportResponse.headers()["cache-control"]).toContain("no-store");
      const exportBody = await exportResponse.text();
      const exportHeader = exportBody.replace(/^\uFEFF/, "").split(/\r?\n/)[0];
      expect(exportHeader).toBe("firstName,lastName,active");
      const customerCount = await db.query(
        'SELECT count(*)::int AS count FROM "Customer" WHERE "mergedIntoId" IS NULL',
      );
      if (Number(customerCount.rows[0]?.count ?? 0) <= 1000) {
        expect(exportBody).toContain(firstName);
      }
      const secondExport = await page.request.get(exportUrl);
      expect(secondExport.status()).toBe(404);
      await page.unroute("**/api/csv-export/**", exportRouteHandler);
    } finally {
      if (jobId) {
        await db.query(
          'DELETE FROM "IdempotencyRecord" WHERE "scope" = $1 AND "key" = $2',
          ["customer.csv_import", `job:${jobId}`],
        );
        await db.query('DELETE FROM "CsvImportJob" WHERE "id" = $1', [jobId]);
      }
      await db.query(
        'DELETE FROM "CsvImportJob" WHERE "actorUserId" = $1 AND "filename" = $2',
        [owner || "00000000-0000-0000-0000-000000000000", filename],
      );
      await db.query(
        `DELETE FROM "Customer"
          WHERE "id" IN (
            SELECT "customerId" FROM "CustomerContact"
             WHERE ("type" = 'email' AND "value" = $1)
                OR ("type" = 'phone' AND "value" = $2)
          )`,
        [email, phone],
      );
      if (owner) {
        await db.query(
          `DELETE FROM "CsvExportToken"
           WHERE NOT ("id" = ANY($1::text[])) AND "actorUserId" = $2`,
          [exportTokenIdsBefore, owner],
        );
      }
      await db.end();
    }
  });

  test("H4 área cliente: notificaciones y privacidad sin sesión redirigen a login", async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({ baseURL: baseUrl });
    const page = await context.newPage();
    try {
      await page.goto("/cuenta/notificaciones");
      await expect(page).toHaveURL(
        /\/cuenta\/login\?next=%2Fcuenta%2Fnotificaciones$/,
      );
      await expect(
        page.getByRole("heading", { name: "Iniciar sesión" }).first(),
      ).toBeVisible();

      await page.goto("/cuenta/privacidad");
      await expect(page).toHaveURL(
        /\/cuenta\/login\?next=%2Fcuenta%2Fprivacidad$/,
      );
      await expect(
        page.getByRole("heading", { name: "Iniciar sesión" }).first(),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("H4 área cliente: cuenta fixture accede, marca notificación leída y gestiona privacidad/exportación", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const db: PgClient = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const suffix = suffixOf();
    const userId = `e2e-h4-user-${suffix}`;
    const accountId = `e2e-h4-acc-${suffix}`;
    const customerId = `e2e-h4-cus-${suffix}`;
    const email = `cliente-h4-${suffix}@example.test`;
    const password = `Clave-H4-${suffix}-2026`;
    const phone = uniquePhone("+3474");
    const firstName = "Cliente";
    const lastName = `H4 ${suffix}`;
    const notificationTitle = `Aviso H4 ${suffix}`;
    const notificationBody = `Cuerpo del aviso H4 ${suffix}`;
    const privacyReason = `Solicitud privacidad cliente E2E ${suffix}`;
    try {
      await db.query(
        `INSERT INTO "User" ("id","name","email","emailVerified","role","createdAt","updatedAt")
         VALUES ($1,$2,$3,true,'customer',NOW(),NOW())`,
        [userId, `${firstName} ${lastName}`, email],
      );
      await db.query(
        `INSERT INTO "Account" ("id","accountId","providerId","userId","password","createdAt","updatedAt")
         VALUES ($1,$2,'credential',$3,$4,NOW(),NOW())`,
        [accountId, userId, userId, hashBetterAuthPassword(password)],
      );
      await insertCustomerFixture(db, {
        id: customerId,
        firstName,
        lastName,
        phone,
        email,
        userId,
      });
      await db.query(
        `INSERT INTO "InternalNotification"
          ("id","userId","customerId","kind","title","body","metadata","dedupeKey","createdAt")
         VALUES ($1,$2,$3,'security_alert',$4,$5,'{}'::jsonb,$6,NOW())`,
        [
          `e2e-h4-not-${suffix}`,
          userId,
          customerId,
          notificationTitle,
          notificationBody,
          `e2e-h4-${suffix}`,
        ],
      );

      await page.goto("/cuenta/login");
      await waitForReactHydration(page, 'input[name="email"]');
      await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
      await page.getByLabel("Contraseña", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
      await expect(page).toHaveURL(/\/cuenta$/);
      await expect(
        page.getByRole("heading", { name: `Hola, ${firstName}` }),
      ).toBeVisible();

      // /cuenta/notificaciones: listado y marcar como leída.
      await page.goto("/cuenta/notificaciones");
      await expect(
        page.getByRole("heading", { level: 1, name: "Notificaciones" }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Notificaciones" })).toBeVisible();
      await expect(page.getByRole("link", { name: "No leídas" })).toBeVisible();
      const notificationCard = page
        .locator("li")
        .filter({ hasText: notificationTitle })
        .first();
      await expect(notificationCard).toBeVisible();
      await expect(notificationCard.getByText(notificationBody)).toBeVisible();
      await expect(
        notificationCard.getByText("No leída", { exact: true }),
      ).toBeVisible();
      await notificationCard
        .getByRole("button", { name: "Marcar como leída", exact: true })
        .click();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "readAt" FROM "InternalNotification" WHERE "id" = $1',
            [`e2e-h4-not-${suffix}`],
          );
          return result.rows[0]?.readAt ?? null;
        })
        .not.toBeNull();
      await expect(
        notificationCard.getByText("Leída", { exact: true }),
      ).toBeVisible();

      // /cuenta/privacidad: solicitud propia, cancelación y exportación temporal.
      await page.goto("/cuenta/privacidad");
      await expect(
        page.getByRole("heading", { level: 1, name: "Privacidad" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Exportación de datos", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Nueva solicitud", exact: true }),
      ).toBeVisible();

      const createForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Enviar solicitud", exact: true }) });
      await createForm.getByRole("combobox", { name: "Tipo de solicitud", exact: true }).selectOption("access");
      await createForm.getByLabel("Motivo de la solicitud", { exact: true }).fill(privacyReason);
      await createForm.getByRole("button", { name: "Enviar solicitud", exact: true }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Solicitud registrada." }).first(),
      ).toBeVisible();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "status" FROM "PrivacyRequest" WHERE "requesterUserId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
            [userId, privacyReason],
          );
          return result.rows[0]?.status ?? null;
        })
        .toBe("pending");

      const requestCard = page
        .locator("li")
        .filter({ hasText: privacyReason })
        .first();
      await expect(requestCard).toBeVisible();
      await expect(
        requestCard.getByText("Pendiente", { exact: true }).first(),
      ).toBeVisible();
      await requestCard
        .getByLabel("Motivo de cancelación (opcional)", { exact: true })
        .fill("Cancelada E2E");
      await requestCard
        .getByRole("button", { name: "Cancelar solicitud", exact: true })
        .click();
      await expect
        .poll(async () => {
          const result = await db.query(
            'SELECT "status" FROM "PrivacyRequest" WHERE "requesterUserId" = $1 AND "reason" = $2 ORDER BY "createdAt" DESC LIMIT 1',
            [userId, privacyReason],
          );
          return result.rows[0]?.status ?? null;
        })
        .toBe("cancelled");

      const exportForm = page
        .locator("form")
        .filter({ has: page.getByRole("button", { name: "Solicitar exportación", exact: true }) });
      await exportForm
        .getByRole("button", { name: "Solicitar exportación", exact: true })
        .click();
      const downloadLink = exportForm.getByRole("link", {
        name: "Descargar exportación JSON",
        exact: true,
      });
      await expect(downloadLink).toBeVisible();
      const href = await downloadLink.getAttribute("href");
      expect(href).toMatch(/^\/api\/privacy-export\//);
      const exported = await page.request.get(absoluteUrl(href as string));
      expect(exported.status()).toBe(200);
      expect(exported.headers()["content-disposition"]).toContain("attachment");
      expect(await exported.text()).toContain(customerId);
      const repeated = await page.request.get(absoluteUrl(href as string));
      expect(repeated.status()).toBe(404);
    } finally {
      await db.query(
        `DELETE FROM "CsvExportToken"
         WHERE "actorUserId" = $1 OR "filters"->>'customerId' = $2`,
        [userId, customerId],
      );
      await db.query(
        'DELETE FROM "PrivacyRequest" WHERE "requesterUserId" = $1 OR "customerId" = $2',
        [userId, customerId],
      );
      await db.query(
        'DELETE FROM "InternalNotification" WHERE "userId" = $1 OR "customerId" = $2',
        [userId, customerId],
      );
      await db.query('DELETE FROM "NotificationPreference" WHERE "customerId" = $1 OR "userId" = $2', [
        customerId,
        userId,
      ]);
      await db.query('DELETE FROM "Customer" WHERE "id" = $1 OR "userId" = $2', [
        customerId,
        userId,
      ]);
      await db.query('DELETE FROM "User" WHERE "id" = $1', [userId]);
      await db.end();
    }
  });
});
