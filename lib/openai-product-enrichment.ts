import {
  PRODUCT_ENRICHABLE_FIELDS,
  type ProductEnrichableField,
  type ProductEnrichmentValues,
} from "./product-lookup-cache";
import type { ProductSuggestion } from "./product-provider";
import type { WineType } from "./wine-logic";

export const PRODUCT_ENRICHMENT_SCHEMA_VERSION = "wine-barcode-enrichment.v1";
export const PRODUCT_ENRICHMENT_PROMPT_VERSION = "wine-barcode-missing-fields.prompt.v1";
export const DEFAULT_PRODUCT_ENRICHMENT_MODEL = "gpt-5.6-luna";

export const PRODUCT_ENRICHMENT_SYSTEM_PROMPT = `${PRODUCT_ENRICHMENT_PROMPT_VERSION}
Du utfyller manglende produktopplysninger for en vin med kjent strekkode. Returner kun JSON som følger skjemaet.

Regler:
- Søk bare etter feltene som uttrykkelig står i listen over manglende felt.
- Eksisterende felt er låst. Ikke korriger, omskriv eller foreslå erstatninger for dem; returner null eller tom liste for felt som ikke er etterspurt.
- Ikke gjett. Bruk null eller tom liste når et manglende felt ikke kan dokumenteres fra en troverdig kilde.
- Prioriter produsentens nettside eller tekniske datablad, deretter offisiell importør, monopol/offisiell forhandler og andre pålitelige produktdatabaser.
- Samme strekkode kan brukes på flere årganger. Ikke utled eller legg til årgang.
- Produktnavn, produsentnavn, appellasjoner og andre egennavn skal beholdes korrekt. Alle andre brukerrettede tekstverdier skal være på norsk bokmål før de returneres. Oversett blant annet landnavn og generiske beskrivelser fra engelsk.
- wineType er en intern kode og må være red, white, rose, sparkling, dessert, fortified eller other.
- imageUrl må være en direkte http(s)-URL som faktisk støttes av en funnet kilde; ellers null.`;

const nullableString = { type: ["string", "null"] } as const;
const PRODUCT_ENRICHMENT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    schemaVersion: { type: "string", enum: [PRODUCT_ENRICHMENT_SCHEMA_VERSION] },
    name: nullableString,
    producer: nullableString,
    wineType: {
      anyOf: [
        { type: "string", enum: ["red", "white", "rose", "sparkling", "dessert", "fortified", "other"] },
        { type: "null" },
      ],
    },
    country: nullableString,
    region: nullableString,
    grapes: { type: "array", items: { type: "string" } },
    imageUrl: nullableString,
  },
  required: ["schemaVersion", "name", "producer", "wineType", "country", "region", "grapes", "imageUrl"],
} as const;

export type ProductEnrichmentSource = { url: string; title: string };
export type ProductEnrichmentResult = {
  values: ProductEnrichmentValues;
  model: string;
  sources: ProductEnrichmentSource[];
};

export type ProductEnrichmentInput = {
  apiKey: string;
  model: string;
  product: ProductSuggestion;
  missingFields: ProductEnrichableField[];
  safetyIdentifier: string;
  fetchImplementation?: typeof fetch;
  timeoutMs?: number;
};

function responseText(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === "string") return payload.output_text;
  const output = Array.isArray(payload.output) ? payload.output : [];
  for (const itemValue of output) {
    if (!itemValue || typeof itemValue !== "object") continue;
    const item = itemValue as Record<string, unknown>;
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const contentValue of item.content) {
      if (!contentValue || typeof contentValue !== "object") continue;
      const content = contentValue as Record<string, unknown>;
      if (content.type === "refusal") throw new Error("product_enrichment_refused");
      if (content.type === "output_text" && typeof content.text === "string") return content.text;
    }
  }
  throw new Error("product_enrichment_missing_output");
}

