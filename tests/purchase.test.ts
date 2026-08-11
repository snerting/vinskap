import assert from "node:assert/strict";
import test from "node:test";
import {
  formatPurchasePriceInput,
  isPartialPurchasePrice,
  isValidPurchaseDate,
  isValidPurchasePrice,
  parsePurchasePriceOre,
  stableMiddayTimestamp,
  todayInTimeZone,
  todayInputDate,
} from "../lib/purchase";

test("stored purchase prices format for editing and round-trip to exact ore", () => {
  for (const [ore, input] of [[0, ""], [100, "1,00"], [34_990, "349,90"], [9_999_999, "99999,99"]] as const) {
    assert.equal(formatPurchasePriceInput(ore), input);
    assert.equal(parsePurchasePriceOre(input), ore);
  }
});

test("purchase price converts exact NOK text to integer øre", () => {
  assert.equal(parsePurchasePriceOre(""), 0);
  assert.equal(parsePurchasePriceOre(undefined), 0);
  assert.equal(parsePurchasePriceOre("1"), 100);
  assert.equal(parsePurchasePriceOre("1,2"), 120);
  assert.equal(parsePurchasePriceOre("1.23"), 123);
  assert.equal(parsePurchasePriceOre("99999,99"), 9_999_999);
});

test("purchase price rejects zero and values outside the field limits", () => {
  for (const value of ["0", "0,00", "-1", "100000", "1,234", "1e3", "kr 10", "1 000", 0]) {
    assert.equal(parsePurchasePriceOre(value), null, String(value));
  }
  assert.equal(isValidPurchasePrice(""), true);
  assert.equal(isValidPurchasePrice("0"), false);
  assert.equal(isValidPurchasePrice("99,90"), true);
});

test("partial purchase price validation permits typing without exceeding limits", () => {
  for (const value of ["", "1", "99999", "1,", "1,2", "1.23"]) {
    assert.equal(isPartialPurchasePrice(value), true, value);
  }
  for (const value of [",", "100000", "1,234", "-1", "1e2"]) {
    assert.equal(isPartialPurchasePrice(value), false, value);
  }
});

test("purchase dates are real ISO calendar dates", () => {
  assert.equal(isValidPurchaseDate("2026-08-07"), true);
  assert.equal(isValidPurchaseDate("2024-02-29"), true);
  assert.equal(isValidPurchaseDate("2026-02-29"), false);
  assert.equal(isValidPurchaseDate("2026-02-30"), false);
  assert.equal(isValidPurchaseDate("07.08.2026"), false);
  assert.equal(todayInputDate(new Date(2026, 7, 7, 23, 30)), "2026-08-07");
  assert.equal(todayInTimeZone("Europe/Oslo", new Date("2026-08-07T22:30:00.000Z")), "2026-08-08");
  assert.equal(stableMiddayTimestamp("2026-08-07"), "2026-08-07T12:00:00.000Z");
  assert.equal(stableMiddayTimestamp("2026-02-30"), null);
});
