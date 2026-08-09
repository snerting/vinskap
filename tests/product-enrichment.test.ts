import assert from "node:assert/strict";
import test from "node:test";
import {
  PRODUCT_ENRICHMENT_PROMPT_VERSION,
  requestProductEnrichment,
} from "../lib/openai-product-enrichment";
import type { ProductSuggestion } from "../lib/product-provider";

const product: ProductSuggestion = {
  barcode: "7090057530011",
  name: "Testvin",
  producer: "Testprodusent",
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

test("targeted enrichment requests only missing fields and requires Norwegian output", async () => {
  let requestBody: Record<string, unknown> | null = null;
  const result = await requestProductEnrichment({
    apiKey: "test-key",
    model: "gpt-5.6-luna",
    product,
    missingFields: ["country", "region", "grapes"],
    safetyIdentifier: "wine_lookup_test",
    fetchImplementation: async (_url, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        status: "completed",
        output: [
          { type: "web_search_call", action: { sources: [{ url: "https://producer.example/wine", title: "Technical sheet" }] } },
          {
            type: "message",
            content: [{
              type: "output_text",
              text: JSON.stringify({
                schemaVersion: "wine-barcode-enrichment.v1",
                name: null,
                producer: null,
                wineType: null,
                country: "Frankrike",
                region: "Loire",
                grapes: ["Chenin Blanc"],
                imageUrl: null,
              }),
            }],
          },
        ],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  const serialized = JSON.stringify(requestBody);
  assert.match(serialized, new RegExp(PRODUCT_ENRICHMENT_PROMPT_VERSION.replaceAll(".", "\\.")));
  assert.match(serialized, /Manglende felt: country, region, grapes/);
  assert.match(serialized, /norsk bokmål/i);
  assert.match(serialized, /Eksisterende felt er låst/);
  assert.match(serialized, /web_search_call\.action\.sources/);
  assert.equal(result.values.country, "Frankrike");
  assert.deepEqual(result.values.grapes, ["Chenin Blanc"]);
  assert.deepEqual(result.sources, [{ url: "https://producer.example/wine", title: "Technical sheet" }]);
});
