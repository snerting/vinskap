import {
  FOOD_PAIRING_VALUES,
  SERVING_STYLE_VALUES,
  normalizeFoodPairings,
  normalizeServingStyle,
  type FoodPairing,
  type ServingStyle,
} from "./wine-profile";
import { MAX_PURCHASE_PRICE_ORE } from "./purchase";

export const WINE_IDENTIFICATION_SCHEMA_VERSION = "wine-identification.v4";
export const WINE_IDENTIFICATION_PROMPT_VERSION = "wine-label.prompt.v7";
export const MAX_VINMONOPOLET_PRICE_NOK = MAX_PURCHASE_PRICE_ORE / 100;

export type IdentificationStatus = "identified" | "ambiguous" | "insufficient_image" | "not_found";
export type IdentificationConfidence = "high" | "medium" | "low";
export type TemperatureRange = { minC: number; maxC: number };

export type VisibleLabelFact = {
  field: string;
  value: string;
  imageType: "front" | "back" | "extra" | "unknown";
};

export type IdentificationFieldClaim = {
  field: string;
  value: string | null;
  origin: "label" | "external" | "database" | "user_confirmation";
  sourceIds: string[];
};

export type IdentificationSource = {
  sourceId: string;
  url: string;
  title: string;
  publisher: string | null;
  retrievedAt: string;
  sourceType: "producer" | "technical_sheet" | "importer" | "official_retailer" | "appellation" | "publication" | "database" | "web_search" | "other";
  supportsFields: string[];
};

export type WineCandidate = {
  candidateId: string;
  producer: string | null;
  name: string | null;
  vintageYear: number | null;
  country: string | null;
  region: string | null;
  appellation: string | null;
  grapes: string[];
  wineType: string | null;
  alcoholPercent: number | null;
  bottleSizeMl: number | null;
  vinmonopoletPriceNok: number | null;
  drinkFromYear: number | null;
  drinkToYear: number | null;
  peakPeriod: { fromYear: number | null; toYear: number | null } | null;
  storageAdvice: string | null;
  storageTemperatureC: TemperatureRange | null;
  servingTemperatureC: TemperatureRange | null;
  foodPairings: FoodPairing[];
  servingStyle: ServingStyle;
  servingAdvice: string | null;
  aromas: string[];
  flavors: string[];
  tastingNote: string | null;
  confidence: IdentificationConfidence;
  confidenceReasons: string[];
  fieldClaims: IdentificationFieldClaim[];
  conflicts: string[];
  warnings: string[];
};

export type WineIdentification = {
  schemaVersion: typeof WINE_IDENTIFICATION_SCHEMA_VERSION;
  status: IdentificationStatus;
  visibleLabelFacts: VisibleLabelFact[];
  candidates: WineCandidate[];
  sources: IdentificationSource[];
  warnings: string[];
  missingInformation: string[];
};

const nullableString = { type: ["string", "null"] } as const;
const nullableInteger = { type: ["integer", "null"] } as const;
const nullableNumber = { type: ["number", "null"] } as const;

