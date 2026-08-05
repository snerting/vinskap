import assert from "node:assert/strict";
import test from "node:test";
import { compareDrinkPriority, estimateDrinkWindow, getDrinkStatus, normalizeBarcode, normalizeVintage } from "../lib/wine-logic";

const now = new Date("2026-08-05T12:00:00.000Z");

test("prioritizes overdue and soon windows before ready wines", () => {
  assert.equal(getDrinkStatus("2020-01", "2026-07", now), "overdue");
  assert.equal(getDrinkStatus("2020-01", "2027-02", now), "soon");
  assert.equal(getDrinkStatus("2020-01", "2028-12", now), "ready");
  assert.equal(getDrinkStatus("2027-01", "2030-12", now), "hold");
  assert.equal(getDrinkStatus(null, null, now), "unknown");

  const wines = [
    { name: "Klar", drinkStart: "2020-01", drinkEnd: "2028-12" },
    { name: "Snart", drinkStart: "2020-01", drinkEnd: "2027-02" },
    { name: "Passert", drinkStart: "2020-01", drinkEnd: "2026-07" },
  ].sort((a, b) => compareDrinkPriority(a, b, now));
  assert.deepEqual(wines.map((wine) => wine.name), ["Passert", "Snart", "Klar"]);
});

test("treats the exact six-month boundary as soon", () => {
  assert.equal(getDrinkStatus("2020-01", "2027-02", new Date("2026-08-01T00:00:00Z")), "soon");
  assert.equal(getDrinkStatus("2020-01", "2027-03", new Date("2026-08-01T00:00:00Z")), "ready");
});

test("estimates conservatively and stays honest without a year", () => {
  const riesling = estimateDrinkWindow({ vintage: "2021", wineType: "white", grapes: ["Riesling"], region: "Mosel" });
  assert.deepEqual({ start: riesling.start, end: riesling.end, confidence: riesling.confidence }, { start: "2023-01", end: "2029-12", confidence: "medium" });
  const unknown = estimateDrinkWindow({ vintage: "NV", wineType: "sparkling" });
  assert.equal(unknown.start, null);
  assert.equal(unknown.confidence, "low");
  assert.match(unknown.explanation, /ikke nok grunnlag/i);
});

test("normalizes vintage labels and validates EAN checksums", () => {
  assert.equal(normalizeVintage("nv"), "NV");
  assert.equal(normalizeVintage(""), "Ukjent");
  assert.equal(normalizeVintage(2020), "2020");
  assert.throws(() => normalizeVintage("1899"));
  assert.equal(normalizeBarcode("7090 0575 3001 1"), "7090057530011");
  assert.equal(normalizeBarcode("7090057530010"), null);
});
