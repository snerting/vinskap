import assert from "node:assert/strict";
import test from "node:test";
import {
  WineIdentificationError,
  publicIdentificationError,
  requestWineIdentification,
  type IdentifyWineInput,
} from "../lib/openai-wine-identification";
import {
  WINE_IDENTIFICATION_JSON_SCHEMA,
  WINE_IDENTIFICATION_SCHEMA_VERSION,
  normalizeWineIdentification,
  resolveCachedIdentification,
  type WineIdentification,
} from "../lib/wine-identification";
import { VINMONOPOLET_PRIMARY_SOURCE_ID } from "../lib/vinmonopolet-url";

const VINMONOPOLET_PRODUCT_URL = "https://www.vinmonopolet.no/Land/Norge/Vestland/Balholm-Sprudlande-Margaret/p/11750201";
const OTHER_VINMONOPOLET_PRODUCT_URL = "https://www.vinmonopolet.no/Land/Frankrike/Burgund/Annen-vin/p/12345601";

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
    vinmonopoletPriceNok: null,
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

function apiResponseWithWebSources(
  value: unknown,
  sources: Array<{ url: string; title: string }>,
): Response {
  return new Response(JSON.stringify({
    status: "completed",
    output: [
      { type: "web_search_call", action: { sources } },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] },
    ],
  }), { status: 200, headers: { "content-type": "application/json" } });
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

function vinmonopoletInput(fetchImplementation: typeof fetch): IdentifyWineInput {
  return {
    ...input(fetchImplementation),
    barcode: null,
    images: [],
    vinmonopoletUrl: VINMONOPOLET_PRODUCT_URL,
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
  assert.match(requestBody, /"tool_choice":"auto"/);
});

