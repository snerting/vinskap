import { normalizeBarcode, parseStringList, type WineType } from "./wine-logic";

export type ProductSuggestion = {
  barcode: string;
  name: string;
  producer: string;
  wineType: WineType;
  country: string;
  region: string;
  grapes: string[];
  imageUrl: string | null;
  source: "open_food_facts" | "upcitemdb" | "local_sample";
  sourceLabel: string;
  sourceUrl: string | null;
  external: boolean;
};

export type ProductLookup =
  | { kind: "found"; product: ProductSuggestion }
  | { kind: "not_found"; message: string }
  | { kind: "unavailable"; message: string; retryAfter?: number };

export interface ProductProvider {
  readonly name: string;
  lookup(barcode: string): Promise<ProductLookup>;
}

const LOCAL_SAMPLES: Record<string, ProductSuggestion> = {
  "7090057530011": {
    barcode: "7090057530011",
    name: "Fjellro Pinot Noir",
    producer: "Fjellro Vin",
    wineType: "red",
    country: "Frankrike",
    region: "Bourgogne",
    grapes: ["Pinot Noir"],
    imageUrl: null,
    source: "local_sample",
    sourceLabel: "Lokale eksempeldata",
    sourceUrl: null,
    external: false,
  },
  "7090057530028": {
    barcode: "7090057530028",
    name: "Solhelling Riesling",
    producer: "Weingut Sonnenhang",
    wineType: "white",
    country: "Tyskland",
    region: "Mosel",
    grapes: ["Riesling"],
    imageUrl: null,
    source: "local_sample",
    sourceLabel: "Lokale eksempeldata",
    sourceUrl: null,
    external: false,
  },
};

function inferWineType(categories: string[]): WineType {
  const text = categories.join(" ").toLowerCase();
  if (/sparkling|champagne|musserende|prosecco|cava/.test(text)) return "sparkling";
  if (/rosé|rose-wine|rose wine/.test(text)) return "rose";
  if (/white-wine|white wine|hvitvin/.test(text)) return "white";
  if (/dessert|sweet-wine|søtvin/.test(text)) return "dessert";
  if (/fortified|port-wine|sherry|sterkvin/.test(text)) return "fortified";
  if (/red-wine|red wine|rødvin|wine|vin/.test(text)) return "red";
  return "other";
}

export class OpenFoodFactsProvider implements ProductProvider {
  readonly name = "open_food_facts";

  async lookup(rawBarcode: string): Promise<ProductLookup> {
    const barcode = normalizeBarcode(rawBarcode);
    if (!barcode) return { kind: "not_found", message: "Strekkoden er ugyldig." };

    const local = LOCAL_SAMPLES[barcode];
    if (local) return { kind: "found", product: local };

    const userAgent = process.env.PRODUCT_API_USER_AGENT?.trim();
    if (!userAgent) {
      return {
        kind: "unavailable",
        message: "Vi kunne ikke slå opp strekkoden akkurat nå. Ta bilder av etiketten eller registrer manuelt.",
      };
    }

    const fields = [
      "code",
      "product_name",
      "brands",
      "countries",
      "origins",
      "categories_tags",
      "ingredients_tags",
      "image_front_small_url",
    ].join(",");

    try {
      const response = await fetch(
        `https://world.openfoodfacts.org/api/v3/product/${barcode}.json?fields=${encodeURIComponent(fields)}`,
        {
          headers: { Accept: "application/json", "User-Agent": userAgent },
          signal: AbortSignal.timeout(6500),
        },
      );

      if (response.status === 404) {
        return { kind: "not_found", message: "Vi fant ikke vinen via strekkoden. Ta bilder av etiketten eller registrer manuelt." };
      }
      if (response.status === 429 || response.status === 503) {
        const retryAfter = Number(response.headers.get("retry-after"));
        return {
          kind: "unavailable",
          message: "Strekkodeoppslaget er midlertidig utilgjengelig. Ta bilder av etiketten eller registrer manuelt.",
          retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined,
        };
      }
      if (!response.ok) throw new Error(`Open Food Facts svarte ${response.status}`);

      const payload = (await response.json()) as {
        status?: string;
        product?: Record<string, unknown>;
      };
      const product = payload.product;
      if (!product || payload.status === "failure") {
        return { kind: "not_found", message: "Vi fant ikke vinen via strekkoden. Ta bilder av etiketten eller registrer manuelt." };
      }

      const name = String(product.product_name ?? "").trim();
      if (!name) return { kind: "not_found", message: "Vi fant ikke nok opplysninger fra strekkoden. Ta bilder av etiketten eller registrer manuelt." };

      const categories = parseStringList(product.categories_tags);
      const origins = String(product.origins ?? "").split(",").map((part) => part.trim()).filter(Boolean);
      return {
        kind: "found",
        product: {
          barcode,
          name,
          producer: String(product.brands ?? "").split(",")[0]?.trim() ?? "",
          wineType: inferWineType(categories),
          country: String(product.countries ?? "").split(",")[0]?.trim() ?? "",
          region: origins[0] ?? "",
          grapes: [],
          imageUrl: typeof product.image_front_small_url === "string" ? product.image_front_small_url : null,
          source: "open_food_facts",
          sourceLabel: "Open Food Facts",
          sourceUrl: `https://world.openfoodfacts.org/product/${barcode}`,
          external: true,
        },
      };
    } catch {
      return {
        kind: "unavailable",
        message: "Strekkodeoppslaget er midlertidig utilgjengelig. Ta bilder av etiketten eller registrer manuelt.",
      };
    }
  }
}

