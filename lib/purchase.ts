export const MAX_PURCHASE_PRICE_ORE = 9_999_999;

const purchasePricePattern = /^\d{1,5}(?:[.,]\d{1,2})?$/;
const partialPurchasePricePattern = /^\d{1,5}(?:[.,]\d{0,2})?$/;

function trimmed(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

export function todayInputDate(date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayInTimeZone(timeZone = "Europe/Oslo", date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function isValidPurchaseDate(value: unknown): value is string {
  const candidate = trimmed(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return false;
  const parsed = new Date(`${candidate}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate;
}

export function stableMiddayTimestamp(value: unknown): string | null {
  return isValidPurchaseDate(value) ? `${value}T12:00:00.000Z` : null;
}

export function isPartialPurchasePrice(value: string): boolean {
  const candidate = value.trim();
  return candidate === "" || partialPurchasePricePattern.test(candidate);
}

export function parsePurchasePriceOre(value: unknown): number | null {
  const candidate = trimmed(value);
  if (candidate === "") return 0;
  if (!purchasePricePattern.test(candidate)) return null;

  const [whole, fraction = ""] = candidate.replace(",", ".").split(".");
  const ore = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(ore) || ore <= 0 || ore > MAX_PURCHASE_PRICE_ORE) return null;
  return ore;
}

export function isValidPurchasePrice(value: string): boolean {
  return value.trim() === "" || parsePurchasePriceOre(value) !== null;
}

export function formatPurchasePriceInput(priceNokOre: number): string {
  if (!Number.isInteger(priceNokOre) || priceNokOre <= 0 || priceNokOre > MAX_PURCHASE_PRICE_ORE) return "";
  const kroner = Math.floor(priceNokOre / 100);
  const ore = String(priceNokOre % 100).padStart(2, "0");
  return `${kroner},${ore}`;
}
