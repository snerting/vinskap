import { productProvider, type ProductLookup } from "@/lib/product-provider";
import { normalizeBarcode } from "@/lib/wine-logic";
import { ensureAppUser, getAppUser, jsonError, requireCellarEditor } from "@/lib/server-auth";
import { WINE_IDENTIFICATION_PROMPT_VERSION, WINE_IDENTIFICATION_SCHEMA_VERSION, normalizeWineIdentification } from "@/lib/wine-identification";
import {
  missingProductFields,
  mergeMissingProductFields,
  parseCachedProductLookup,
  shouldAttemptProductEnrichment,
  shouldRemoveProductCache,
  type ProductCacheVerdict,
  type ProductEnrichableField,
} from "@/lib/product-lookup-cache";
import {
  DEFAULT_PRODUCT_ENRICHMENT_MODEL,
  PRODUCT_ENRICHMENT_PROMPT_VERSION,
  requestProductEnrichment,
  type ProductEnrichmentSource,
} from "@/lib/openai-product-enrichment";
import { sha256Hex } from "@/lib/label-image-security";
import {
  KNOWN_WINE_VINTAGES_SQL,
  knownWineVintage,
  type KnownWineVintageRow,
} from "@/lib/known-wine-lookup";
import {
  CONFIRMED_WINE_SOURCES_SQL,
  groupConfirmedWineSources,
  type ConfirmedWineSourceRow,
} from "@/lib/wine-sources";

export const dynamic = "force-dynamic";

type CacheRow = {
  payloadJson: string;
  fetchedAt: string;
  lastEnrichmentAttemptAt: string | null;
  aiEnrichmentJson: string | null;
  cacheVersion: number;
};

type StoredAiEnrichment = {
  promptVersion: string;
  model: string;
  fields: ProductEnrichableField[];
  sources: ProductEnrichmentSource[];
  updatedAt: string;
};

type VerificationSummary = {
  correctVotes: number;
  incorrectVotes: number;
  totalVotes: number;
  userVote: ProductCacheVerdict | null;
};

function text(value: unknown, maximum = 100): string {
  return String(value ?? "").trim().slice(0, maximum);
}

function parseStoredEnrichment(value: string | null): StoredAiEnrichment | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const fields = Array.isArray(parsed.fields)
      ? parsed.fields.filter((field): field is ProductEnrichableField => ["name", "producer", "wineType", "country", "region", "grapes", "imageUrl"].includes(String(field)))
      : [];
    const sources = Array.isArray(parsed.sources)
      ? parsed.sources.flatMap((sourceValue) => {
          if (!sourceValue || typeof sourceValue !== "object" || Array.isArray(sourceValue)) return [];
          const source = sourceValue as Record<string, unknown>;
          const url = text(source.url, 1_000);
          if (!url) return [];
          return [{ url, title: text(source.title, 300) || url }];
        }).slice(0, 40)
      : [];
    return {
      promptVersion: text(parsed.promptVersion, 100),
      model: text(parsed.model, 100),
      fields: [...new Set(fields)],
      sources,
      updatedAt: text(parsed.updatedAt, 50),
    };
  } catch {
    return null;
  }
}

async function loadActiveCache(database: D1Database, barcode: string): Promise<CacheRow | null> {
  return database.prepare(`SELECT payload_json AS payloadJson, fetched_at AS fetchedAt,
    last_enrichment_attempt_at AS lastEnrichmentAttemptAt, ai_enrichment_json AS aiEnrichmentJson,
    cache_version AS cacheVersion FROM product_lookup_cache
    WHERE barcode = ? AND status = 'found' AND expires_at > CURRENT_TIMESTAMP LIMIT 1`)
    .bind(barcode)
    .first<CacheRow>();
}

