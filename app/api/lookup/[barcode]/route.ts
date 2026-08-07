import { productProvider } from "@/lib/product-provider";
import { normalizeBarcode } from "@/lib/wine-logic";
import { ensureAppUser, getAppUser, jsonError, requireMember } from "@/lib/server-auth";
import { WINE_IDENTIFICATION_PROMPT_VERSION, WINE_IDENTIFICATION_SCHEMA_VERSION, normalizeWineIdentification } from "@/lib/wine-identification";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ barcode: string }> }) {
  try {
    const user = await getAppUser();
    if (!user) return Response.json({ error: "Du må logge inn." }, { status: 401 });
    const database = await ensureAppUser(user);
    const { barcode: rawBarcode } = await context.params;
    const barcode = normalizeBarcode(decodeURIComponent(rawBarcode));
    if (!barcode) return Response.json({ error: "Strekkoden er ugyldig." }, { status: 400 });
    const cellarId = new URL(request.url).searchParams.get("cellar") ?? "";
    await requireMember(database, user.userId, cellarId);

    const product = await database.prepare(`SELECT id, barcode, name, producer, wine_type AS wineType,
      country, region, grapes_json AS grapesJson, image_url AS imageUrl, data_source AS dataSource, source_url AS sourceUrl
      FROM wine_products WHERE cellar_id = ? AND barcode = ? LIMIT 1`)
      .bind(cellarId, barcode)
      .first<Record<string, unknown>>();

    if (product) {
      const vintages = await database.prepare(`SELECT v.id AS vintageId, v.vintage_label AS vintage,
        v.drink_start AS drinkStart, v.drink_end AS drinkEnd,
        SUM(CASE WHEN b.status = 'available' THEN 1 ELSE 0 END) AS availableCount
        FROM wine_vintages v LEFT JOIN bottles b ON b.vintage_id = v.id AND b.cellar_id = ?
        WHERE v.product_id = ? GROUP BY v.id ORDER BY v.drink_end ASC, v.vintage_label DESC`)
        .bind(cellarId, product.id)
        .all<Record<string, unknown>>();
      return Response.json({
        kind: "known",
        product: {
          ...product,
          grapes: JSON.parse(String(product.grapesJson ?? "[]")),
          grapesJson: undefined,
        },
        vintages: (vintages.results ?? []).map((vintage) => ({ ...vintage, availableCount: Number(vintage.availableCount ?? 0) })),
      });
    }

    const identificationCache = await database.prepare(`SELECT id, response_json AS responseJson,
      model, used_fallback AS usedFallback FROM identification_runs
      WHERE cellar_id = ? AND barcode = ? AND status = 'completed'
        AND prompt_version = ? AND schema_version = ? AND expires_at > CURRENT_TIMESTAMP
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
          model: identificationCache.model,
          usedFallback: Boolean(identificationCache.usedFallback),
        });
      } catch {
        // Ignore an obsolete or corrupted cached payload and continue to normal lookup.
      }
    }

    const cached = await database.prepare(`SELECT payload_json AS payloadJson FROM product_lookup_cache
      WHERE barcode = ? AND status = 'found' AND expires_at > CURRENT_TIMESTAMP LIMIT 1`)
      .bind(barcode)
      .first<{ payloadJson: string }>();
    if (cached) {
      return Response.json({ kind: "suggestion", lookup: JSON.parse(cached.payloadJson), cached: true });
    }

    const lookup = await productProvider.lookup(barcode);
    if (lookup.kind === "found") {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      await database.prepare(`INSERT INTO product_lookup_cache (barcode, provider, status, payload_json, expires_at)
        VALUES (?, ?, 'found', ?, ?)
        ON CONFLICT(barcode) DO UPDATE SET provider = excluded.provider, status = excluded.status,
          payload_json = excluded.payload_json, fetched_at = CURRENT_TIMESTAMP, expires_at = excluded.expires_at`)
        .bind(barcode, productProvider.name, JSON.stringify(lookup), expiresAt)
        .run();
    }

    return Response.json({ kind: "suggestion", lookup, cached: false });
  } catch (error) {
    return jsonError(error);
  }
}
