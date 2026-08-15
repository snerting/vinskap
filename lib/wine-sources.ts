import {
  VINMONOPOLET_PRIMARY_SOURCE_ID,
  normalizeVinmonopoletProductUrl,
} from "./vinmonopolet-url";

export type WineSource = {
  sourceId: string;
  url: string;
  title: string;
  publisher: string | null;
  retrievedAt: string | null;
  sourceType: string;
};

export type ConfirmedWineSourceRow = WineSource & {
  confirmationId: string;
  vintageId: string;
  candidatePayloadJson: string | null;
};

export const CONFIRMED_WINE_SOURCES_SQL = `SELECT
  c.id AS confirmationId,
  c.vintage_id AS vintageId,
  candidate.payload_json AS candidatePayloadJson,
  s.source_id AS sourceId,
  s.url,
  s.title,
  s.publisher,
  s.retrieved_at AS retrievedAt,
  s.source_type AS sourceType
FROM identification_confirmations c
JOIN identification_runs r ON r.id = c.run_id AND r.cellar_id = c.cellar_id
JOIN identification_sources s ON s.run_id = r.id
LEFT JOIN identification_candidates candidate
  ON candidate.run_id = c.run_id AND candidate.candidate_id = c.candidate_id
JOIN wine_vintages v ON v.id = c.vintage_id
JOIN wine_products p ON p.id = v.product_id
WHERE c.cellar_id = ? AND p.cellar_id = ?
ORDER BY c.created_at DESC, c.rowid DESC, s.rowid ASC`;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function candidateInternetSourceIds(candidate: unknown): Set<string> {
  const payload = record(candidate);
  if (!payload || !Array.isArray(payload.fieldClaims)) return new Set();
  const sourceIds = new Set<string>();
  for (const value of payload.fieldClaims) {
    const claim = record(value);
    if (!claim || claim.origin !== "external" || !Array.isArray(claim.sourceIds)) continue;
    for (const sourceId of claim.sourceIds) {
      if (typeof sourceId === "string" && sourceId.trim()) sourceIds.add(sourceId.trim());
    }
  }
  return sourceIds;
}

function candidateInternetSourceIdsFromJson(payloadJson: string | null): Set<string> {
  if (!payloadJson) return new Set();
  try {
    return candidateInternetSourceIds(JSON.parse(payloadJson));
  } catch {
    return new Set();
  }
}

function normalizedHttpUrl(value: unknown): { href: string; url: string } | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return { href: url.href, url: value.trim() };
  } catch {
    return null;
  }
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function groupConfirmedWineSources(rows: readonly ConfirmedWineSourceRow[]): Map<string, WineSource[]> {
  const grouped = new Map<string, WineSource[]>();
  const seenUrls = new Map<string, Set<string>>();
  const sourceIdsByConfirmation = new Map<string, Set<string>>();

  for (const row of rows) {
    const vintageId = optionalText(row.vintageId);
    const sourceId = optionalText(row.sourceId);
    const confirmationId = optionalText(row.confirmationId);
    const normalizedUrl = normalizedHttpUrl(row.url);
    if (!vintageId || !sourceId || !confirmationId || !normalizedUrl) continue;

    let relevantSourceIds = sourceIdsByConfirmation.get(confirmationId);
    if (relevantSourceIds === undefined) {
      relevantSourceIds = candidateInternetSourceIdsFromJson(row.candidatePayloadJson);
      sourceIdsByConfirmation.set(confirmationId, relevantSourceIds);
    }
    if (!relevantSourceIds.has(sourceId)) continue;

    const vintageSeenUrls = seenUrls.get(vintageId) ?? new Set<string>();
    if (vintageSeenUrls.has(normalizedUrl.href)) continue;
    vintageSeenUrls.add(normalizedUrl.href);
    seenUrls.set(vintageId, vintageSeenUrls);

    const publisher = optionalText(row.publisher);
    const title = optionalText(row.title) ?? publisher ?? new URL(normalizedUrl.href).hostname;
    const sources = grouped.get(vintageId) ?? [];
    sources.push({
      sourceId,
      url: normalizedUrl.url,
      title,
      publisher,
      retrievedAt: optionalText(row.retrievedAt),
      sourceType: optionalText(row.sourceType) ?? "web",
    });
    grouped.set(vintageId, sources);
  }

  return grouped;
}

export function wineSourcesForVintage(
  grouped: ReadonlyMap<string, readonly WineSource[]>,
  vintageId: string,
  legacySourceUrl: unknown,
): WineSource[] {
  const sources = [...(grouped.get(vintageId) ?? [])];
  const legacy = normalizedHttpUrl(legacySourceUrl);
  if (!legacy || sources.some((source) => normalizedHttpUrl(source.url)?.href === legacy.href)) return sources;

  sources.push({
    sourceId: "legacy",
    url: legacy.url,
    title: "Kilde til vinopplysningene",
    publisher: null,
    retrievedAt: null,
    sourceType: "legacy",
  });
  return sources;
}

export function vinmonopoletUrlForVintage(
  grouped: ReadonlyMap<string, readonly WineSource[]>,
  vintageId: string,
  legacySourceUrl: unknown,
): string | null {
  const sources = grouped.get(vintageId) ?? [];
  const primarySources = sources.filter((source) => source.sourceId === VINMONOPOLET_PRIMARY_SOURCE_ID);

  for (const source of [...primarySources, ...sources]) {
    const normalized = normalizeVinmonopoletProductUrl(source.url);
    if (normalized) return normalized;
  }

  return normalizeVinmonopoletProductUrl(legacySourceUrl);
}
