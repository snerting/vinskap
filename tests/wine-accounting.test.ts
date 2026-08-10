import assert from "node:assert/strict";
import test from "node:test";
import { buildAccountingTimeline, filterAccountingTimeline } from "../lib/wine-accounting";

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