async function verificationSummary(
  database: D1Database,
  barcode: string,
  cacheVersion: number,
  userId: string,
): Promise<VerificationSummary> {
  const summary = await database.prepare(`SELECT
    SUM(CASE WHEN verdict = 'correct' THEN 1 ELSE 0 END) AS correctVotes,
    SUM(CASE WHEN verdict = 'incorrect' THEN 1 ELSE 0 END) AS incorrectVotes,
    COUNT(*) AS totalVotes,
    MAX(CASE WHEN user_id = ? THEN verdict ELSE NULL END) AS userVote
    FROM product_lookup_feedback WHERE barcode = ? AND cache_version = ?`)
    .bind(userId, barcode, cacheVersion)
    .first<Record<string, unknown>>();
  const userVote = summary?.userVote === "correct" || summary?.userVote === "incorrect"
    ? summary.userVote
    : null;
  return {
    correctVotes: Number(summary?.correctVotes ?? 0),
    incorrectVotes: Number(summary?.incorrectVotes ?? 0),
    totalVotes: Number(summary?.totalVotes ?? 0),
    userVote,
  };
}

async function cachedSuggestion(
  database: D1Database,
  userId: string,
  barcode: string,
): Promise<Record<string, unknown> | null> {
  let row = await loadActiveCache(database, barcode);
  if (!row) return null;

  let lookup: ProductLookup | null;
  try {
    lookup = parseCachedProductLookup(JSON.parse(row.payloadJson), barcode);
  } catch {
    lookup = null;
  }
  if (!lookup || lookup.kind !== "found") {
    await database.prepare("DELETE FROM product_lookup_cache WHERE barcode = ?").bind(barcode).run();
    return null;
  }

  let enrichmentAttempted = false;
  const apiKey = process.env.OPENAI_API_KEY?.trim() ?? "";
  if (apiKey && shouldAttemptProductEnrichment(lookup.product, row.fetchedAt, row.lastEnrichmentAttemptAt)) {
    const claimed = await database.prepare(`UPDATE product_lookup_cache
      SET last_enrichment_attempt_at = CURRENT_TIMESTAMP
      WHERE barcode = ? AND cache_version = ?
        AND datetime(COALESCE(last_enrichment_attempt_at, fetched_at)) <= datetime('now', '-7 days')`)
      .bind(barcode, row.cacheVersion)
      .run();
    if (Number(claimed.meta?.changes ?? 0) === 1) {
      enrichmentAttempted = true;
      try {
        const missingFields = missingProductFields(lookup.product);
        const safetyHash = await sha256Hex(new TextEncoder().encode(`${userId}:${barcode}:product-enrichment`));
        const result = await requestProductEnrichment({
          apiKey,
          model: process.env.OPENAI_PRODUCT_ENRICHMENT_MODEL?.trim()
            || process.env.OPENAI_MODEL?.trim()
            || DEFAULT_PRODUCT_ENRICHMENT_MODEL,
          product: lookup.product,
          missingFields,
          safetyIdentifier: `wine_lookup_${safetyHash.slice(0, 24)}`,
        });
        const merged = mergeMissingProductFields(lookup.product, result.values);
        if (merged.appliedFields.length > 0) {
          const previous = parseStoredEnrichment(row.aiEnrichmentJson);
          const sources = [...(previous?.sources ?? []), ...result.sources].filter((source, index, all) =>
            all.findIndex((candidate) => candidate.url === source.url) === index,
          ).slice(0, 40);
          const metadata: StoredAiEnrichment = {
            promptVersion: PRODUCT_ENRICHMENT_PROMPT_VERSION,
            model: result.model,
            fields: [...new Set([...(previous?.fields ?? []), ...merged.appliedFields])],
            sources,
            updatedAt: new Date().toISOString(),
          };
          const nextLookup: ProductLookup = { kind: "found", product: merged.product };
          const updated = await database.prepare(`UPDATE product_lookup_cache SET payload_json = ?,
            ai_enrichment_json = ?, cache_version = cache_version + 1
            WHERE barcode = ? AND cache_version = ?`)
            .bind(JSON.stringify(nextLookup), JSON.stringify(metadata), barcode, row.cacheVersion)
            .run();
          if (Number(updated.meta?.changes ?? 0) === 1) {
            row = {
              ...row,
              payloadJson: JSON.stringify(nextLookup),
              aiEnrichmentJson: JSON.stringify(metadata),
              cacheVersion: row.cacheVersion + 1,
              lastEnrichmentAttemptAt: new Date().toISOString(),
            };
            lookup = nextLookup;
            await database.prepare(`DELETE FROM product_lookup_feedback
              WHERE barcode = ? AND cache_version <> ?`).bind(barcode, row.cacheVersion).run();
          }
        }
      } catch {
        // Enrichment is opportunistic. A cache hit must still work when the model or web search is unavailable.
      }
    }
  }

  const aiEnrichment = parseStoredEnrichment(row.aiEnrichmentJson);
  const verification = await verificationSummary(database, barcode, row.cacheVersion, userId);
  return {
    kind: "suggestion",
    lookup,
    cached: true,
    cache: {
      servedFromCache: true,
      cacheVersion: row.cacheVersion,
      aiGenerated: Boolean(aiEnrichment?.fields.length),
      aiEnrichedFields: aiEnrichment?.fields ?? [],
      enrichmentAttempted,
      missingFields: missingProductFields(lookup.product),
      verification: { required: true, ...verification },
    },
  };
}

