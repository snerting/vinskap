import type { ProductLookup, ProductSuggestion } from "./product-provider";
import type { WineType } from "./wine-logic";

export const PRODUCT_CACHE_ENRICHMENT_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const PRODUCT_CACHE_MINIMUM_VOTES = 10;
export const PRODUCT_CACHE_REJECTION_MARGIN = 5;

export const PRODUCT_ENRICHABLE_FIELDS = [
  "name",
  "producer",
  "wineType",
  "country",
  "region",
  "grapes",
  "imageUrl",
] as const;

export type ProductEnrichableField = typeof PRODUCT_ENRICHABLE_FIELDS[number];
export type ProductCacheVerdict = "correct" | "incorrect";

export type ProductEnrichmentValues = {
  name: string | null;
  producer: string | null;
  wineType: WineType | null;
  country: string | null;
  region: string | null;
  grapes: string[];
  imageUrl: string | null;
};

const WINE_TYPES = new Set<WineType>(["red", "white", "rose", "sparkling", "dessert", "fortified", "other"]);

function timestamp(value: string | null): number | null {
  if (!value) return null;
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const parsed = new Date(normalized).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function text(value: unknown, maximum: number): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function stringList(value: unknown, maximum = 16): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => text(item, 100)).filter(Boolean))].slice(0, maximum);
}

function safeUrl(value: unknown): string | null {
  const candidate = text(value, 1_000);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseCachedProductLookup(value: unknown, expectedBarcode: string): ProductLookup | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const root = value as Record<string, unknown>;
  if (root.kind !== "found" || !root.product || typeof root.product !== "object" || Array.isArray(root.product)) return null;
  const product = root.product as Record<string, unknown>;
  const barcode = text(product.barcode, 40);
  const name = text(product.name, 160);
  const wineType = WINE_TYPES.has(product.wineType as WineType) ? product.wineType as WineType : "other";
  const source = product.source;
  if (barcode !== expectedBarcode || !name || !["open_food_facts", "upcitemdb", "local_sample"].includes(String(source))) return null;
  return {
    kind: "found",
    product: {
      barcode,
      name,
      producer: text(product.producer, 120),
      wineType,
      country: text(product.country, 80),
      region: text(product.region, 100),
      grapes: stringList(product.grapes),
      imageUrl: safeUrl(product.imageUrl),
      source: source as ProductSuggestion["source"],
      sourceLabel: text(product.sourceLabel, 120) || "Eksternt produktoppslag",
      sourceUrl: safeUrl(product.sourceUrl),
      external: Boolean(product.external),
    },
  };
}

export function missingProductFields(product: ProductSuggestion): ProductEnrichableField[] {
  const missing: ProductEnrichableField[] = [];
  if (!product.name.trim()) missing.push("name");
  if (!product.producer.trim()) missing.push("producer");
  if (product.wineType === "other") missing.push("wineType");
  if (!product.country.trim()) missing.push("country");
  if (!product.region.trim()) missing.push("region");
  if (product.grapes.length === 0) missing.push("grapes");
  if (!product.imageUrl) missing.push("imageUrl");
  return missing;
}

export function shouldAttemptProductEnrichment(
  product: ProductSuggestion,
  fetchedAt: string,
  lastEnrichmentAttemptAt: string | null,
  now = Date.now(),
): boolean {
  if (missingProductFields(product).length === 0) return false;
  const lastUpdate = timestamp(lastEnrichmentAttemptAt) ?? timestamp(fetchedAt);
  return lastUpdate !== null && now - lastUpdate >= PRODUCT_CACHE_ENRICHMENT_INTERVAL_MS;
}

export function mergeMissingProductFields(
  product: ProductSuggestion,
  enrichment: ProductEnrichmentValues,
): { product: ProductSuggestion; appliedFields: ProductEnrichableField[] } {
  const next: ProductSuggestion = { ...product, grapes: [...product.grapes] };
  const missing = new Set(missingProductFields(product));
  const appliedFields: ProductEnrichableField[] = [];

  const applyText = (field: "name" | "producer" | "country" | "region", maximum: number) => {
    const value = text(enrichment[field], maximum);
    if (missing.has(field) && value) {
      next[field] = value;
      appliedFields.push(field);
    }
  };

  applyText("name", 160);
  applyText("producer", 120);
  if (missing.has("wineType") && enrichment.wineType && enrichment.wineType !== "other") {
    next.wineType = enrichment.wineType;
    appliedFields.push("wineType");
  }
  applyText("country", 80);
  applyText("region", 100);

  const grapes = stringList(enrichment.grapes);
  if (missing.has("grapes") && grapes.length > 0) {
    next.grapes = grapes;
    appliedFields.push("grapes");
  }

  const imageUrl = safeUrl(enrichment.imageUrl);
  if (missing.has("imageUrl") && imageUrl) {
    next.imageUrl = imageUrl;
    appliedFields.push("imageUrl");
  }

  return { product: next, appliedFields };
}

export function shouldRemoveProductCache(correctVotes: number, incorrectVotes: number): boolean {
  const correct = Math.max(0, Math.trunc(correctVotes));
  const incorrect = Math.max(0, Math.trunc(incorrectVotes));
  return correct + incorrect >= PRODUCT_CACHE_MINIMUM_VOTES
    && incorrect - correct >= PRODUCT_CACHE_REJECTION_MARGIN;
}
