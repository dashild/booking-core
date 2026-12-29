import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

async function signInOwner(page: Page, email: string, password: string) {
  await page.goto("/login");
  await waitForReactHydration(page, "#email");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

async function triggerAndCaptureChallenge(
  page: Page,
  endpoint: string,
  trigger: () => Promise<void>,
  challenges: string[],
): Promise<string> {
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.request().method() === "GET" &&
        candidate.url().includes(`/passkey/${endpoint}`),
    ),
    trigger(),
  ]);
  expect(response.status(), `GET ${endpoint} debe responder 200`).toBe(200);
  const body = (await response.json()) as { challenge?: unknown };
  expect(typeof body.challenge, `${endpoint} debe devolver challenge`).toBe(
    "string",
  );
  const challenge = body.challenge as string;
  challenges.push(challenge);
  return challenge;
}

async function signOutFromPanel(page: Page) {
  await page.locator('[data-slot="sidebar-footer"] button').click();
  const signOutButton = page.getByRole("button", {
    name: "Cerrar sesión",
    exact: true,
  });
  await expect(signOutButton).toBeVisible();
  await signOutButton.click();
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
}

test("Passkeys: alta con autenticador virtual CDP, renombrado, login sin contraseña y borrado", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "Falta E2E_OWNER_EMAIL/E2E_OWNER_PASSWORD para el E2E de passkeys.",
    );
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Falta DATABASE_URL para limpiar el E2E de passkeys.");
  }

  const suffix = randomUUID().slice(0, 8);
  const passkeyName = `E2E passkey ${suffix}`;
  const renamedName = `E2E passkey renombrada ${suffix}`;
  const challenges: string[] = [];

  const db = new Client({ connectionString: databaseUrl });
  await db.connect();

  const owner = await db.query(
    'SELECT "id" FROM "User" WHERE lower("email") = lower($1) LIMIT 1',
    [email],
  );
  const ownerId = owner.rows[0]?.id as string | undefined;
  if (!ownerId) {
    await db.end();
    throw new Error(
      `No existe el usuario E2E_OWNER_EMAIL (${email}) en la base de datos.`,
    );
  }

  // CDP WebAuthn solo admite los protocolos "u2f" y "ctap2". Se usa ctap2
  // (con extensión resident key y user verification) para emular una passkey
  // interna descubrible; automaticPresenceSimulation evita gestos manuales.
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  const { authenticatorId } = await cdp.send(
    "WebAuthn.addVirtualAuthenticator",
    {
      options: {
        protocol: "ctap2",
        ctap2Version: "ctap2_1",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    },
  );

  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await signInOwner(page, email, password);
    await page.goto("/dashboard/seguridad");
    await expect(
      page.getByRole("heading", { name: "Seguridad", exact: true }),
    ).toBeVisible();

    const passkeySection = page.locator("section").filter({
      has: page.getByRole("heading", {
        name: "Claves de acceso (passkeys)",
        exact: true,
      }),
    });
    await expect(passkeySection).toBeVisible();

    // 1. Alta de passkey desde el gestor de seguridad.
    await passkeySection
      .getByLabel("Nombre (opcional)", { exact: true })
      .fill(passkeyName);
    await triggerAndCaptureChallenge(
      page,
      "generate-register-options",
      () =>
        passkeySection
          .getByRole("button", { name: "Añadir clave de acceso", exact: true })
          .click(),
      challenges,
    );

    await expect(
      passkeySection
        .getByRole("status")
        .filter({ hasText: "Clave de acceso añadida." }),
    ).toBeVisible();

    const storedCredentials = await cdp.send("WebAuthn.getCredentials", {
      authenticatorId,
    });
    expect(storedCredentials.credentials).toHaveLength(1);
    expect(storedCredentials.credentials[0]?.isResidentCredential).toBe(true);
    expect(storedCredentials.credentials[0]?.userHandle).toBeTruthy();

    const createdItem = passkeySection
      .locator("li")
      .filter({ hasText: passkeyName });
    await expect(createdItem).toBeVisible();
    await expect(
      createdItem.getByLabel("Nuevo nombre", { exact: true }),
    ).toHaveValue(passkeyName);
    await expect(
      createdItem.getByRole("button", { name: "Eliminar", exact: true }),
    ).toBeVisible();

    // 2. Renombrado desde la lista.
    await createdItem
      .getByLabel("Nuevo nombre", { exact: true })
      .fill(renamedName);
    await createdItem
      .getByRole("button", { name: "Guardar nombre", exact: true })
      .click();
    await expect(
      passkeySection
        .getByRole("status")
        .filter({ hasText: "Clave de acceso renombrada." }),
    ).toBeVisible();

    await expect(
      passkeySection.locator("li").filter({ hasText: renamedName }),
    ).toBeVisible();
    await expect(
      passkeySection.locator("li").filter({ hasText: passkeyName }),
    ).toHaveCount(0);

    // 3. Cierre de sesión real del panel (solo invalida la sesión de este
    // contexto) y login con passkey usando el mismo autenticador virtual.
    await signOutFromPanel(page);
    const passkeyLoginButton = page.getByRole("button", {
      name: "Entrar con clave de acceso",
      exact: true,
    });
    await expect(passkeyLoginButton).toBeVisible();

    await triggerAndCaptureChallenge(
      page,
      "generate-authenticate-options",
      () => passkeyLoginButton.click(),
      challenges,
    );
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(
      page.getByRole("heading", { name: "Dashboard", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Resumen del negocio", exact: true }),
    ).toBeVisible();

    // 4. La sesión creada con passkey permite gestionar y eliminar la clave.
    await page.goto("/dashboard/seguridad");
    const itemToDelete = page
      .locator("section")
      .filter({
        has: page.getByRole("heading", {
          name: "Claves de acceso (passkeys)",
          exact: true,
        }),
      })
      .locator("li")
      .filter({ hasText: renamedName });
    await expect(itemToDelete).toBeVisible();

    page.once("dialog", (dialog) => void dialog.accept());
    await itemToDelete
      .getByRole("button", { name: "Eliminar", exact: true })
      .click();
    const sectionAfterDelete = page.locator("section").filter({
      has: page.getByRole("heading", {
        name: "Claves de acceso (passkeys)",
        exact: true,
      }),
    });
    await expect(
      sectionAfterDelete
        .getByRole("status")
        .filter({ hasText: "Clave de acceso eliminada." }),
    ).toBeVisible();
    await expect(
      sectionAfterDelete.locator("li").filter({ hasText: renamedName }),
    ).toHaveCount(0);
  } finally {
    // Cierre de sesión best-effort de la sesión de login por passkey.
    try {
      if (!page.isClosed()) {
        const pathname = new URL(page.url()).pathname;
        if (pathname.startsWith("/dashboard")) {
          await signOutFromPanel(page);
        }
      }
    } catch {
      // No enmascarar el resultado principal del test con la limpieza de UI.
    }

    try {
      // Limpieza acotada al owner y a los nombres únicos creados por el test.
      await db.query(
        'DELETE FROM "passkey" WHERE "userId" = $1 AND "name" = ANY($2::text[])',
        [ownerId, [passkeyName, renamedName]],
      );
      // Retos de WebAuthn que no llegaron a consumirse (p. ej. si falló la
      // ceremonia); los consumidos ya los borra Better Auth.
      for (const challenge of challenges) {
        await db.query(
          'DELETE FROM "Verification" WHERE strpos("value", $1) > 0',
          [challenge],
        );
      }
    } finally {
      await db.end();
    }
  }
});
