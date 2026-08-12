import assert from "node:assert/strict";
import test from "node:test";
import {
  WineIdentificationError,
  publicIdentificationError,
  requestWineIdentification,
  type IdentifyWineInput,
} from "../lib/openai-wine-identification";
import {
  WINE_IDENTIFICATION_SCHEMA_VERSION,
  normalizeWineIdentification,
  resolveCachedIdentification,
  type WineIdentification,
} from "../lib/wine-identification";

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    candidateId: "model-candidate",
    producer: "Domaine Test",
    name: "Cuvée Étiquette",
    vintageYear: 2021,
    country: "Frankrike",
    region: "Bourgogne",
    appellation: "Bourgogne AOC",
    grapes: ["Pinot Noir"],
    wineType: "red",
    alcoholPercent: 13,
    bottleSizeMl: 750,
    drinkFromYear: 2024,
    drinkToYear: 2030,
    peakPeriod: { fromYear: 2026, toYear: 2029 },
    storageAdvice: "Oppbevares mørkt og rolig med stabil temperatur.",
    storageTemperatureC: { minC: 10, maxC: 12 },
    servingTemperatureC: { minC: 14, maxC: 16 },
    foodPairings: ["poultry", "vegetables", "cheese"],
    servingStyle: "with_or_without_food",
    servingAdvice: "Fungerer både alene og til fugl eller soppretter.",
    aromas: ["kirsebær", "fiol"],
    flavors: ["røde bær", "mildt krydder"],
    tastingNote: "Elegant og frisk med fine tanniner.",
    confidence: "high",
    confidenceReasons: ["Produsent og cuvée er tydelig lesbare."],
    fieldClaims: [{ field: "producer", value: "Domaine Test", origin: "label", sourceIds: [] }],
    conflicts: [],
    warnings: [],
    ...overrides,
  };
}

function identification(status: WineIdentification["status"], candidates: unknown[] = []) {
  return {
    schemaVersion: WINE_IDENTIFICATION_SCHEMA_VERSION,
    status,
    visibleLabelFacts: [{ field: "producer", value: "Domaine Test", imageType: "front" }],
    candidates,
    sources: [],
    warnings: [],
    missingInformation: [],
  };
}

function apiResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }],
  }), { status, headers: { "content-type": "application/json" } });
}

function input(fetchImplementation: typeof fetch): IdentifyWineInput {
  return {
    apiKey: "test-key-never-log",
    barcode: "7090057530011",
    images: [
      { bytes: new Uint8Array([1, 2, 3]).buffer, mimeType: "image/jpeg", labelType: "front" },
      { bytes: new Uint8Array([4, 5, 6]).buffer, mimeType: "image/jpeg", labelType: "back" },
    ],
    safetyIdentifier: "wine_test",
    fetchImplementation,
  };
}

test("accepts a valid identified response without fallback", async () => {
  let requestBody = "";
  let calls = 0;
  const result = await requestWineIdentification(input(async (_url, init) => {
    calls += 1;
    requestBody = String(init?.body);
    return apiResponse(identification("identified", [candidate()]));
  }));
  assert.equal(calls, 1);
  assert.equal(result.usedFallback, false);
  assert.equal(result.identification.candidates[0].candidateId.startsWith("wine_"), true);
  assert.deepEqual(result.identification.candidates[0].foodPairings, ["poultry", "vegetables", "cheese"]);
  assert.equal(result.identification.candidates[0].servingStyle, "with_or_without_food");
  assert.deepEqual(result.identification.candidates[0].storageTemperatureC, { minC: 10, maxC: 12 });
  assert.deepEqual(result.identification.candidates[0].servingTemperatureC, { minC: 14, maxC: 16 });
  assert.match(requestBody, /norsk bokmål/i);
  assert.match(requestBody, /storageTemperatureC/);
  assert.match(requestBody, /servingTemperatureC/);
  assert.match(requestBody, /Etikettbilder.*aldri.*kilder/);
  assert.match(requestBody, /kun inneholde nettsider eller dokumenter hentet fra internett/);
});

test("identifies from one front label without presenting an internal session as a barcode", async () => {
  let requestBody: Record<string, unknown> | null = null;
  const labelOnlyInput: IdentifyWineInput = {
    ...input(async (_url, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return apiResponse(identification("identified", [candidate()]));
    }),
    barcode: null,
    images: [{ bytes: new Uint8Array([1, 2, 3]).buffer, mimeType: "image/jpeg", labelType: "front" }],
  };

  const result = await requestWineIdentification(labelOnlyInput);
  assert.equal(result.identification.status, "identified");
  const serialized = JSON.stringify(requestBody);
  assert.match(serialized, /Strekkode: ikke tilgjengelig/);
  assert.doesNotMatch(serialized, /label-session|labelSessionId/i);
  assert.equal((serialized.match(/input_image/g) ?? []).length, 1);
});

