import { getLabelBucket } from "@/db/runtime";
import {
  DEFAULT_OPENAI_FALLBACK_MODEL,
  DEFAULT_OPENAI_MODEL,
  publicIdentificationError,
  requestWineIdentification,
  type LabelImageInput,
} from "@/lib/openai-wine-identification";
import { sha256Hex, type AllowedImageMime } from "@/lib/label-image-security";
import { discardAnalysisImageObjects } from "@/lib/label-image-retention";
import { ensureAppUser, getAppUser, requireCellarEditor } from "@/lib/server-auth";
import {
  WINE_IDENTIFICATION_PROMPT_VERSION,
  WINE_IDENTIFICATION_SCHEMA_VERSION,
  normalizeWineIdentification,
} from "@/lib/wine-identification";
import {
  validateVinmonopoletForceRefresh,
  vinmonopoletIdentificationRunMaterial,
  vinmonopoletRefreshBucket,
} from "@/lib/wine-identification-refresh";
import { normalizeBarcode } from "@/lib/wine-logic";
import { normalizeVinmonopoletProductUrl, vinmonopoletProductNumber } from "@/lib/vinmonopolet-url";

export const dynamic = "force-dynamic";

type Payload = {
  cellarId?: unknown;
  barcode?: unknown;
  vinmonopoletUrl?: unknown;
  labelSessionId?: unknown;
  imageIds?: unknown;
  retainOverviewImage?: unknown;
  forceRefresh?: unknown;
};
type ImageRow = {
  id: string;
  labelType: "front" | "back" | "extra";
  r2Key: string;
  mimeType: AllowedImageMime;
  sha256: string;
};
type ExistingRun = {
  id: string;
  status: string;
  responseJson: string | null;
  model: string | null;
  fallbackModel: string | null;
  usedFallback: number;
  createdAt: string;
};

const LABEL_SESSION_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// The legacy column is still required by existing databases, but completed analyses never expire.
const PERMANENT_RESULT_EXPIRY = "9999-12-31T23:59:59.999Z";

function labelSessionKey(value: string): string | null {
  return LABEL_SESSION_PATTERN.test(value) ? `label-session:${value.toLowerCase()}` : null;
}

function text(value: unknown, maximum = 100): string {
  return String(value ?? "").trim().slice(0, maximum);
}

function imageIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => text(item, 80)).filter(Boolean))].slice(0, 5);
}

function recent(value: string, milliseconds: number): boolean {
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const timestamp = new Date(normalized).getTime();
  return Number.isFinite(timestamp) && Date.now() - timestamp < milliseconds;
}

async function cleanupAnalyzedImages(
  bucket: R2Bucket,
  rows: readonly ImageRow[],
  retainOverviewImage: boolean,
): Promise<{ discardedImageIds: string[]; imageCleanupPending: boolean }> {
  try {
    return {
      discardedImageIds: await discardAnalysisImageObjects(bucket, rows, retainOverviewImage),
      imageCleanupPending: false,
    };
  } catch {
    return { discardedImageIds: [], imageCleanupPending: true };
  }
}

async function knownContext(database: D1Database, cellarId: string, barcode: string): Promise<unknown> {
  const [product, externalCache, confirmations] = await Promise.all([
    database.prepare(`SELECT p.name, p.producer, p.wine_type AS wineType, p.country, p.region,
      p.grapes_json AS grapesJson,
      (SELECT GROUP_CONCAT(v.vintage_label) FROM wine_vintages v WHERE v.product_id = p.id) AS vintages
      FROM wine_products p WHERE p.cellar_id = ? AND p.barcode = ? LIMIT 1`)
      .bind(cellarId, barcode).first<Record<string, unknown>>(),
    database.prepare(`SELECT payload_json AS payloadJson FROM product_lookup_cache
      WHERE barcode = ? AND status = 'found' AND expires_at > CURRENT_TIMESTAMP LIMIT 1`)
      .bind(barcode).first<{ payloadJson: string }>(),
    database.prepare(`SELECT c.confirmed_payload_json AS payloadJson FROM identification_confirmations c
      JOIN identification_runs r ON r.id = c.run_id
      WHERE c.cellar_id = ? AND r.barcode = ? ORDER BY c.created_at DESC LIMIT 3`)
      .bind(cellarId, barcode).all<{ payloadJson: string }>(),
  ]);
  const parse = (value: string | undefined) => {
    try { return value ? JSON.parse(value) : null; } catch { return null; }
  };
  return {
    existingCellarProduct: product ?? null,
    externalProductCache: parse(externalCache?.payloadJson),
    priorUserConfirmations: (confirmations.results ?? []).map((item) => parse(item.payloadJson)).filter(Boolean),
  };
}

