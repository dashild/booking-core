import assert from "node:assert/strict";
import test from "node:test";

import { resolveEffectiveService } from "../../src/domain/catalog";

const baseService = {
  priceCents: 2500,
  durationMinutes: 45,
  bufferBeforeMinutes: 5,
  bufferAfterMinutes: 10,
  bookableOnline: true,
  active: true,
};

test("catálogo: null hereda y 0 es un override explícito", () => {
  const result = resolveEffectiveService({
    service: baseService,
    variant: {
      priceCents: null,
      durationMinutes: 60,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: null,
    },
    staffService: {
      priceCents: 3000,
      durationMinutes: null,
      bufferBeforeMinutes: null,
      bufferAfterMinutes: 15,
      enabled: true,
    },
    staffServiceVariant: {
      priceCents: 0,
      durationMinutes: null,
      bufferBeforeMinutes: null,
      bufferAfterMinutes: null,
      enabled: true,
    },
  });
  assert.equal(result.priceCents, 0);
  assert.equal(result.sources.priceCents, "staffServiceVariant");
  assert.equal(result.durationMinutes, 60);
  assert.equal(result.sources.durationMinutes, "serviceVariant");
  assert.equal(result.bufferBeforeMinutes, 0);
  assert.equal(result.sources.bufferBeforeMinutes, "serviceVariant");
  assert.equal(result.bufferAfterMinutes, 15);
  assert.equal(result.sources.bufferAfterMinutes, "staffService");
  assert.equal(result.bookableOnline, true);
  assert.equal(result.enabled, true);
});

test("catálogo: precedencia por campo StaffServiceVariant > StaffService > ServiceVariant > Service", () => {
  const result = resolveEffectiveService({
    service: { ...baseService, priceCents: 1000, durationMinutes: 20 },
    variant: { priceCents: 1100, durationMinutes: 25 },
    staffService: { priceCents: 1200, durationMinutes: 30 },
    staffServiceVariant: { priceCents: 1300, durationMinutes: 35 },
  });
  assert.equal(result.priceCents, 1300);
  assert.equal(result.durationMinutes, 35);
  assert.equal(result.sources.priceCents, "staffServiceVariant");

  const withoutStaffVariant = resolveEffectiveService({
    service: baseService,
    variant: { priceCents: 1100 },
    staffService: { priceCents: null },
  });
  assert.equal(withoutStaffVariant.priceCents, 1100);
  assert.equal(withoutStaffVariant.sources.priceCents, "serviceVariant");

  const fallback = resolveEffectiveService({ service: baseService });
  assert.equal(fallback.priceCents, 2500);
  assert.equal(fallback.sources.priceCents, "service");
});

test("catálogo: bookableOnline override y elegibilidad AND de puertas", () => {
  const disabledByService = resolveEffectiveService({
    service: { ...baseService, active: false },
  });
  assert.equal(disabledByService.enabled, false);

  const disabledByVariant = resolveEffectiveService({
    service: baseService,
    variant: { active: false },
  });
  assert.equal(disabledByVariant.enabled, false);

  const disabledByStaffService = resolveEffectiveService({
    service: baseService,
    staffService: { enabled: false, bookableOnline: false },
  });
  assert.equal(disabledByStaffService.enabled, false);
  assert.equal(disabledByStaffService.bookableOnline, false);
  assert.equal(disabledByStaffService.sources.bookableOnline, "staffService");

  const archivedVariant = resolveEffectiveService({
    service: baseService,
    staffServiceVariant: { enabled: true, archivedAt: new Date() },
  });
  assert.equal(archivedVariant.enabled, false);

  const explicitBookableTrue = resolveEffectiveService({
    service: { ...baseService, bookableOnline: false },
    staffService: { bookableOnline: true },
  });
  assert.equal(explicitBookableTrue.bookableOnline, true);
  assert.equal(explicitBookableTrue.sources.bookableOnline, "staffService");
});
