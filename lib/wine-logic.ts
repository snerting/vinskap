export type DrinkStatus = "overdue" | "soon" | "ready" | "hold" | "unknown";
export type WineType = "red" | "white" | "rose" | "sparkling" | "dessert" | "fortified" | "other";

export type DrinkWindow = {
  start: string | null;
  end: string | null;
  source: "external" | "estimate" | "manual";
  confidence: "low" | "medium" | "high";
  explanation: string;
};

const STATUS_PRIORITY: Record<DrinkStatus, number> = {
  overdue: 0,
  soon: 1,
  ready: 2,
  hold: 3,
  unknown: 4,
};

function atEndOfMonth(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]), 0, 23, 59, 59));
}

function atStartOfMonth(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
}

export function addMonths(date: Date, months: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate()));
}

export function getDrinkStatus(
  start: string | null,
  end: string | null,
  now = new Date(),
): DrinkStatus {
  if (!start || !end) return "unknown";
  const startDate = atStartOfMonth(start);
  const endDate = atEndOfMonth(end);
  if (!startDate || !endDate || endDate < startDate) return "unknown";

  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (endDate < today) return "overdue";
  const sixMonthBoundary = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 7, 0, 23, 59, 59));
  if (endDate <= sixMonthBoundary) return "soon";
  if (startDate <= today) return "ready";
  return "hold";
}

export function compareDrinkPriority(
  a: { drinkStart: string | null; drinkEnd: string | null },
  b: { drinkStart: string | null; drinkEnd: string | null },
  now = new Date(),
): number {
  const statusDifference =
    STATUS_PRIORITY[getDrinkStatus(a.drinkStart, a.drinkEnd, now)] -
    STATUS_PRIORITY[getDrinkStatus(b.drinkStart, b.drinkEnd, now)];
  if (statusDifference !== 0) return statusDifference;
  return (a.drinkEnd ?? "9999-12").localeCompare(b.drinkEnd ?? "9999-12");
}

export function normalizeVintage(value: string | number | null | undefined): string {
  const text = String(value ?? "").trim();
  if (!text || /^ukjent$/i.test(text) || /^unknown$/i.test(text)) return "Ukjent";
  if (/^n\.?v\.?$/i.test(text)) return "NV";
  if (/^\d{4}$/.test(text)) {
    const year = Number(text);
    const maximum = new Date().getUTCFullYear() + 2;
    if (year >= 1900 && year <= maximum) return text;
  }
  throw new Error("Årgangen må være et årstall, NV eller Ukjent.");
}

export function estimateDrinkWindow(input: {
  vintage: string;
  wineType?: string | null;
  grapes?: string[];
  region?: string | null;
}): DrinkWindow {
  const vintage = normalizeVintage(input.vintage);
  if (!/^\d{4}$/.test(vintage)) {
    return {
      start: null,
      end: null,
      source: "estimate",
      confidence: "low",
      explanation: "Årgang mangler, så vi har ikke nok grunnlag for en drikkeperiode.",
    };
  }

  const year = Number(vintage);
  const type = (input.wineType ?? "other").toLowerCase() as WineType;
  const haystack = `${input.grapes?.join(" ") ?? ""} ${input.region ?? ""}`.toLowerCase();
  let startOffset = 1;
  let endOffset = 4;
  let confidence: DrinkWindow["confidence"] = "low";
  let basis = "en forsiktig standardregel";

  if (type === "sparkling") {
    startOffset = 0;
    endOffset = 4;
    basis = "regler for musserende vin";
  } else if (type === "white" || type === "rose") {
    startOffset = 0;
    endOffset = 3;
    basis = "regler for frisk hvit- eller rosévin";
    if (/riesling|chenin|chardonnay|burgund|bourgogne/.test(haystack)) {
      startOffset = 2;
      endOffset = 8;
      confidence = "medium";
      basis = "drue eller region som ofte tåler noe lagring";
    }
  } else if (type === "red") {
    startOffset = 2;
    endOffset = 7;
    basis = "regler for rødvin";
    if (/cabernet|nebbiolo|barolo|barbaresco|brunello|bordeaux|rioja|syrah/.test(haystack)) {
      startOffset = 4;
      endOffset = 14;
      confidence = "medium";
      basis = "drue eller region med typisk lagringspotensial";
    }
  } else if (type === "dessert" || type === "fortified") {
    startOffset = 3;
    endOffset = 18;
    confidence = "medium";
    basis = "regler for søt eller sterkvin";
  }

  return {
    start: `${year + startOffset}-01`,
    end: `${year + endOffset}-12`,
    source: "estimate",
    confidence,
    explanation: `Forsiktig estimat basert på ${basis}. Lagring, produsent og årgangskvalitet kan endre perioden.`,
  };
}

export function normalizeBarcode(raw: string): string | null {
  const value = raw.replace(/[\s-]/g, "");
  if (!/^\d{8}$|^\d{12,14}$/.test(value)) return null;
  const digits = [...value].map(Number);
  const check = digits.pop();
  if (check === undefined) return null;
  const sum = digits
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check ? value : null;
}

export function parseStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return [...new Set(value.map(String).map((item) => item.trim()).filter(Boolean))].slice(0, 12);
  }
  if (typeof value !== "string") return [];
  try {
    return parseStringList(JSON.parse(value));
  } catch {
    return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))].slice(0, 12);
  }
}

export function safeJsonList(value: unknown): string[] {
  if (Array.isArray(value)) return parseStringList(value);
  if (typeof value !== "string") return [];
  try {
    return parseStringList(JSON.parse(value));
  } catch {
    return [];
  }
}