export async function GET(request: Request, context: { params: Promise<{ barcode: string }> }) {
  try {
    const user = await getAppUser();
    if (!user) return Response.json({ error: "Du må logge inn." }, { status: 401 });
    const database = await ensureAppUser(user);
    const { barcode: rawBarcode } = await context.params;
    const barcode = normalizeBarcode(decodeURIComponent(rawBarcode));
    if (!barcode) return Response.json({ error: "Strekkoden er ugyldig." }, { status: 400 });
    const cellarId = new URL(request.url).searchParams.get("cellar") ?? "";
    await requireCellarEditor(database, user.userId, cellarId);

    const product = await database.prepare(`SELECT id, barcode, name, producer, wine_type AS wineType,
      country, region, grapes_json AS grapesJson, image_url AS imageUrl, data_source AS dataSource, source_url AS sourceUrl
      FROM wine_products WHERE cellar_id = ? AND barcode = ? LIMIT 1`)
      .bind(cellarId, barcode)
      .first<Record<string, unknown>>();

    if (product) {
      const [vintages, wineSources] = await database.batch([
        database.prepare(KNOWN_WINE_VINTAGES_SQL).bind(cellarId, product.id),
        database.prepare(CONFIRMED_WINE_SOURCES_SQL).bind(cellarId, cellarId),
      ]);
      const confirmedSources = groupConfirmedWineSources(
        (wineSources.results ?? []) as ConfirmedWineSourceRow[],
      );
      return Response.json({
        kind: "known",
        product: {
          ...product,
          grapes: JSON.parse(String(product.grapesJson ?? "[]")),
          grapesJson: undefined,
        },
        vintages: ((vintages.results ?? []) as KnownWineVintageRow[]).map((vintage) =>
          knownWineVintage(vintage, confirmedSources, product.sourceUrl),
        ),
      });
    }

    const identificationCache = await database.prepare(`SELECT id, response_json AS responseJson,
      model, used_fallback AS usedFallback FROM identification_runs
      WHERE cellar_id = ? AND barcode = ? AND status = 'completed'
        AND prompt_version = ? AND schema_version = ?
      ORDER BY completed_at DESC LIMIT 1`)
      .bind(cellarId, barcode, WINE_IDENTIFICATION_PROMPT_VERSION, WINE_IDENTIFICATION_SCHEMA_VERSION)
      .first<{ id: string; responseJson: string; model: string | null; usedFallback: number }>();
    if (identificationCache) {
      try {
        const identification = await normalizeWineIdentification(JSON.parse(identificationCache.responseJson));
        return Response.json({
          kind: "identification",
          runId: identificationCache.id,
          identification,
          cached: true,
          aiGenerated: true,
          model: identificationCache.model,
          usedFallback: Boolean(identificationCache.usedFallback),
        });
      } catch {
        // Ignore an obsolete or corrupted cached payload and continue to normal lookup.
      }
    }

    const cached = await cachedSuggestion(database, user.userId, barcode);
    if (cached) return Response.json(cached);

    const lookup = await productProvider.lookup(barcode);
    if (lookup.kind === "found") {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      await database.prepare(`INSERT INTO product_lookup_cache
        (barcode, provider, status, payload_json, expires_at)
        VALUES (?, ?, 'found', ?, ?)
        ON CONFLICT(barcode) DO UPDATE SET provider = excluded.provider, status = excluded.status,
          payload_json = excluded.payload_json, fetched_at = CURRENT_TIMESTAMP,
          last_enrichment_attempt_at = NULL, ai_enrichment_json = NULL,
          cache_version = product_lookup_cache.cache_version + 1, expires_at = excluded.expires_at`)
        .bind(barcode, productProvider.name, JSON.stringify(lookup), expiresAt)
        .run();
      const refreshed = await database.prepare(`SELECT cache_version AS cacheVersion
        FROM product_lookup_cache WHERE barcode = ? LIMIT 1`).bind(barcode).first<{ cacheVersion: number }>();
      if (refreshed) {
        await database.prepare(`DELETE FROM product_lookup_feedback
          WHERE barcode = ? AND cache_version <> ?`).bind(barcode, Number(refreshed.cacheVersion)).run();
      }
    }

    return Response.json({ kind: "suggestion", lookup, cached: false });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ barcode: string }> }) {
  try {
    const user = await getAppUser();
    if (!user) return Response.json({ error: "Du må logge inn." }, { status: 401 });
    const database = await ensureAppUser(user);
    const { barcode: rawBarcode } = await context.params;
    const barcode = normalizeBarcode(decodeURIComponent(rawBarcode));
    if (!barcode) return Response.json({ error: "Strekkoden er ugyldig." }, { status: 400 });
    const body = await request.json() as Record<string, unknown>;
    const cellarId = text(body.cellarId, 80);
    await requireCellarEditor(database, user.userId, cellarId);
    const verdict = body.verdict === "correct" || body.verdict === "incorrect" ? body.verdict : null;
    const cacheVersion = Number(body.cacheVersion);
    if (!verdict || !Number.isInteger(cacheVersion) || cacheVersion < 1) {
      return Response.json({ error: "Vurderingen er ugyldig." }, { status: 400 });
    }

    const current = await database.prepare(`SELECT cache_version AS cacheVersion FROM product_lookup_cache
      WHERE barcode = ? AND status = 'found' AND expires_at > CURRENT_TIMESTAMP LIMIT 1`)
      .bind(barcode)
      .first<{ cacheVersion: number }>();
    if (!current) return Response.json({ error: "Oppslaget er ikke lenger i hurtiglageret." }, { status: 404 });
    if (Number(current.cacheVersion) !== cacheVersion) {
      return Response.json({ error: "Oppslaget er oppdatert. Skann strekkoden på nytt før du vurderer det." }, { status: 409 });
    }

    await database.prepare(`INSERT INTO product_lookup_feedback
      (barcode, cache_version, user_id, verdict) VALUES (?, ?, ?, ?)
      ON CONFLICT(barcode, cache_version, user_id) DO UPDATE SET verdict = excluded.verdict,
        updated_at = CURRENT_TIMESTAMP`)
      .bind(barcode, cacheVersion, user.userId, verdict)
      .run();

    const verification = await verificationSummary(database, barcode, cacheVersion, user.userId);
    let removed = false;
    if (shouldRemoveProductCache(verification.correctVotes, verification.incorrectVotes)) {
      const deletion = await database.prepare(`DELETE FROM product_lookup_cache
        WHERE barcode = ? AND cache_version = ?
          AND (SELECT COUNT(*) FROM product_lookup_feedback f
            WHERE f.barcode = product_lookup_cache.barcode AND f.cache_version = product_lookup_cache.cache_version) >= 10
          AND (SELECT COALESCE(SUM(CASE WHEN f.verdict = 'incorrect' THEN 1 ELSE -1 END), 0)
            FROM product_lookup_feedback f
            WHERE f.barcode = product_lookup_cache.barcode AND f.cache_version = product_lookup_cache.cache_version) >= 5`)
        .bind(barcode, cacheVersion)
        .run();
      removed = Number(deletion.meta?.changes ?? 0) === 1;
    }

    return Response.json({ ok: true, removed, verification: { required: !removed, ...verification } });
  } catch (error) {
    return jsonError(error);
  }
}