export class UpcItemDbProvider implements ProductProvider {
  readonly name = "upcitemdb";

  async lookup(rawBarcode: string): Promise<ProductLookup> {
    const barcode = normalizeBarcode(rawBarcode);
    if (!barcode) return { kind: "not_found", message: "Strekkoden er ugyldig." };

    try {
      const response = await fetch(
        `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`,
        {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(6500),
        },
      );

      if (response.status === 404) {
        return { kind: "not_found", message: "Vi fant ikke vinen via strekkoden. Ta bilder av etiketten eller registrer manuelt." };
      }
      if (response.status === 429 || response.status === 503) {
        const retryAfter = Number(response.headers.get("retry-after"));
        return {
          kind: "unavailable",
          message: "Strekkodeoppslaget er midlertidig utilgjengelig. Ta bilder av etiketten eller registrer manuelt.",
          retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined,
        };
      }
      if (!response.ok) throw new Error(`UPCitemdb svarte ${response.status}`);

      const payload = (await response.json()) as {
        items?: Array<{
          title?: unknown;
          brand?: unknown;
          category?: unknown;
        }>;
      };
      const item = payload.items?.[0];
      if (!item) return { kind: "not_found", message: "Vi fant ikke vinen via strekkoden. Ta bilder av etiketten eller registrer manuelt." };

      const name = typeof item.title === "string" ? item.title.trim() : "";
      if (!name) return { kind: "not_found", message: "Vi fant ikke nok opplysninger fra strekkoden. Ta bilder av etiketten eller registrer manuelt." };

      const producer = typeof item.brand === "string" ? item.brand.trim() : "";
      const category = typeof item.category === "string" ? item.category.trim() : "";
      return {
        kind: "found",
        product: {
          barcode,
          name,
          producer,
          wineType: inferWineType([category, name]),
          country: "",
          region: "",
          grapes: [],
          imageUrl: null,
          source: "upcitemdb",
          sourceLabel: "UPCitemdb",
          sourceUrl: null,
          external: true,
        },
      };
    } catch {
      return {
        kind: "unavailable",
        message: "Strekkodeoppslaget er midlertidig utilgjengelig. Ta bilder av etiketten eller registrer manuelt.",
      };
    }
  }
}

export class FallbackProductProvider implements ProductProvider {
  readonly name = "open_food_facts_then_upcitemdb";

  constructor(
    private readonly primary: ProductProvider,
    private readonly fallback: ProductProvider,
  ) {}

  async lookup(barcode: string): Promise<ProductLookup> {
    const primaryResult = await this.primary.lookup(barcode);
    if (primaryResult.kind === "found") return primaryResult;

    const fallbackResult = await this.fallback.lookup(barcode);
    if (fallbackResult.kind === "found") return fallbackResult;

    if (primaryResult.kind === "not_found" && fallbackResult.kind === "not_found") {
      return {
        kind: "not_found",
        message: "Vi fant ikke vinen via strekkoden. Ta bilder av etiketten eller registrer manuelt.",
      };
    }

    if (fallbackResult.kind === "unavailable") return fallbackResult;
    return {
      kind: "unavailable",
      message: "Strekkodeoppslaget er midlertidig utilgjengelig. Ta bilder av etiketten eller registrer manuelt.",
      retryAfter: primaryResult.kind === "unavailable" ? primaryResult.retryAfter : undefined,
    };
  }
}

export const productProvider: ProductProvider = new FallbackProductProvider(
  new OpenFoodFactsProvider(),
  new UpcItemDbProvider(),
);
