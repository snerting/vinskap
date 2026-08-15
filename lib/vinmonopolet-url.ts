export const VINMONOPOLET_PRIMARY_SOURCE_ID = "vinmonopolet_primary";

const VINMONOPOLET_HOSTS = new Set(["vinmonopolet.no", "www.vinmonopolet.no"]);
const PRODUCT_PATH_PATTERN = /\/p\/(\d{5,12})\/?$/;
const MAX_CLIPBOARD_TEXT_LENGTH = 100_000;
const HTTPS_URL_PATTERN = /https:\/\/[^\s<>"'`]+/giu;
const TRAILING_TEXT_DELIMITERS = /[\])}>,.;:!?*_~…»”’]+$/u;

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

export function extractVinmonopoletProductUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > MAX_CLIPBOARD_TEXT_LENGTH) return null;

  for (const match of value.matchAll(HTTPS_URL_PATTERN)) {
    const candidate = match[0];
    const normalized = normalizeVinmonopoletProductUrl(candidate);
    if (normalized) return normalized;

    const withoutTrailingDelimiters = candidate.replace(TRAILING_TEXT_DELIMITERS, "");
    if (withoutTrailingDelimiters !== candidate) {
      const normalizedWithoutDelimiters = normalizeVinmonopoletProductUrl(withoutTrailingDelimiters);
      if (normalizedWithoutDelimiters) return normalizedWithoutDelimiters;
    }
  }

  return null;
}

export function vinmonopoletProductNumber(value: unknown): string | null {
  const normalized = normalizeVinmonopoletProductUrl(value);
  return normalized?.match(PRODUCT_PATH_PATTERN)?.[1] ?? null;
}

export type VintageVinmonopoletLink = {
  vintage: string;
  vinmonopoletUrl: string | null;
  latestAdded?: string | null;
};

function numericVintage(value: string): number | null {
  return /^\d{4}$/.test(value.trim()) ? Number(value) : null;
}

/** Picks the newest linked vintage, with registration recency as the fallback for NV/unknown labels. */
export function newestVintageVinmonopoletUrl(vintages: readonly VintageVinmonopoletLink[]): string | null {
  const candidates = vintages.flatMap((vintage, index) => {
    const url = normalizeVinmonopoletProductUrl(vintage.vinmonopoletUrl);
    return url ? [{
      url,
      year: numericVintage(vintage.vintage),
      latestAdded: vintage.latestAdded ?? "",
      index,
    }] : [];
  });

  candidates.sort((left, right) => {
    if (left.year !== null || right.year !== null) {
      if (left.year === null) return 1;
      if (right.year === null) return -1;
      if (left.year !== right.year) return right.year - left.year;
    }
    const recency = right.latestAdded.localeCompare(left.latestAdded);
    return recency || left.index - right.index;
  });

  return candidates[0]?.url ?? null;
}
