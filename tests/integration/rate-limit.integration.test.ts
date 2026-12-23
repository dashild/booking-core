import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import {
  isRateLimitedForIp,
  rateLimitKey,
} from "../../src/lib/rate-limit";
import { prisma } from "../../src/lib/prisma";

test("rate limiting por IP es de ventana fija y aislado por alcance", async () => {
  const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  const scope = `integration-${randomUUID()}`;
  let key = "";
  try {
    key = rateLimitKey(ip, scope);
    assert.equal(await isRateLimitedForIp(ip, scope, 2, 60_000), false);
    assert.equal(await isRateLimitedForIp(ip, scope, 2, 60_000), false);
    assert.equal(await isRateLimitedForIp(ip, scope, 2, 60_000), true);
    assert.equal(await isRateLimitedForIp(ip, `${scope}-other`, 2, 60_000), false);
  } finally {
    if (key) {
      await prisma.rateLimitEvent.deleteMany({ where: { key } });
    }
    await prisma.rateLimitEvent.deleteMany({
      where: { key: rateLimitKey(ip, `${scope}-other`) },
    });
  }
});
