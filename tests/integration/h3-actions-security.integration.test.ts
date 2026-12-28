import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import type { CurrentUser } from "@dashild/core";

import { h3ServiceActions } from "../../src/dashild/actions/h3";
import { serviceResource } from "../../src/dashild/resources/service";
import { BUILT_IN_ROLE_PERMISSIONS } from "../../src/domain/rbac";
import { prisma } from "../../src/lib/prisma";

const ownerUser = {
  id: randomUUID(),
  roles: ["owner"],
  permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner],
  twoFactorEnabled: true,
} as CurrentUser & { permissions: string[]; twoFactorEnabled: boolean };

async function runAction(
  name: string,
  input: { id?: string; values: Record<string, unknown>; user?: unknown },
) {
  const handler = h3ServiceActions[name];
  assert.ok(handler, `Acción ${name} no registrada`);
  return handler({
    resource: serviceResource,
    db: prisma,
    user: (input.user ?? ownerUser) as CurrentUser,
    ...(input.id ? { id: input.id } : {}),
    values: input.values,
  });
}

test("H3 acciones: las altas exigen step-up/MFA y las notas exigen booking.edit_notes", async () => {
  const serviceId = randomUUID();
  const customerId = randomUUID();
  const cases: Array<{ name: string; id?: string; values: Record<string, unknown> }> = [
    {
      name: "createGroupSession",
      id: serviceId,
      values: {
        name: "Sesión",
        date: "2027-03-10",
        startTime: "10:00",
        endTime: "11:00",
        capacityMax: 5,
        priceCents: 1000,
      },
    },
    {
      name: "createScheduleRule",
      values: {
        scopeType: "BUSINESS",
        dayOfWeek: 1,
        openTime: "09:00",
        closeTime: "18:00",
      },
    },
    {
      name: "createScheduleException",
      values: {
        scopeType: "BUSINESS",
        date: "2027-03-10",
        kind: "closed",
        reason: "Festivo",
      },
    },
    {
      name: "createSeries",
      id: serviceId,
      values: {
        customerId,
        staffId: randomUUID(),
        frequency: "weekly",
        startDate: "2027-03-10",
        count: 2,
        time: "10:00",
      },
    },
    {
      name: "createResource",
      values: { name: "Sala", slug: `sala-${randomUUID().slice(0, 6)}` },
    },
    {
      name: "addResourceRequirement",
      id: serviceId,
      values: { resourceId: randomUUID(), quantity: 1 },
    },
    {
      name: "createSessionSeries",
      id: serviceId,
      values: {
        customerId,
        frequency: "weekly",
        startDate: "2027-03-10",
        count: 2,
        time: "10:00",
        sessionName: "Sesión serie",
        capacityMax: 5,
        priceCents: 1000,
        durationMinutes: 60,
      },
    },
    {
      name: "createWaitlistEntry",
      id: serviceId,
      values: { customerId, partySize: 1 },
    },
  ];

  for (const entry of cases) {
    const result = await runAction(entry.name, {
      id: entry.id,
      values: entry.values,
    });
    assert.equal(result.ok, false, entry.name);
    assert.match(result.message ?? "", /sesión|identidad|verificar/i, entry.name);
  }

  const withoutNotes = {
    id: randomUUID(),
    roles: ["staff"],
    permissions: ["booking.view"],
    twoFactorEnabled: true,
  };
  const notesResult = await runAction("createSeries", {
    id: serviceId,
    user: withoutNotes,
    values: {
      ...cases[3]!.values,
      customerNotes: "Nota reservada",
    },
  });
  assert.equal(notesResult.ok, false);
  assert.match(notesResult.message ?? "", /notas/i);
});