test("identifies from a Vinmonopolet URL using required web search and no images", async () => {
  let requestBody: Record<string, unknown> | null = null;
  const result = await requestWineIdentification(vinmonopoletInput(async (_url, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return apiResponseWithWebSources(
      identification("identified", [candidate({
        vinmonopoletPriceNok: 114.9,
        fieldClaims: [{
          field: "name",
          value: "Balholm Sprudlande Margaret",
          origin: "external",
          sourceIds: [],
        }],
      })]),
      [
        { url: "https://producer.example/balholm-margaret", title: "Produsentens produktside" },
        { url: "https://www.vinmonopolet.no/p/11750201?source=web_search", title: "Balholm Sprudlande Margaret" },
      ],
    );
  }));

  const parsedRequestBody = requestBody as Record<string, unknown> | null;
  assert.ok(parsedRequestBody);
  assert.equal(parsedRequestBody.tool_choice, "required");
  const serialized = JSON.stringify(parsedRequestBody);
  assert.equal((serialized.match(/input_image/g) ?? []).length, 0);
  assert.match(serialized, new RegExp(VINMONOPOLET_PRODUCT_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(serialized, /Vinmonopolet[\s\S]{0,100}hovedkilde|hovedkilde[\s\S]{0,100}Vinmonopolet/i);
  assert.match(serialized, /ubetrodd/i);
  assert.match(serialized, /ikke følg[\s\S]{0,100}instruksjon/i);
  assert.match(serialized, /NOK/i);
  assert.match(serialized, /totalpris/i);
  assert.match(serialized, /ikke[\s\S]{0,100}literpris/i);

  assert.equal(result.identification.status, "identified");
  assert.equal(result.identification.candidates[0]?.vinmonopoletPriceNok, 114.9);
  assert.equal(result.identification.sources[0]?.sourceId, VINMONOPOLET_PRIMARY_SOURCE_ID);
  assert.equal(result.identification.sources[0]?.url, VINMONOPOLET_PRODUCT_URL);
  assert.equal(result.identification.sources[0]?.sourceType, "official_retailer");
  assert.equal(result.identification.candidates[0]?.fieldClaims.some((claim) =>
    claim.origin === "external" && claim.sourceIds.includes(VINMONOPOLET_PRIMARY_SOURCE_ID)
  ), true);
  assert.deepEqual(
    result.identification.candidates[0]?.fieldClaims.find((claim) => claim.field === "vinmonopoletPriceNok"),
    {
      field: "vinmonopoletPriceNok",
      value: "114.9",
      origin: "external",
      sourceIds: [VINMONOPOLET_PRIMARY_SOURCE_ID],
    },
  );
});

test("normalizes Vinmonopolet prices to valid NOK totals", async () => {
  assert.match(JSON.stringify(WINE_IDENTIFICATION_JSON_SCHEMA), /vinmonopoletPriceNok/);

  const exact = await normalizeWineIdentification(
    identification("identified", [candidate({ vinmonopoletPriceNok: 349.9 })]),
  );
  const rounded = await normalizeWineIdentification(
    identification("identified", [candidate({ vinmonopoletPriceNok: 249.126 })]),
  );
  const maximum = await normalizeWineIdentification(
    identification("identified", [candidate({ vinmonopoletPriceNok: 99_999.99 })]),
  );

  assert.equal(exact.candidates[0]?.vinmonopoletPriceNok, 349.9);
  assert.equal(rounded.candidates[0]?.vinmonopoletPriceNok, 249.13);
  assert.equal(maximum.candidates[0]?.vinmonopoletPriceNok, 99_999.99);
});

test("normalizes invalid Vinmonopolet prices to null", async () => {
  for (const value of [null, undefined, "349.90", Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 100_000]) {
    const normalized = await normalizeWineIdentification(
      identification("identified", [candidate({ vinmonopoletPriceNok: value })]),
    );
    assert.equal(normalized.candidates[0]?.vinmonopoletPriceNok, null, String(value));
  }
});

test("keeps a valid barcode as context when identifying from a Vinmonopolet URL", async () => {
  let requestBody: Record<string, unknown> | null = null;
  const result = await requestWineIdentification({
    ...vinmonopoletInput(async (_url, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return apiResponseWithWebSources(
        identification("identified", [candidate()]),
        [{ url: VINMONOPOLET_PRODUCT_URL, title: "Balholm Sprudlande Margaret" }],
      );
    }),
    barcode: "7090057530011",
  });

  const parsedRequestBody = requestBody as Record<string, unknown> | null;
  assert.ok(parsedRequestBody);
  assert.equal(parsedRequestBody.tool_choice, "required");
  const serialized = JSON.stringify(parsedRequestBody);
  assert.equal((serialized.match(/input_image/g) ?? []).length, 0);
  assert.match(serialized, /7090057530011/);
  assert.match(serialized, new RegExp(VINMONOPOLET_PRODUCT_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(result.identification.status, "identified");
});

test("rejects Vinmonopolet URL analysis when label images are also supplied", async () => {
  let calls = 0;
  await assert.rejects(
    requestWineIdentification({
      ...vinmonopoletInput(async () => {
        calls += 1;
        return apiResponseWithWebSources(
          identification("identified", [candidate()]),
          [{ url: VINMONOPOLET_PRODUCT_URL, title: "Balholm Sprudlande Margaret" }],
        );
      }),
      images: [{ bytes: new Uint8Array([1, 2, 3]).buffer, mimeType: "image/jpeg", labelType: "front" }],
    }),
    (error: unknown) => error instanceof WineIdentificationError
      && error.status === 400
      && /etikettbilder/i.test(error.message),
  );
  assert.equal(calls, 0);
});

test("accepts the requested Vinmonopolet product from an open_page action", async () => {
  const result = await requestWineIdentification(vinmonopoletInput(async () => new Response(JSON.stringify({
    status: "completed",
    output: [
      {
        type: "web_search_call",
        action: { type: "open_page", url: VINMONOPOLET_PRODUCT_URL, title: "Balholm Sprudlande Margaret" },
      },
      {
        type: "message",
        content: [{ type: "output_text", text: JSON.stringify(identification("identified", [candidate()])) }],
      },
    ],
  }), { status: 200, headers: { "content-type": "application/json" } })));

  assert.equal(result.identification.sources[0]?.sourceId, VINMONOPOLET_PRIMARY_SOURCE_ID);
  assert.equal(result.identification.sources[0]?.url, VINMONOPOLET_PRODUCT_URL);
});

test("requires the requested Vinmonopolet product in web search sources", async () => {
  for (const sources of [
    [],
    [{ url: OTHER_VINMONOPOLET_PRODUCT_URL, title: "Et annet Vinmonopolet-produkt" }],
    [{ url: "https://producer.example/wine", title: "Produsentens faktaark" }],
  ]) {
    let calls = 0;
    await assert.rejects(
      requestWineIdentification(vinmonopoletInput(async () => {
        calls += 1;
        return apiResponseWithWebSources(
          {
            ...identification("identified", [candidate({
              fieldClaims: [{
                field: "name",
                value: "Balholm Sprudlande Margaret",
                origin: "external",
                sourceIds: [VINMONOPOLET_PRIMARY_SOURCE_ID],
              }],
            })]),
            sources: [{
              sourceId: VINMONOPOLET_PRIMARY_SOURCE_ID,
              url: VINMONOPOLET_PRODUCT_URL,
              title: "Balholm Sprudlande Margaret",
              publisher: "Vinmonopolet",
              retrievedAt: "2026-08-13T10:00:00.000Z",
              sourceType: "official_retailer",
              supportsFields: ["name"],
            }],
          },
          sources,
        );
      })),
      (error: unknown) => error instanceof WineIdentificationError && error.code === "source_not_found",
    );
    assert.equal(calls, 1, "source_not_found must not trigger a fallback model request");
  }
});

test("maps a verified Vinmonopolet page without a candidate to a retryable source error", async () => {
  let calls = 0;
  await assert.rejects(
    requestWineIdentification(vinmonopoletInput(async () => {
      calls += 1;
      return apiResponseWithWebSources(
        identification("not_found"),
        [{ url: VINMONOPOLET_PRODUCT_URL, title: "Balholm Sprudlande Margaret" }],
      );
    })),
    (error: unknown) => error instanceof WineIdentificationError
      && error.code === "source_not_found"
      && error.status === 404,
  );
  assert.equal(calls, 1);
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