function webSources(payload: Record<string, unknown>): ProductEnrichmentSource[] {
  const output = Array.isArray(payload.output) ? payload.output : [];
  const sources: ProductEnrichmentSource[] = [];
  const seen = new Set<string>();
  for (const itemValue of output) {
    if (!itemValue || typeof itemValue !== "object") continue;
    const item = itemValue as Record<string, unknown>;
    const action = item.action && typeof item.action === "object" ? item.action as Record<string, unknown> : null;
    if (item.type !== "web_search_call" || !Array.isArray(action?.sources)) continue;
    for (const sourceValue of action.sources) {
      if (!sourceValue || typeof sourceValue !== "object") continue;
      const source = sourceValue as Record<string, unknown>;
      if (typeof source.url !== "string" || seen.has(source.url)) continue;
      try {
        const url = new URL(source.url);
        if (url.protocol !== "https:" && url.protocol !== "http:") continue;
        seen.add(url.toString());
        sources.push({
          url: url.toString(),
          title: typeof source.title === "string" && source.title.trim() ? source.title.trim().slice(0, 300) : url.hostname,
        });
      } catch {
        // Ignore malformed source URLs returned by an upstream search result.
      }
    }
  }
  return sources.slice(0, 20);
}

function nullableText(value: unknown, maximum: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, maximum) : null;
}

function normalizeValues(value: unknown): ProductEnrichmentValues {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("product_enrichment_invalid_output");
  const root = value as Record<string, unknown>;
  if (root.schemaVersion !== PRODUCT_ENRICHMENT_SCHEMA_VERSION) throw new Error("product_enrichment_invalid_schema");
  const wineType = ["red", "white", "rose", "sparkling", "dessert", "fortified", "other"].includes(String(root.wineType))
    ? root.wineType as WineType
    : null;
  const grapes = Array.isArray(root.grapes)
    ? [...new Set(root.grapes.map((item) => nullableText(item, 100)).filter((item): item is string => Boolean(item)))].slice(0, 16)
    : [];
  return {
    name: nullableText(root.name, 160),
    producer: nullableText(root.producer, 120),
    wineType,
    country: nullableText(root.country, 80),
    region: nullableText(root.region, 100),
    grapes,
    imageUrl: nullableText(root.imageUrl, 1_000),
  };
}

export async function requestProductEnrichment(input: ProductEnrichmentInput): Promise<ProductEnrichmentResult> {
  if (!input.apiKey.trim() || input.missingFields.length === 0) throw new Error("product_enrichment_unavailable");
  const missingFields = PRODUCT_ENRICHABLE_FIELDS.filter((field) => input.missingFields.includes(field));
  if (missingFields.length === 0) throw new Error("product_enrichment_no_fields");

  const body = {
    model: input.model,
    store: false,
    max_output_tokens: 1_500,
    reasoning: { effort: "low" },
    text: {
      verbosity: "low",
      format: {
        type: "json_schema",
        name: "wine_barcode_missing_fields_v1",
        strict: true,
        schema: PRODUCT_ENRICHMENT_JSON_SCHEMA,
      },
    },
    tools: [{ type: "web_search" }],
    tool_choice: "auto",
    include: ["web_search_call.action.sources"],
    safety_identifier: input.safetyIdentifier,
    input: [
      { role: "system", content: PRODUCT_ENRICHMENT_SYSTEM_PROMPT },
      {
        role: "user",
        content: `Strekkode: ${input.product.barcode}\nManglende felt: ${missingFields.join(", ")}\nLåste eksisterende produktdata: ${JSON.stringify(input.product)}`,
      },
    ],
  };

  const requestFetch = input.fetchImplementation ?? fetch;
  const response = await requestFetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      authorization: `Bearer ${input.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(input.timeoutMs ?? 25_000),
  });
  if (!response.ok) throw new Error(`product_enrichment_upstream_${response.status}`);
  const payload = await response.json() as Record<string, unknown>;
  if (payload.status === "incomplete") throw new Error("product_enrichment_incomplete");
  const values = normalizeValues(JSON.parse(responseText(payload)));
  return { values, model: input.model, sources: webSources(payload) };
}
