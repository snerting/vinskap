import assert from "node:assert/strict";
import test from "node:test";
import {
  canDrinkWithoutFood,
  matchesFoodFilters,
  normalizeFoodPairings,
  normalizeServingStyle,
} from "../lib/wine-profile";

test("food filters use AND logic across all selected categories", () => {
  const pairings = normalizeFoodPairings(["red_meat", "fish", "cheese"]);

  assert.equal(matchesFoodFilters(pairings, "with_food", ["red_meat", "fish"], false), true);
  assert.equal(matchesFoodFilters(pairings, "with_food", ["red_meat", "vegetables"], false), false);
});

test("without-food filter accepts only wines that work alone", () => {
  assert.equal(canDrinkWithoutFood("without_food"), true);
  assert.equal(canDrinkWithoutFood("with_or_without_food"), true);
  assert.equal(canDrinkWithoutFood("with_food"), false);
  assert.equal(matchesFoodFilters(["fish"], "with_food", ["fish"], true), false);
});

test("profile normalization removes unknown categories and invalid serving styles", () => {
  assert.deepEqual(normalizeFoodPairings(["fish", "unknown", "fish", "cheese"]), ["fish", "cheese"]);
  assert.equal(normalizeServingStyle("anything"), "unknown");
});
