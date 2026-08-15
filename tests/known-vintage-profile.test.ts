import assert from "node:assert/strict";
import test from "node:test";

import { cloneKnownVintageProfile } from "../lib/known-vintage-profile";

test("clones a selected known vintage profile for a newly created vintage", () => {
  const profile = cloneKnownVintageProfile({
    foodPairingsJson: '["lam","vilt"]',
    servingStyle: "decant",
    servingAdvice: "Luft i én time.",
    aromasJson: '["solbær","sedertre"]',
    flavorsJson: '["mørke bær","krydder"]',
    tastingNote: "Fast og konsentrert.",
    storageAdvice: "Lagres mørkt og stabilt.",
    storageTemperatureMinC: 10,
    storageTemperatureMaxC: 14,
    servingTemperatureMinC: 16,
    servingTemperatureMaxC: 18,
    profileSource: "openai",
    aiManualFieldsJson: JSON.stringify([
      "vintage",
      "drinkStart",
      "foodPairings",
      "servingAdvice",
      "storageTemperatureMinC",
      "foodPairings",
      "notAField",
    ]),
  });

  assert.deepEqual(profile, {
    foodPairingsJson: '["lam","vilt"]',
    servingStyle: "decant",
    servingAdvice: "Luft i én time.",
    aromasJson: '["solbær","sedertre"]',
    flavorsJson: '["mørke bær","krydder"]',
    tastingNote: "Fast og konsentrert.",
    storageAdvice: "Lagres mørkt og stabilt.",
    storageTemperatureMinC: 10,
    storageTemperatureMaxC: 14,
    servingTemperatureMinC: 16,
    servingTemperatureMaxC: 18,
    profileSource: "openai",
    aiManualFields: ["foodPairings", "servingAdvice", "storageTemperatureMinC"],
  });
});

test("treats malformed manual-field metadata as no inherited overrides", () => {
  const profile = cloneKnownVintageProfile({
    foodPairingsJson: "[]",
    servingStyle: "unknown",
    servingAdvice: null,
    aromasJson: "[]",
    flavorsJson: "[]",
    tastingNote: null,
    storageAdvice: null,
    storageTemperatureMinC: null,
    storageTemperatureMaxC: null,
    servingTemperatureMinC: null,
    servingTemperatureMaxC: null,
    profileSource: "manual",
    aiManualFieldsJson: "not-json",
  });

  assert.deepEqual(profile.aiManualFields, []);
});