test("keeps front and back required when a barcode is available", async () => {
  let calls = 0;
  const barcodeInput: IdentifyWineInput = {
    ...input(async () => {
      calls += 1;
      return apiResponse(identification("identified", [candidate()]));
    }),
    images: [{ bytes: new Uint8Array([1, 2, 3]).buffer, mimeType: "image/jpeg", labelType: "front" }],
  };

  await assert.rejects(
    requestWineIdentification(barcodeInput),
    (error: unknown) => error instanceof WineIdentificationError && error.status === 400 && /front- og baketikett/.test(error.message),
  );
  assert.equal(calls, 0);
});

test("requires a front label when no barcode is available", async () => {
  const labelOnlyInput: IdentifyWineInput = {
    ...input(async () => apiResponse(identification("identified", [candidate()]))),
    barcode: null,
    images: [{ bytes: new Uint8Array([1, 2, 3]).buffer, mimeType: "image/jpeg", labelType: "extra" }],
  };

  await assert.rejects(
    requestWineIdentification(labelOnlyInput),
    (error: unknown) => error instanceof WineIdentificationError && error.status === 400 && /frontetiketten/.test(error.message),
  );
});

test("keeps multiple candidates as an array", async () => {
  const result = await requestWineIdentification(input(async () => apiResponse(identification("ambiguous", [
    candidate({ confidence: "medium" }),
    candidate({ producer: "Domaine Alternativ", name: "Cuvée To", vintageYear: 2020, confidence: "medium" }),
  ]))));
  assert.equal(result.identification.candidates.length, 2);
});

test("handles insufficient_image and not_found without an automatic fallback", async () => {
  for (const status of ["insufficient_image", "not_found"] as const) {
    let calls = 0;
    const result = await requestWineIdentification(input(async () => {
      calls += 1;
      return apiResponse(identification(status));
    }));
    assert.equal(result.identification.status, status);
    assert.equal(calls, 1);
  }
});

test("maps timeout and rate limits to controlled errors", async () => {
  await assert.rejects(
    requestWineIdentification(input(async () => { throw new DOMException("timed out", "TimeoutError"); })),
    (error: unknown) => error instanceof WineIdentificationError && error.code === "timeout" && error.status === 504,
  );
  await assert.rejects(
    requestWineIdentification(input(async () => new Response("{}", { status: 429, headers: { "retry-after": "12" } }))),
    (error: unknown) => error instanceof WineIdentificationError && error.code === "rate_limited" && error.retryAfter === 12,
  );
});

test("uses Terra at most once for invalid structure or low confidence", async () => {
  const models: string[] = [];
  let calls = 0;
  const result = await requestWineIdentification(input(async (_url, init) => {
    calls += 1;
    models.push(String(JSON.parse(String(init?.body)).model));
    if (calls === 1) return apiResponse({ invalid: true });
    return apiResponse(identification("identified", [candidate()]));
  }));
  assert.equal(calls, 2);
  assert.deepEqual(models, ["gpt-5.6-luna", "gpt-5.6-terra"]);
  assert.equal(result.usedFallback, true);

  calls = 0;
  await requestWineIdentification(input(async () => {
    calls += 1;
    return apiResponse(identification("identified", [candidate({ confidence: calls === 1 ? "low" : "high" })]));
  }));
  assert.equal(calls, 2);
});

test("keeps the uncertain primary result when the optional fallback is unavailable", async () => {
  let calls = 0;
  const result = await requestWineIdentification(input(async () => {
    calls += 1;
    if (calls === 1) return apiResponse(identification("identified", [candidate({ confidence: "low" })]));
    return new Response("{}", { status: 429 });
  }));
  assert.equal(calls, 2);
  assert.equal(result.usedFallback, false);
  assert.equal(result.identification.candidates[0].confidence, "low");
  assert.match(result.identification.warnings.join(" "), /usikre/);
});

test("cache hits skip the OpenAI callback", async () => {
  const cached = await normalizeWineIdentification(identification("identified", [candidate()]));
  let calls = 0;
  const result = await resolveCachedIdentification(cached, async () => {
    calls += 1;
    return cached;
  });
  assert.equal(result.cached, true);
  assert.equal(calls, 0);
});

test("public errors never echo a secret from an unknown failure", () => {
  const result = publicIdentificationError(new Error("OPENAI_API_KEY=test-key-never-log"));
  assert.doesNotMatch(result.error, /test-key-never-log|OPENAI_API_KEY/);
});