export const WINE_IDENTIFICATION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    schemaVersion: { type: "string", enum: [WINE_IDENTIFICATION_SCHEMA_VERSION] },
    status: { type: "string", enum: ["identified", "ambiguous", "insufficient_image", "not_found"] },
    visibleLabelFacts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          field: { type: "string" },
          value: { type: "string" },
          imageType: { type: "string", enum: ["front", "back", "extra", "unknown"] },
        },
        required: ["field", "value", "imageType"],
      },
    },
    candidates: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          candidateId: { type: "string" },
          producer: nullableString,
          name: nullableString,
          vintageYear: nullableInteger,
          country: nullableString,
          region: nullableString,
          appellation: nullableString,
          grapes: { type: "array", items: { type: "string" } },
          wineType: nullableString,
          alcoholPercent: nullableNumber,
          bottleSizeMl: nullableInteger,
          vinmonopoletPriceNok: {
            type: ["number", "null"],
            minimum: 0.01,
            maximum: MAX_VINMONOPOLET_PRICE_NOK,
            multipleOf: 0.01,
          },
          drinkFromYear: nullableInteger,
          drinkToYear: nullableInteger,
          peakPeriod: {
            anyOf: [
              { type: "null" },
              {
                type: "object",
                additionalProperties: false,
                properties: { fromYear: nullableInteger, toYear: nullableInteger },
                required: ["fromYear", "toYear"],
              },
            ],
          },
          storageAdvice: nullableString,
          storageTemperatureC: {
            anyOf: [
              { type: "null" },
              {
                type: "object",
                additionalProperties: false,
                properties: { minC: { type: "number" }, maxC: { type: "number" } },
                required: ["minC", "maxC"],
              },
            ],
          },
          servingTemperatureC: {
            anyOf: [
              { type: "null" },
              {
                type: "object",
                additionalProperties: false,
                properties: { minC: { type: "number" }, maxC: { type: "number" } },
                required: ["minC", "maxC"],
              },
            ],
          },
          foodPairings: { type: "array", items: { type: "string", enum: FOOD_PAIRING_VALUES } },
          servingStyle: { type: "string", enum: SERVING_STYLE_VALUES },
          servingAdvice: nullableString,
          aromas: { type: "array", items: { type: "string" } },
          flavors: { type: "array", items: { type: "string" } },
          tastingNote: nullableString,
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          confidenceReasons: { type: "array", items: { type: "string" } },
          fieldClaims: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                field: { type: "string" },
                value: nullableString,
                origin: { type: "string", enum: ["label", "external", "database", "user_confirmation"] },
                sourceIds: { type: "array", items: { type: "string" } },
              },
              required: ["field", "value", "origin", "sourceIds"],
            },
          },
          conflicts: { type: "array", items: { type: "string" } },
          warnings: { type: "array", items: { type: "string" } },
        },
        required: [
          "candidateId", "producer", "name", "vintageYear", "country", "region", "appellation", "grapes",
          "wineType", "alcoholPercent", "bottleSizeMl", "vinmonopoletPriceNok", "drinkFromYear", "drinkToYear", "peakPeriod",
          "storageAdvice", "storageTemperatureC", "servingTemperatureC",
          "foodPairings", "servingStyle", "servingAdvice", "aromas", "flavors", "tastingNote",
          "confidence", "confidenceReasons", "fieldClaims", "conflicts", "warnings",
        ],
      },
    },
    sources: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          sourceId: { type: "string" },
          url: { type: "string" },
          title: { type: "string" },
          publisher: nullableString,
          retrievedAt: { type: "string" },
          sourceType: { type: "string", enum: ["producer", "technical_sheet", "importer", "official_retailer", "appellation", "publication", "database", "web_search", "other"] },
          supportsFields: { type: "array", items: { type: "string" } },
        },
        required: ["sourceId", "url", "title", "publisher", "retrievedAt", "sourceType", "supportsFields"],
      },
    },
    warnings: { type: "array", items: { type: "string" } },
    missingInformation: { type: "array", items: { type: "string" } },
  },
  required: ["schemaVersion", "status", "visibleLabelFacts", "candidates", "sources", "warnings", "missingInformation"],
} as const;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function limitedText(value: unknown, maximum = 500): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function optionalText(value: unknown, maximum = 300): string | null {
  const result = limitedText(value, maximum);
  return result || null;
}

function stringList(value: unknown, maximum = 20): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => limitedText(item, 500)).filter(Boolean))].slice(0, maximum);
}

function integerOrNull(value: unknown, minimum = 1800, maximum = 2200): number | null {
  return Number.isInteger(value) && Number(value) >= minimum && Number(value) <= maximum ? Number(value) : null;
}

function numberOrNull(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum ? value : null;
}

export function normalizeVinmonopoletPriceNok(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const priceNokOre = Math.round(value * 100);
  if (!Number.isSafeInteger(priceNokOre) || priceNokOre <= 0 || priceNokOre > MAX_PURCHASE_PRICE_ORE) return null;
  return priceNokOre / 100;
}

function temperatureRange(value: unknown): TemperatureRange | null {
  const range = record(value);
  if (!range) return null;
  const minC = numberOrNull(range.minC, -5, 35);
  const maxC = numberOrNull(range.maxC, -5, 35);
  if (minC == null || maxC == null || minC > maxC) return null;
  return { minC, maxC };
}

function safeUrl(value: unknown): string | null {
  const text = limitedText(value, 1000);
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

async function shortHash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.toLocaleLowerCase("nb-NO")));
  return [...new Uint8Array(digest)].slice(0, 9).map((part) => part.toString(16).padStart(2, "0")).join("");
}