export async function POST(request: Request) {
  let database: D1Database | null = null;
  let runId: string | null = null;
  try {
    const user = await getAppUser();
    if (!user) return Response.json({ error: "Du må logge inn." }, { status: 401 });
    database = await ensureAppUser(user);
    const body = await request.json() as Payload;
    const cellarId = text(body.cellarId, 80);
    await requireCellarEditor(database, user.userId, cellarId);
    const rawBarcode = text(body.barcode, 40);
    const rawVinmonopoletUrl = text(body.vinmonopoletUrl, 1_000);
    const rawLabelSessionId = text(body.labelSessionId, 60);
    const requestedImageIds = imageIds(body.imageIds);
    const barcode = rawBarcode ? normalizeBarcode(rawBarcode) : null;
    const vinmonopoletUrl = rawVinmonopoletUrl ? normalizeVinmonopoletProductUrl(rawVinmonopoletUrl) : null;
    if (rawVinmonopoletUrl && !vinmonopoletUrl) {
      return Response.json({ error: "Legg inn en gyldig produktside fra Vinmonopolet." }, { status: 400 });
    }
    const urlMode = Boolean(vinmonopoletUrl);
    const refreshValidation = validateVinmonopoletForceRefresh(
      body.forceRefresh,
      Object.prototype.hasOwnProperty.call(body, "forceRefresh"),
      vinmonopoletUrl,
    );
    if (!refreshValidation.ok) {
      return Response.json({
        error: refreshValidation.reason === "invalid_type"
          ? "forceRefresh må være true eller false."
          : "Ny analyse kan bare brukes med en gyldig Vinmonopolet-lenke.",
      }, { status: 400 });
    }
    const forceRefresh = refreshValidation.forceRefresh;
    if (rawBarcode && !barcode) return Response.json({ error: "Strekkoden er ugyldig." }, { status: 400 });
    if (urlMode && (rawLabelSessionId || requestedImageIds.length > 0)) {
      return Response.json({ error: "Vinmonopolet-lenke kan ikke analyseres sammen med etikettbilder." }, { status: 400 });
    }
    if (!urlMode && rawBarcode && rawLabelSessionId) {
      return Response.json({ error: "Bildene kunne ikke knyttes til flasken. Start på nytt og prøv igjen." }, { status: 400 });
    }
    const sessionKey = !urlMode && !rawBarcode ? labelSessionKey(rawLabelSessionId) : null;
    if (!urlMode && !barcode && !sessionKey) {
      return Response.json({ error: "Vi mistet koblingen til etikettbildet. Gå tilbake og ta bildet på nytt." }, { status: 400 });
    }
    const productNumber = vinmonopoletProductNumber(vinmonopoletUrl);
    const imageLinkKey = urlMode
      ? `VINMONOPOLET:${productNumber}:${barcode ?? "NO_BARCODE"}`
      : barcode ?? sessionKey!;
    const labelOnly = !urlMode && barcode === null;
    const retainOverviewImage = body.retainOverviewImage !== false;
    let rows: ImageRow[] = [];
    if (!urlMode) {
      if (requestedImageIds.length < (labelOnly ? 1 : 2) || requestedImageIds.length > 4) {
        return Response.json({
          error: labelOnly
            ? "Ta bilde av frontetiketten. Du kan legge til baketiketten og ekstra bilder hvis det trengs."
            : "Legg til front- og baketikett, og maksimalt to ekstra bilder.",
        }, { status: 400 });
      }

      const placeholders = requestedImageIds.map(() => "?").join(",");
      const imageResult = await database.prepare(`SELECT id, label_type AS labelType, r2_key AS r2Key,
        mime_type AS mimeType, sha256 FROM label_images
        WHERE cellar_id = ? AND barcode = ? AND id IN (${placeholders})
        ORDER BY CASE label_type WHEN 'front' THEN 0 WHEN 'back' THEN 1 ELSE 2 END, created_at ASC`)
        .bind(cellarId, imageLinkKey, ...requestedImageIds)
        .all<ImageRow>();
      rows = imageResult.results ?? [];
      if (rows.length !== requestedImageIds.length) return Response.json({ error: "Ett eller flere bilder finnes ikke i dette vinskapet." }, { status: 404 });
      const hasFront = rows.some((image) => image.labelType === "front");
      const hasBack = rows.some((image) => image.labelType === "back");
      if (!hasFront || (!labelOnly && !hasBack)) {
        return Response.json({
          error: labelOnly ? "Et bilde av frontetiketten er nødvendig før analyse." : "Front- og baketikett er nødvendig før analyse.",
        }, { status: 400 });
      }
    }

    const refreshBucket = forceRefresh ? vinmonopoletRefreshBucket() : null;
    const imageSetMaterial = vinmonopoletUrl
      ? vinmonopoletIdentificationRunMaterial(vinmonopoletUrl, barcode, refreshBucket)
      : rows.map((image) => `${image.labelType}:${image.sha256}`).sort().join("|");
    const imageSetHash = await sha256Hex(new TextEncoder().encode(imageSetMaterial));
    let existing = await database.prepare(`SELECT id, status, response_json AS responseJson, model,
        fallback_model AS fallbackModel, used_fallback AS usedFallback, created_at AS createdAt
        FROM identification_runs WHERE cellar_id = ? AND barcode = ? AND image_set_hash = ?
        AND prompt_version = ? AND schema_version = ? LIMIT 1`)
        .bind(cellarId, imageLinkKey, imageSetHash, WINE_IDENTIFICATION_PROMPT_VERSION, WINE_IDENTIFICATION_SCHEMA_VERSION)
        .first<ExistingRun>();

    if (existing?.status === "completed" && existing.responseJson) {
      const identification = await normalizeWineIdentification(JSON.parse(existing.responseJson));
      const cleanup = urlMode
        ? { discardedImageIds: [], imageCleanupPending: false }
        : await cleanupAnalyzedImages(getLabelBucket(), rows, retainOverviewImage);
      return Response.json({
        runId: existing.id,
        identification,
        cached: true,
        model: existing.model,
        usedFallback: Boolean(existing.usedFallback),
        ...(vinmonopoletUrl ? { vinmonopoletUrl } : {}),
        ...cleanup,
      });
    }
    if (existing?.status === "pending" && recent(existing.createdAt, 120_000)) {
      return Response.json({
        error: urlMode ? "Denne lenken analyseres allerede. Vent litt og prøv igjen." : "De samme bildene analyseres allerede. Vent litt og prøv igjen.",
        code: "analysis_in_progress",
      }, { status: 409 });
    }

    if (existing) {
      runId = existing.id;
      await database.batch([
        database.prepare(`UPDATE identification_runs SET status = 'pending', requested_by = ?, model = NULL,
          fallback_model = NULL, used_fallback = 0, response_json = NULL, error_code = NULL,
          expires_at = ?, created_at = CURRENT_TIMESTAMP, completed_at = NULL WHERE id = ? AND cellar_id = ?`)
          .bind(user.userId, PERMANENT_RESULT_EXPIRY, runId, cellarId),
        database.prepare("DELETE FROM identification_candidates WHERE run_id = ?").bind(runId),
        database.prepare("DELETE FROM identification_sources WHERE run_id = ?").bind(runId),
      ]);
    } else {
      runId = crypto.randomUUID();
      try {
        await database.prepare(`INSERT INTO identification_runs
          (id, cellar_id, requested_by, barcode, image_set_hash, status, prompt_version, schema_version, expires_at)
          VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`) 
          .bind(runId, cellarId, user.userId, imageLinkKey, imageSetHash, WINE_IDENTIFICATION_PROMPT_VERSION, WINE_IDENTIFICATION_SCHEMA_VERSION, PERMANENT_RESULT_EXPIRY)
          .run();
      } catch {
        existing = await database.prepare(`SELECT id, status, response_json AS responseJson, model,
          fallback_model AS fallbackModel, used_fallback AS usedFallback, created_at AS createdAt
          FROM identification_runs WHERE cellar_id = ? AND barcode = ? AND image_set_hash = ?
          AND prompt_version = ? AND schema_version = ? LIMIT 1`)
          .bind(cellarId, imageLinkKey, imageSetHash, WINE_IDENTIFICATION_PROMPT_VERSION, WINE_IDENTIFICATION_SCHEMA_VERSION)
          .first<ExistingRun>();
        if (existing?.status === "completed" && existing.responseJson) {
          const cleanup = urlMode
            ? { discardedImageIds: [], imageCleanupPending: false }
            : await cleanupAnalyzedImages(getLabelBucket(), rows, retainOverviewImage);
          return Response.json({
            runId: existing.id,
            identification: await normalizeWineIdentification(JSON.parse(existing.responseJson)),
            cached: true,
            model: existing.model,
            usedFallback: Boolean(existing.usedFallback),
            ...(vinmonopoletUrl ? { vinmonopoletUrl } : {}),
            ...cleanup,
          });
        }
        return Response.json({
          error: urlMode ? "Denne lenken analyseres allerede. Vent litt og prøv igjen." : "De samme bildene analyseres allerede. Vent litt og prøv igjen.",
          code: "analysis_in_progress",
        }, { status: 409 });
      }
    }

    if (rows.length > 0) {
      await database.batch(rows.map((image) => database!.prepare(`UPDATE label_images SET analysis_run_id = ?
        WHERE id = ? AND cellar_id = ? AND (analysis_run_id IS NULL OR analysis_run_id = ?)`)
        .bind(runId, image.id, cellarId, runId)));
    }

    const bucket = urlMode ? null : getLabelBucket();
    const openAIImages: LabelImageInput[] = bucket ? await Promise.all(rows.map(async (image) => {
      const object = await bucket.get(image.r2Key);
      if (!object) throw new Error("missing_r2_object");
      return { bytes: await object.arrayBuffer(), mimeType: image.mimeType, labelType: image.labelType };
    })) : [];
    const safetyIdentifier = `wine_${(await sha256Hex(new TextEncoder().encode(`${user.userId}:${cellarId}`))).slice(0, 24)}`;
    const result = await requestWineIdentification({
      apiKey: process.env.OPENAI_API_KEY ?? "",
      model: process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
      fallbackModel: process.env.OPENAI_FALLBACK_MODEL || DEFAULT_OPENAI_FALLBACK_MODEL,
      barcode,
      vinmonopoletUrl,
      knownContext: barcode ? await knownContext(database, cellarId, barcode) : null,
      images: openAIImages,
      safetyIdentifier,
    });

    const statements: D1PreparedStatement[] = [
      database.prepare(`UPDATE identification_runs SET status = 'completed', model = ?, fallback_model = ?,
        used_fallback = ?, response_json = ?, error_code = NULL, completed_at = CURRENT_TIMESTAMP
        WHERE id = ? AND cellar_id = ?`)
        .bind(result.model, result.fallbackModel, result.usedFallback ? 1 : 0, JSON.stringify(result.identification), runId, cellarId),
    ];
    result.identification.candidates.forEach((candidate, ordinal) => {
      statements.push(database!.prepare(`INSERT INTO identification_candidates
        (id, run_id, candidate_id, ordinal, producer, name, vintage_year, confidence, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`) 
        .bind(crypto.randomUUID(), runId, candidate.candidateId, ordinal, candidate.producer, candidate.name, candidate.vintageYear, candidate.confidence, JSON.stringify(candidate)));
    });
    result.identification.sources.forEach((source) => {
      statements.push(database!.prepare(`INSERT INTO identification_sources
        (id, run_id, source_id, url, title, publisher, retrieved_at, source_type, supports_fields_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`) 
        .bind(crypto.randomUUID(), runId, source.sourceId, source.url, source.title, source.publisher, source.retrievedAt, source.sourceType, JSON.stringify(source.supportsFields)));
    });
    await database.batch(statements);
    const cleanup = bucket
      ? await cleanupAnalyzedImages(bucket, rows, retainOverviewImage)
      : { discardedImageIds: [], imageCleanupPending: false };
    return Response.json({
      runId,
      identification: result.identification,
      cached: false,
      model: result.model,
      usedFallback: result.usedFallback,
      ...(vinmonopoletUrl ? { vinmonopoletUrl } : {}),
      ...cleanup,
    });
  } catch (error) {
    const publicError = publicIdentificationError(error);
    if (database && runId) {
      await database.prepare(`UPDATE identification_runs SET status = 'failed', error_code = ?, completed_at = CURRENT_TIMESTAMP
        WHERE id = ?`).bind(publicError.code, runId).run().catch(() => undefined);
    }
    return Response.json(
      { error: publicError.error, code: publicError.code, retryAfter: publicError.retryAfter },
      { status: publicError.status },
    );
  }
}
