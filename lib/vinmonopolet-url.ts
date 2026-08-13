export const VINMONOPOLET_PRIMARY_SOURCE_ID = "vinmonopolet_primary";

const VINMONOPOLET_HOSTS = new Set(["vinmonopolet.no", "www.vinmonopolet.no"]);
const PRODUCT_PATH_PATTERN = /\/p\/(\d{5,12})\/?$/;

export function normalizeVinmonopoletProductUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const candidate = value.trim();
  if (!candidate || candidate.length > 1_000) return null;

  try {
    const url = new URL(candidate);
    if (
      url.protocol !== "https:"
      || !VINMONOPOLET_HOSTS.has(url.hostname.toLowerCase())
      || url.username
      || url.password
      || url.port
      || !PRODUCT_PATH_PATTERN.test(url.pathname)
    ) {
      return null;
    }

    const pathname = url.pathname.replace(/\/$/, "");
    return `https://www.vinmonopolet.no${pathname}`;
  } catch {
    return null;
  }
}

export function vinmonopoletProductNumber(value: unknown): string | null {
  const normalized = normalizeVinmonopoletProductUrl(value);
  return normalized?.match(PRODUCT_PATH_PATTERN)?.[1] ?? null;
}
