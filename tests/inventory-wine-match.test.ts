import assert from "node:assert/strict";
import test from "node:test";
import { rankInventoryWineMatches } from "../lib/inventory-wine-match";
import type { WineCandidate } from "../lib/wine-identification";

function candidate(overrides: Partial<WineCandidate> = {}): WineCandidate {
  return {
    candidateId: "candidate-1",
    name: "La Vouivre",
    producer: "Domaine des Carlines",
    vintageYear: 2022,
    wineType: "white",
    country: "France",
    region: "Jura",
    appellation: null,
    grapes: ["Chardonnay", "Savagnin"],
    alcoholPercent: null,
    bottleSizeMl: null,
    drinkFromYear: null,
    drinkToYear: null,
    peakPeriod: null,
    storageAdvice: null,
    storageTemperatureC: null,
    servingTemperatureC: null,
    foodPairings: [],
    servingStyle: "unknown",
    servingAdvice: null,
    aromas: [],
    flavors: [],
    tastingNote: null,
    confidence: "high",
    confidenceReasons: [],
    conflicts: [],
    warnings: [],
    fieldClaims: [],
    ...overrides,
    vinmonopoletPriceNok: overrides.vinmonopoletPriceNok ?? null,
  };
}

const wines = [
  { vintageId: "matching", name: "La Vouivre", producer: "Domaine des Carlines", vintage: "2022", country: "France", region: "Jura", availableCount: 2 },
  { vintageId: "wrong-vintage", name: "La Vouivre", producer: "Domaine des Carlines", vintage: "2019", country: "France", region: "Jura", availableCount: 1 },
  { vintageId: "unrelated", name: "Barolo Classico", producer: "Produttore", vintage: "2022", country: "France", region: "Jura", availableCount: 4 },
  { vintageId: "empty", name: "La Vouivre", producer: "Domaine des Carlines", vintage: "2022", country: "France", region: "Jura", availableCount: 0 },
];

test("ranks the matching in-stock wine first and excludes empty stock", () => {
  const matches = rankInventoryWineMatches(wines, [candidate()]);
  assert.equal(matches[0]?.wine.vintageId, "matching");
  assert.equal(matches.some((match) => match.wine.vintageId === "empty"), false);
  assert.equal(matches.some((match) => match.wine.vintageId === "unrelated"), false);
});

test("does not suggest a wine from name-free uncertain identification", () => {
  const matches = rankInventoryWineMatches(wines, [candidate({ name: null, producer: null, vintageYear: null, country: null, region: null })]);
  assert.deepEqual(matches, []);
});

test("does not suggest a different wine from the same producer", () => {
  const matches = rankInventoryWineMatches(wines, [candidate({ name: "Le Calvaire", producer: "Domaine des Carlines" })]);
  assert.deepEqual(matches, []);
});
