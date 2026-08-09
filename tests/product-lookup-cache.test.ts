import assert from "node:assert/strict";
import test from "node:test";
import {
  PRODUCT_CACHE_ENRICHMENT_INTERVAL_MS,
  mergeMissingProductFields,
  missingProductFields,
  parseCachedProductLookup,
  shouldAttemptProductEnrichment,
  shouldRemoveProductCache,
  type ProductEnrichmentValues,
} from "../lib/product-lookup-cache";
import type { ProductSuggestion } from "../lib/product-provider";

const product: ProductSuggestion = {
  barcode: "7090057530011",
  name: "Eksisterende navn",
  producer: "",
  wineType: "red",
  country: "",
  region: "",
  grapes: [],
  imageUrl: null,
  source: "open_food_facts",
  sourceLabel: "Open Food Facts",
  sourceUrl: "https://example.com/product",
  external: true,
};

test("finds only genuinely missing cache fields", () => {
  assert.deepEqual(missingProductFields(product), ["producer", "country", "region", "grapes", "imageUrl"]);
  assert.deepEqual(missingProductFields({ ...product, wineType: "other" }), ["producer", "wineType", "country", "region", "grapes", "imageUrl"]);
});

test("waits one week between targeted enrichment attempts", () => {
  const now = Date.UTC(2026, 7, 8, 12);
  assert.equal(shouldAttemptProductEnrichment(product, new Date(now - PRODUCT_CACHE_ENRICHMENT_INTERVAL_MS + 1).toISOString(), null, now), false);
  assert.equal(shouldAttemptProductEnrichment(product, new Date(now - PRODUCT_CACHE_ENRICHMENT_INTERVAL_MS).toISOString(), null, now), true);
  assert.equal(shouldAttemptProductEnrichment(product, "2026-01-01T00:00:00.000Z", new Date(now - 60_000).toISOString(), now), false);
});

test("AI enrichment fills missing fields without overwriting existing cache data", () => {
  const enrichment: ProductEnrichmentValues = {
    name: "Et annet navn",
    producer: "Produsent AS",
    wineType: "white",
    country: "Frankrike",
    region: "Loire",
    grapes: ["Chenin Blanc"],
    imageUrl: "https://example.com/wine.jpg",
  };
  const result = mergeMissingProductFields(product, enrichment);
  assert.equal(result.product.name, "Eksisterende navn");
  assert.equal(result.product.wineType, "red");
  assert.equal(result.product.producer, "Produsent AS");
  assert.equal(result.product.country, "Frankrike");
  assert.deepEqual(result.product.grapes, ["Chenin Blanc"]);
  assert.deepEqual(result.appliedFields, ["producer", "country", "region", "grapes", "imageUrl"]);
});

test("cache rejection requires ten votes and a negative margin of at least five", () => {
  assert.equal(shouldRemoveProductCache(1, 8), false);
  assert.equal(shouldRemoveProductCache(3, 7), false);
  assert.equal(shouldRemoveProductCache(2, 8), true);
  assert.equal(shouldRemoveProductCache(10, 15), true);
  assert.equal(shouldRemoveProductCache(10, 16), true);
});

test("validates cached lookup payloads before serving them", () => {
  const lookup = parseCachedProductLookup({ kind: "found", product }, product.barcode);
  assert.equal(lookup?.kind, "found");
  assert.equal(parseCachedProductLookup({ kind: "found", product: { ...product, barcode: "123" } }, product.barcode), null);
});
