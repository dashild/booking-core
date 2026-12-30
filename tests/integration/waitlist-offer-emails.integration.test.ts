import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Prisma } from "@prisma/client";

import { processWaitlistOfferEmails } from "../../src/domain/waitlist-emails";
import {
  cancelWaitlistEntry,
  getWaitlistEntryByAccessToken,
  issueWaitlistEntryAccessToken,
  notifyWaitlistBestEffort,
  notifyWaitlistForFreedCapacity,
} from "../../src/domain/waitlist";
import { prisma } from "../../src/lib/prisma";

test("avisos invitados: FIFO paginado, reintentos, concurrencia y revocación", async () => {
  const dir = mkdtempSync(join(tmpdir(), "waitlist-"));
  const old = { ...process.env };
  for (const key of ["DEMO_MODE", "RESEND_API_KEY", "EMAIL_FROM", "SMTP_URL", "SMTP_HOST"]) delete process.env[key];
  process.env.EMAIL_OUTBOX = dir;
  const suffix = randomUUID();
  const service = await prisma.service.create({ data: {
    name: "Prueba espera", slug: `wl-${suffix}`, priceCents: 1000, durationMinutes: 30,
  } });
  const staff = await prisma.staff.create({ data: { firstName: "Prueba", lastName: suffix } });
  const startsAt = new Date(Date.now() + 86400000 * 30);
  const endsAt = new Date(startsAt.getTime() + 1800000);
  const prefix = `fifo-${suffix}`;
  try {
    await prisma.waitlistEntry.createMany({ data: Array.from({ length: 205 }, (_, i) => ({
      id: `${prefix}-${i}`, targetType: "service" as const, serviceId: service.id,
      guestEmail: "other@example.test", guestName: "No compatible",
      preferredDateFrom: new Date("2100-01-01T00:00:00Z"),
      createdAt: new Date("2000-01-01T00:00:00Z"),
    })) });
    const entry = await prisma.waitlistEntry.create({ data: {
      id: `${prefix}-match`, targetType: "service", serviceId: service.id,
      guestEmail: "waitlist@example.test", guestName: "Invitado",
      createdAt: new Date("2001-01-01T00:00:00Z"),
    } });
    const original = await issueWaitlistEntryAccessToken(entry.id);
    await prisma.$transaction(async (tx) => {
      const injected = new Proxy(tx, {
        get(target, key) {
          if (key === "waitlistOfferEmail") {
            return { create: () => tx.$queryRaw`SELECT 1 / 0` };
          }
          return Reflect.get(target, key, target);
        },
      }) as Prisma.TransactionClient;
      assert.equal(await notifyWaitlistBestEffort(injected, {
        startsAt, endsAt, serviceId: service.id, staffId: staff.id,
      }), 0);
      assert.equal((await tx.waitlistEntry.findUniqueOrThrow({ where: { id: entry.id } })).status, "waiting");
    }, { timeout: 30000 });
    const allocationsBefore = await prisma.staffAllocation.count({ where: { staffId: staff.id } });
    const [first, second] = await Promise.all([0, 1].map(() =>
      prisma.$transaction((tx) => notifyWaitlistForFreedCapacity(tx, {
        startsAt, endsAt, serviceId: service.id, staffId: staff.id,
      }), { timeout: 30000 }),
    ));
    const offers = [...first, ...second];
    assert.equal(offers.length, 1);
    assert.equal(offers[0].entryId, entry.id);
    assert.equal(await prisma.staffAllocation.count({ where: { staffId: staff.id } }), allocationsBefore);
    assert.ok(await getWaitlistEntryByAccessToken(original.token));
    const email = await prisma.waitlistOfferEmail.findUniqueOrThrow({ where: { offerId: offers[0].id } });

    // Fail without contacting any provider, then retry after the backoff.
    const badPath = join(dir, "not-a-directory");
    writeFileSync(badPath, "x");
    process.env.EMAIL_OUTBOX = join(badPath, "outbox");
    const now = new Date();
    const failed = await processWaitlistOfferEmails({ now, limit: 1 });
    assert.equal(failed.retried, 1);
    assert.ok(await getWaitlistEntryByAccessToken(original.token));
    process.env.EMAIL_OUTBOX = dir;
    const later = new Date(now.getTime() + 120000);
    const results = await Promise.all([
      processWaitlistOfferEmails({ now: later, limit: 1, workerId: "same" }),
      processWaitlistOfferEmails({ now: later, limit: 1, workerId: "same" }),
    ]);
    assert.equal(results.reduce((n, r) => n + r.sent, 0), 1);
    const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
    assert.equal(files.length, 1);
    const message = JSON.parse(readFileSync(join(dir, files[0]), "utf8")) as { text: string };
    const token = message.text.match(/\/lista-espera\/([A-Za-z0-9_-]+)/)?.[1];
    assert.ok(token);
    assert.ok(await getWaitlistEntryByAccessToken(token));
    assert.ok(await getWaitlistEntryByAccessToken(original.token));
    assert.equal(await getWaitlistEntryByAccessToken(token, new Date(later.getTime() + 31 * 86400000)), null);
    assert.equal((await prisma.waitlistOfferEmail.findUniqueOrThrow({ where: { id: email.id } })).status, "sent");

    // Simulate provider acceptance followed by a crash before marking sent.
    await prisma.waitlistOfferEmail.update({ where: { id: email.id }, data: {
      status: "pending", scheduledFor: later, leaseExpiresAt: null, lockedBy: null,
    } });
    const duplicate = await processWaitlistOfferEmails({ now: later, limit: 1 });
    assert.equal(duplicate.sent, 1);
    const messages = readdirSync(dir).filter((name) => name.endsWith(".json"));
    assert.equal(messages.length, 2);
    const tokens = messages.map((name) => {
      const m = JSON.parse(readFileSync(join(dir, name), "utf8")) as { text: string };
      return m.text.match(/\/lista-espera\/([A-Za-z0-9_-]+)/)?.[1];
    });
    assert.notEqual(tokens[0], tokens[1]);
    for (const value of tokens) {
      assert.ok(value);
      assert.ok(await getWaitlistEntryByAccessToken(value));
    }

    // An abandoned final claim is transitioned to failed after its lease expires.
    await prisma.waitlistOfferEmail.update({ where: { id: email.id }, data: {
      status: "pending", attempts: 2, maxAttempts: 2,
      lockedBy: "dead-worker", leaseExpiresAt: new Date(later.getTime() - 1),
    } });
    await processWaitlistOfferEmails({ now: later, limit: 1 });
    assert.equal((await prisma.waitlistOfferEmail.findUniqueOrThrow({ where: { id: email.id } })).status, "failed");
    await cancelWaitlistEntry({ entryId: entry.id });
    assert.equal(await getWaitlistEntryByAccessToken(token), null);
    assert.equal(await getWaitlistEntryByAccessToken(original.token), null);
    assert.equal(await prisma.waitlistAccessToken.count({ where: { entryId: entry.id } }), 0);
  } finally {
    await prisma.waitlistEntry.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.service.delete({ where: { id: service.id } });
    await prisma.staff.delete({ where: { id: staff.id } });
    for (const key of ["DEMO_MODE", "RESEND_API_KEY", "EMAIL_FROM", "SMTP_URL", "SMTP_HOST", "EMAIL_OUTBOX"]) {
      if (old[key] === undefined) delete process.env[key]; else process.env[key] = old[key];
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