export async function normalizeWineIdentification(value: unknown): Promise<WineIdentification> {
  const root = record(value);
  if (!root || root.schemaVersion !== WINE_IDENTIFICATION_SCHEMA_VERSION) throw new Error("invalid_schema_version");
  if (!["identified", "ambiguous", "insufficient_image", "not_found"].includes(String(root.status))) throw new Error("invalid_status");
  if (!Array.isArray(root.candidates) || !Array.isArray(root.sources) || !Array.isArray(root.visibleLabelFacts)) throw new Error("invalid_structure");

  const visibleLabelFacts: VisibleLabelFact[] = root.visibleLabelFacts.slice(0, 40).flatMap((item) => {
    const fact = record(item);
    if (!fact) return [];
    const field = limitedText(fact.field, 80);
    const factValue = limitedText(fact.value, 500);
    const imageType = ["front", "back", "extra", "unknown"].includes(String(fact.imageType))
      ? fact.imageType as VisibleLabelFact["imageType"]
      : "unknown";
    return field && factValue ? [{ field, value: factValue, imageType }] : [];
  });

  const sources: IdentificationSource[] = [];
  const seenSourceIds = new Set<string>();
  for (const item of root.sources.slice(0, 30)) {
    const source = record(item);
    if (!source) continue;
    const url = safeUrl(source.url);
    let sourceId = limitedText(source.sourceId, 80).replace(/[^a-zA-Z0-9_-]/g, "_");
    if (!url) continue;
    if (!sourceId) sourceId = `src_${await shortHash(url)}`;
    if (seenSourceIds.has(sourceId)) continue;
    seenSourceIds.add(sourceId);
    const sourceType = ["producer", "technical_sheet", "importer", "official_retailer", "appellation", "publication", "database", "web_search", "other"].includes(String(source.sourceType))
      ? source.sourceType as IdentificationSource["sourceType"]
      : "other";
    sources.push({
      sourceId,
      url,
      title: limitedText(source.title, 300) || new URL(url).hostname,
      publisher: optionalText(source.publisher, 180),
      retrievedAt: limitedText(source.retrievedAt, 40) || new Date().toISOString(),
      sourceType,
      supportsFields: stringList(source.supportsFields, 30),
    });
  }

  const candidates: WineCandidate[] = [];
  for (const item of root.candidates.slice(0, 6)) {
    const candidate = record(item);
    if (!candidate) continue;
    const confidence = ["high", "medium", "low"].includes(String(candidate.confidence))
      ? candidate.confidence as IdentificationConfidence
      : "low";
    const producer = optionalText(candidate.producer, 180);
    const name = optionalText(candidate.name, 220);
    const vintageYear = integerOrNull(candidate.vintageYear, 1900, new Date().getUTCFullYear() + 2);
    const bottleSizeMl = integerOrNull(candidate.bottleSizeMl, 100, 20_000);
    const peak = record(candidate.peakPeriod);
    const stableMaterial = [producer, name, vintageYear, bottleSizeMl].map((part) => part ?? "unknown").join("|");
    const fieldClaims: IdentificationFieldClaim[] = Array.isArray(candidate.fieldClaims)
      ? candidate.fieldClaims.slice(0, 40).flatMap((claimValue) => {
          const claim = record(claimValue);
          if (!claim) return [];
          const field = limitedText(claim.field, 80);
          if (!field) return [];
          const origin = ["label", "external", "database", "user_confirmation"].includes(String(claim.origin))
            ? claim.origin as IdentificationFieldClaim["origin"]
            : "label";
          return [{ field, value: optionalText(claim.value, 500), origin, sourceIds: stringList(claim.sourceIds, 12) }];
        })
      : [];

    candidates.push({
      candidateId: `wine_${await shortHash(stableMaterial)}`,
      producer,
      name,
      vintageYear,
      country: optionalText(candidate.country, 120),
      region: optionalText(candidate.region, 160),
      appellation: optionalText(candidate.appellation, 180),
      grapes: stringList(candidate.grapes, 16),
      wineType: optionalText(candidate.wineType, 60),
      alcoholPercent: numberOrNull(candidate.alcoholPercent, 0, 30),
      bottleSizeMl,
      vinmonopoletPriceNok: normalizeVinmonopoletPriceNok(candidate.vinmonopoletPriceNok),
      drinkFromYear: integerOrNull(candidate.drinkFromYear, 1900, 2200),
      drinkToYear: integerOrNull(candidate.drinkToYear, 1900, 2200),
      peakPeriod: peak ? {
        fromYear: integerOrNull(peak.fromYear, 1900, 2200),
        toYear: integerOrNull(peak.toYear, 1900, 2200),
      } : null,
      storageAdvice: optionalText(candidate.storageAdvice, 500),
      storageTemperatureC: temperatureRange(candidate.storageTemperatureC),
      servingTemperatureC: temperatureRange(candidate.servingTemperatureC),
      foodPairings: normalizeFoodPairings(candidate.foodPairings),
      servingStyle: normalizeServingStyle(candidate.servingStyle),
      servingAdvice: optionalText(candidate.servingAdvice, 500),
      aromas: stringList(candidate.aromas, 16),
      flavors: stringList(candidate.flavors, 16),
      tastingNote: optionalText(candidate.tastingNote, 1200),
      confidence,
      confidenceReasons: stringList(candidate.confidenceReasons, 16),
      fieldClaims,
      conflicts: stringList(candidate.conflicts, 16),
      warnings: stringList(candidate.warnings, 16),
    });
  }

  const status = root.status as IdentificationStatus;
  if (status === "identified" && candidates.length === 0) throw new Error("identified_without_candidates");
  return {
    schemaVersion: WINE_IDENTIFICATION_SCHEMA_VERSION,
    status,
    visibleLabelFacts,
    candidates,
    sources,
    warnings: stringList(root.warnings, 24),
    missingInformation: stringList(root.missingInformation, 24),
  };
}

export function shouldUseFallback(result: WineIdentification): boolean {
  return result.status === "ambiguous" || result.candidates.some((candidate) =>
    candidate.confidence === "low" || candidate.conflicts.length > 0,
  );
}

export async function resolveCachedIdentification(
  cached: WineIdentification | null,
  identify: () => Promise<WineIdentification>,
): Promise<{ result: WineIdentification; cached: boolean }> {
  if (cached) return { result: cached, cached: true };
  return { result: await identify(), cached: false };
}
