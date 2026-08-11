import assert from "node:assert/strict";
import test from "node:test";
import {
  accountingDateInTimeZone,
  buildAccountingActivities,
  buildAccountingTimeline,
  filterAccountingActivities,
  filterAccountingTimeline,
  layoutAccountingActivityMarkers,
  type AccountingActivityRow,
} from "../lib/wine-accounting";

function activityRow(overrides: Partial<AccountingActivityRow> = {}): AccountingActivityRow {
  return {
    kind: "added",
    date: "2026-08-10",
    vintageId: "v1",
    productId: "p1",
    name: "Alfavinen",
    producer: "Produsent A",
    vintage: "2020",
    wineType: "red",
    imageUrl: "/etikett.jpg",
    actorName: "Ada",
    quantity: 1,
    valueNokOre: 10_000,
    unpricedQuantity: 0,
    ...overrides,
  };
}

test("builds a continuous monthly inventory and consumption timeline", () => {
  const points = buildAccountingTimeline([
    { month: "2026-05", addedValueNokOre: 50_000, consumedValueNokOre: 0, removedValueNokOre: 0 },
    { month: "2026-07", addedValueNokOre: 20_000, consumedValueNokOre: 15_000, removedValueNokOre: 0 },
    { month: "2026-08", addedValueNokOre: 0, consumedValueNokOre: 0, removedValueNokOre: 5_000 },
  ], "2026-08");

  assert.deepEqual(points.map((point) => [point.month, point.inventoryValueNokOre, point.consumedValueNokOre]), [
    ["2026-05", 50_000, 0],
    ["2026-06", 50_000, 0],
    ["2026-07", 55_000, 15_000],
    ["2026-08", 50_000, 0],
  ]);
});

test("filters timeline by common accounting periods", () => {
  const points = buildAccountingTimeline([
    { month: "2025-08", addedValueNokOre: 10_000, consumedValueNokOre: 0, removedValueNokOre: 0 },
  ], "2026-08");

  assert.equal(filterAccountingTimeline(points, "all", "2026-08").length, 13);
  assert.deepEqual(filterAccountingTimeline(points, "6m", "2026-08").map((point) => point.month), [
    "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08",
  ]);
  assert.deepEqual(filterAccountingTimeline(points, "year", "2026-08").map((point) => point.month), [
    "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08",
  ]);
});

test("groups the same wine and activity date once with quantities, values and actors", () => {
  const activities = buildAccountingActivities([
    activityRow({ quantity: 2, valueNokOre: 20_000 }),
    activityRow({ actorName: "Bjørn", quantity: 1, valueNokOre: 0, unpricedQuantity: 1 }),
  ]);

  assert.equal(activities.length, 1);
  assert.deepEqual(activities[0], {
    id: "added:2026-08-10",
    kind: "added",
    date: "2026-08-10",
    actors: ["Ada", "Bjørn"],
    quantity: 3,
    valueNokOre: 20_000,
    unpricedQuantity: 1,
    wines: [{
      vintageId: "v1",
      productId: "p1",
      name: "Alfavinen",
      producer: "Produsent A",
      vintage: "2020",
      wineType: "red",
      imageUrl: "/etikett.jpg",
      actors: ["Ada", "Bjørn"],
      quantity: 3,
      valueNokOre: 20_000,
      unpricedQuantity: 1,
    }],
  });
});

test("keeps wines, vintages, dates and activity kinds distinct with stable sorting", () => {
  const activities = buildAccountingActivities([
    activityRow({ kind: "consumed", name: "Alfavinen", date: "2026-08-10" }),
    activityRow(),
    activityRow({ vintageId: "v2", productId: "p1", name: "Alfavinen", vintage: "2021" }),
    activityRow({ vintageId: "v3", productId: "p2", name: "Betavinen", vintage: "NV" }),
    activityRow({ date: "2026-08-09" }),
  ]);

  assert.deepEqual(activities.map((activity) => activity.id), [
    "added:2026-08-09",
    "added:2026-08-10",
    "consumed:2026-08-10",
  ]);
  assert.deepEqual(activities[1].wines.map((wine) => [wine.name, wine.vintage]), [
    ["Alfavinen", "2020"],
    ["Alfavinen", "2021"],
    ["Betavinen", "NV"],
  ]);
});

test("retains zero-price activity and ignores malformed rows", () => {
  const activities = buildAccountingActivities([
    activityRow({ valueNokOre: 0, unpricedQuantity: 1 }),
    activityRow({ date: "2026-02-30" }),
    activityRow({ kind: "unknown" as "added" }),
    activityRow({ quantity: 0 }),
    activityRow({ vintageId: "" }),
  ]);

  assert.equal(activities.length, 1);
  assert.equal(activities[0].valueNokOre, 0);
  assert.equal(activities[0].unpricedQuantity, 1);
});

test("filters activity to the months visible in the accounting chart", () => {
  const activities = buildAccountingActivities([
    activityRow({ date: "2026-06-30" }),
    activityRow({ date: "2026-07-01" }),
    activityRow({ date: "2026-08-31" }),
    activityRow({ date: "2026-09-01" }),
  ]);
  const visiblePoints = buildAccountingTimeline([
    { month: "2026-07", addedValueNokOre: 1, consumedValueNokOre: 0, removedValueNokOre: 0 },
  ], "2026-08");

  assert.deepEqual(filterAccountingActivities(activities, visiblePoints).map((activity) => activity.date), [
    "2026-07-01",
    "2026-08-31",
  ]);
});

test("converts stored UTC activity timestamps to Norwegian calendar dates across DST", () => {
  assert.equal(accountingDateInTimeZone("2026-01-10 23:30:00"), "2026-01-11");
  assert.equal(accountingDateInTimeZone("2026-08-10T21:30:00.000Z"), "2026-08-10");
  assert.equal(accountingDateInTimeZone("2026-08-10 22:00:00"), "2026-08-11");
  assert.equal(accountingDateInTimeZone("ikke-en-dato"), "");
});

test("dodges dense accounting markers into separate reachable rows", () => {
  assert.deepEqual(layoutAccountingActivityMarkers([
    { id: "first", x: 100 },
    { id: "second", x: 120 },
    { id: "third", x: 170 },
    { id: "fourth", x: 190 },
  ], 66), [
    { id: "first", x: 100, row: 0 },
    { id: "second", x: 120, row: 1 },
    { id: "third", x: 170, row: 0 },
    { id: "fourth", x: 190, row: 1 },
  ]);
});
