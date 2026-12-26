import assert from "node:assert/strict";
import test from "node:test";

import { planSeriesOccurrences } from "../../src/domain/series";

test("H3 series: frecuencias diaria, semanal, quincenal y mensual", () => {
  const daily = planSeriesOccurrences({
    frequency: "daily",
    startDate: "2027-01-04",
    count: 4,
  });
  assert.deepEqual(daily.dates, ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"]);

  const weekly = planSeriesOccurrences({
    frequency: "weekly",
    intervalCount: 2,
    startDate: "2027-01-04",
    endDate: "2027-02-01",
  });
  assert.deepEqual(weekly.dates, ["2027-01-04", "2027-01-18", "2027-02-01"]);

  const biweekly = planSeriesOccurrences({
    frequency: "biweekly",
    startDate: "2027-01-04",
    count: 3,
  });
  assert.deepEqual(biweekly.dates, ["2027-01-04", "2027-01-18", "2027-02-01"]);
});

test("H3 series: día 31 mensual omite o ajusta al último día según política", () => {
  const omit = planSeriesOccurrences({
    frequency: "monthly",
    startDate: "2027-01-31",
    endDate: "2027-07-31",
    monthMissingPolicy: "omit",
  });
  assert.deepEqual(omit.dates, [
    "2027-01-31",
    "2027-03-31",
    "2027-05-31",
    "2027-07-31",
  ]);
  assert.deepEqual(omit.skipped, ["2027-02", "2027-04", "2027-06"]);

  const adjust = planSeriesOccurrences({
    frequency: "monthly",
    startDate: "2027-01-31",
    count: 4,
    monthMissingPolicy: "adjust",
  });
  assert.deepEqual(adjust.dates, [
    "2027-01-31",
    "2027-02-28",
    "2027-03-31",
    "2027-04-30",
  ]);
  assert.deepEqual(adjust.skipped, []);
});

test("H3 series: límites de ocurrencias y máximo de un año", () => {
  assert.throws(() =>
    planSeriesOccurrences({
      frequency: "daily",
      startDate: "2027-01-04",
      count: 61,
    }),
  );
  assert.throws(() =>
    planSeriesOccurrences({
      frequency: "weekly",
      startDate: "2027-01-04",
      endDate: "2028-02-01",
    }),
  );
  assert.throws(() =>
    planSeriesOccurrences({
      frequency: "daily",
      startDate: "2027-01-04",
      count: 4,
      maxOccurrences: 3,
    }),
  );
  assert.throws(() =>
    planSeriesOccurrences({
      frequency: "daily",
      startDate: "2027-01-04",
    }),
  );
  // 60 ocurrencias semanales en 1 año no caben: el límite de 1 año manda.
  assert.throws(() =>
    planSeriesOccurrences({
      frequency: "weekly",
      startDate: "2027-01-04",
      count: 60,
    }),
  );
  const monthly = planSeriesOccurrences({
    frequency: "monthly",
    startDate: "2027-01-15",
    count: 12,
  });
  assert.equal(monthly.dates.length, 12);
  assert.equal(monthly.dates[11], "2027-12-15");
});
