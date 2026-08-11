import assert from "node:assert/strict";
import test from "node:test";
import {
  PRODUCT_AI_MANUAL_FIELD_NAMES,
  VINTAGE_AI_MANUAL_FIELD_NAMES,
  appendChangedAiManualFields,
  isFieldManuallyOverridden,
  parseAiManualFields,
} from "../lib/ai-manual-overrides";

test("parses only unique, allowed manual override fields", () => {
  assert.deepEqual(
    parseAiManualFields(
      '["name","grapes","name","notAField",42,null]',
      PRODUCT_AI_MANUAL_FIELD_NAMES,
    ),
    ["name", "grapes"],
  );
  assert.deepEqual(parseAiManualFields("not json", PRODUCT_AI_MANUAL_FIELD_NAMES), []);
  assert.deepEqual(parseAiManualFields('{"name":true}', PRODUCT_AI_MANUAL_FIELD_NAMES), []);
  assert.deepEqual(parseAiManualFields(null, PRODUCT_AI_MANUAL_FIELD_NAMES), []);
});

test("appends changed fields for AI records without removing earlier overrides", () => {
  const result = appendChangedAiManualFields({
    existingFields: ["tastingNote"],
    allowedFields: VINTAGE_AI_MANUAL_FIELD_NAMES,
    stored: {
      drinkStart: "2026-01",
      drinkEnd: "2030-12",
      tastingNote: "AI note",
      aromas: ["solbær", "sedertre"],
    },
    submitted: {
      drinkStart: " 2026-01 ",
      drinkEnd: "2032-12",
      tastingNote: "AI note",
      aromas: ["solbær", "sedertre"],
    },
    aiGenerated: true,
  });

  assert.deepEqual(result, ["tastingNote", "drinkEnd"]);
  assert.equal(isFieldManuallyOverridden(result, "tastingNote"), true);
  assert.equal(isFieldManuallyOverridden(result, "drinkStart"), false);
});

test("treats normalized blank values as equal and ignores omitted fields", () => {
  assert.deepEqual(appendChangedAiManualFields({
    existingFields: [],
    allowedFields: PRODUCT_AI_MANUAL_FIELD_NAMES,
    stored: { producer: null, country: "Frankrike" },
    submitted: { producer: "   " },
    aiGenerated: true,
  }), []);
});

test("does not append changes for records without AI origin", () => {
  assert.deepEqual(appendChangedAiManualFields({
    existingFields: ["name", "name"],
    allowedFields: PRODUCT_AI_MANUAL_FIELD_NAMES,
    stored: { name: "Old name", region: "Bordeaux" },
    submitted: { name: "New name", region: "Burgund" },
    aiGenerated: false,
  }), ["name"]);
});
