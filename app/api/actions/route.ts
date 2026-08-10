import { getLabelBucket } from "@/db/runtime";
import { labelImageIdFromUrl, labelImageUrl } from "@/lib/label-image-retention";
import { estimateDrinkWindow, normalizeBarcode, normalizeVintage, parseStringList } from "@/lib/wine-logic";
import { normalizeFoodPairings, normalizeServingStyle } from "@/lib/wine-profile";
import { ensureAppUser, getAppUser, jsonError, requireMember } from "@/lib/server-auth";
import { isValidPurchaseDate, parsePurchasePriceOre, todayInTimeZone } from "@/lib/purchase";

export const dynamic = "force-dynamic";

type Payload = Record<string, unknown>;
const REMOVAL_REASONS = new Set(["given_away", "broken", "other"]);

function fail(message: string, status = 400): never {
  const error = new Error(message);
  Object.assign(error, { status });
  throw error;
}

function text(value: unknown, maximum = 180): string {
  return String(value ?? "").trim().slice(0, maximum);
}

function required(value: unknown, label: string, maximum = 180): string {
  const result = text(value, maximum);
  if (!result) fail(`${label} mangler.`);
  return result;
}

function month(value: unknown): string | null {
  const result = text(value, 7);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(result) ? result : null;
}

function temperatureRange(value: unknown): { minC: number; maxC: number } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const range = value as Record<string, unknown>;
  const minC = typeof range.minC === "number" ? range.minC : Number.NaN;
  const maxC = typeof range.maxC === "number" ? range.maxC : Number.NaN;
  return Number.isFinite(minC) && Number.isFinite(maxC) && minC >= -5 && maxC <= 35 && minC <= maxC
    ? { minC, maxC }
    : null;
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

function invitationToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return [...bytes].map((part) => part.toString(16).padStart(2, "0")).join("");
}

function allowedWineType(value: unknown): string {
  const result = text(value, 20).toLowerCase();
  return ["red", "white", "rose", "sparkling", "dessert", "fortified", "other"].includes(result)
    ? result
    : "other";
}

function screwCapValue(value: unknown): number | null {
  if (value == null || value === "" || value === "unknown") return null;
  if (value === true || value === 1 || value === "yes" || value === "true") return 1;
  if (value === false || value === 0 || value === "no" || value === "false") return 0;
  fail("Velg en gyldig type lukking.");
}

async function ownedFrontImageUrl(
  database: D1Database,
  imageId: string,
  cellarId: string,
  userId: string,
): Promise<string> {
  const image = await database.prepare(`SELECT id FROM label_images
    WHERE id = ? AND cellar_id = ? AND uploaded_by = ? AND label_type = 'front' LIMIT 1`)
    .bind(imageId, cellarId, userId)
    .first<{ id: string }>();
  if (!image) fail("Frontbildet finnes ikke, eller tilhører en annen bruker.", 404);
  return labelImageUrl(image.id);
}

async function deleteUnreferencedLabelImage(database: D1Database, imageUrl: string | null): Promise<void> {
  const imageId = labelImageIdFromUrl(imageUrl);
  if (!imageId) return;
  const image = await database.prepare(`SELECT li.r2_key AS r2Key
    FROM label_images li
    WHERE li.id = ? AND NOT EXISTS (
      SELECT 1 FROM wine_products p WHERE p.image_url = ?
    ) LIMIT 1`)
    .bind(imageId, labelImageUrl(imageId))
    .first<{ r2Key: string }>();
  if (!image) return;
  try {
    await getLabelBucket().delete(image.r2Key);
    await database.prepare("DELETE FROM label_images WHERE id = ?").bind(imageId).run();
  } catch {
    // The old image is no longer visible. Keep its metadata so cleanup can be retried safely.
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAppUser();
    if (!user) return Response.json({ error: "Du må logge inn." }, { status: 401 });
    const database = await ensureAppUser(user);
    const body = (await request.json()) as Payload;
    const action = required(body.action, "Handling", 40);

    if (action === "createCellar") {
      const name = required(body.name, "Navn", 80);
      const cellarId = crypto.randomUUID();
      await database.batch([
        database.prepare("INSERT INTO cellars (id, name, created_by) VALUES (?, ?, ?)").bind(cellarId, name, user.userId),
        database.prepare("INSERT INTO memberships (cellar_id, user_id, role) VALUES (?, ?, 'owner')").bind(cellarId, user.userId),
      ]);
      return Response.json({ ok: true, cellarId }, { status: 201 });
    }

    if (action === "acceptInvite") {
      const token = required(body.token, "Invitasjonslenke", 128);
      const tokenHash = await sha256(token);
      const invite = await database
        .prepare(`SELECT id, cellar_id AS cellarId, email, status, expires_at AS expiresAt
          FROM invitations WHERE token_hash = ? LIMIT 1`)
        .bind(tokenHash)
        .first<{ id: string; cellarId: string; email: string | null; status: string; expiresAt: string }>();
      if (!invite || invite.status !== "pending") fail("Invitasjonen er ugyldig eller allerede brukt.", 410);
      if (new Date(invite.expiresAt) <= new Date()) fail("Invitasjonen har utløpt.", 410);
      if (invite.email && invite.email.toLowerCase() !== user.email.toLowerCase()) {
        fail("Invitasjonen er sendt til en annen e-postadresse.", 403);
      }
      await database.batch([
        database.prepare("INSERT OR IGNORE INTO memberships (cellar_id, user_id) VALUES (?, ?)").bind(invite.cellarId, user.userId),
        database.prepare(`UPDATE invitations SET status = 'accepted', accepted_by = ?, accepted_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'`).bind(user.userId, invite.id),
      ]);
      return Response.json({ ok: true, cellarId: invite.cellarId });
    }

    const cellarId = required(body.cellarId, "Vinskap", 80);
    await requireMember(database, user.userId, cellarId);

    if (action === "invite") {
      const email = text(body.email, 180).toLowerCase() || null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Skriv inn en gyldig e-postadresse.");
      const token = invitationToken();
      const tokenHash = await sha256(token);
      const inviteId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await database
        .prepare(`INSERT INTO invitations (id, cellar_id, email, token_hash, expires_at, created_by)
          VALUES (?, ?, ?, ?, ?, ?)`) 
        .bind(inviteId, cellarId, email, tokenHash, expiresAt, user.userId)
        .run();
      return Response.json({ ok: true, token, expiresAt }, { status: 201 });
    }

    if (action === "updateBottlePrice") {
      const bottleId = required(body.bottleId, "Flaske", 80);
      const purchasePriceOre = parsePurchasePriceOre(body.purchasePrice);
      if (purchasePriceOre === null) {
        fail("Pris må være et positivt beløp med maks 5 siffer og 2 desimaler.");
      }
      const result = await database.prepare(`UPDATE bottles SET price_nok_ore = ?
        WHERE id = ? AND cellar_id = ? AND status IN ('available', 'consumed')`)
        .bind(purchasePriceOre, bottleId, cellarId)
        .run();
      if (Number(result.meta?.changes ?? 0) !== 1) fail("Flasken finnes ikke eller kan ikke oppdateres.", 404);
      return Response.json({ ok: true, bottleId, priceNokOre: purchasePriceOre });
    }

    if (action === "addWine") {
      const rawBarcode = text(body.barcode, 40);
      const barcode = rawBarcode ? normalizeBarcode(rawBarcode) : `MANUAL-${crypto.randomUUID()}`;
      if (rawBarcode && !barcode) fail("Strekkoden er ugyldig. Kontroller sifrene og prøv igjen.");
      const name = required(body.name, "Navn", 160);
      const producer = text(body.producer, 120) || null;
      const wineType = allowedWineType(body.wineType);
      const country = text(body.country, 80) || null;
      const region = text(body.region, 100) || null;
      const grapes = parseStringList(body.grapes);
      const screwCap = screwCapValue(body.screwCap);
      const overviewImageId = text(body.overviewImageId, 80);
      const imageUrl = overviewImageId
        ? await ownedFrontImageUrl(database, overviewImageId, cellarId, user.userId)
        : null;
      let dataSource = ["open_food_facts", "upcitemdb", "local_sample", "openai_label", "openai_cache"].includes(text(body.dataSource, 30))
        ? text(body.dataSource, 30)
        : "manual";
      let sourceUrl = text(body.sourceUrl, 500) || null;
      const vintage = normalizeVintage(text(body.vintage, 20));
      const count = Math.max(1, Math.min(99, Number(body.count) || 1));
      const suppliedPurchaseDate = body.purchaseDate == null ? "" : String(body.purchaseDate).trim();
      const purchaseDate = suppliedPurchaseDate || todayInTimeZone();
      if (!isValidPurchaseDate(purchaseDate)) fail("Velg en gyldig kjøpsdato.");
      const purchasePriceOre = parsePurchasePriceOre(body.purchasePrice);
      if (purchasePriceOre === null) {
        fail("Pris må være et positivt beløp med maks 5 siffer og 2 desimaler.");
      }
      const identificationRunId = text(body.identificationRunId, 80);
      const identificationCandidateId = text(body.identificationCandidateId, 80);
      let identificationCandidate: Record<string, unknown> | null = null;
      if (identificationRunId || identificationCandidateId) {
        if (!identificationRunId || !identificationCandidateId) fail("Forslaget kunne ikke lagres. Prøv på nytt eller registrer manuelt.");
        const candidateRow = await database.prepare(`SELECT c.payload_json AS payloadJson,
          (SELECT s.url FROM identification_sources s WHERE s.run_id = r.id ORDER BY s.rowid ASC LIMIT 1) AS sourceUrl
          FROM identification_candidates c JOIN identification_runs r ON r.id = c.run_id
          WHERE r.id = ? AND c.candidate_id = ? AND r.cellar_id = ? AND r.requested_by = ?
            AND r.status = 'completed' LIMIT 1`)
          .bind(identificationRunId, identificationCandidateId, cellarId, user.userId)
          .first<{ payloadJson: string; sourceUrl: string | null }>();
        if (!candidateRow) fail("Forslaget kunne ikke lagres. Prøv på nytt eller registrer manuelt.", 404);
        try {
          identificationCandidate = JSON.parse(candidateRow.payloadJson) as Record<string, unknown>;
        } catch {
          fail("Forslaget kunne ikke lagres. Prøv på nytt eller registrer manuelt.", 409);
        }
        sourceUrl = candidateRow.sourceUrl;
        dataSource = "openai_label";
      }

      let product = await database
        .prepare("SELECT id, data_source AS dataSource FROM wine_products WHERE cellar_id = ? AND barcode = ? LIMIT 1")
        .bind(cellarId, barcode)
        .first<{ id: string; dataSource: string }>();
      if (!product) {
        const productId = crypto.randomUUID();
        await database.prepare(`INSERT OR IGNORE INTO wine_products
          (id, cellar_id, barcode, name, producer, wine_type, country, region, grapes_json, image_url, data_source, source_url)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(productId, cellarId, barcode, name, producer, wineType, country, region, JSON.stringify(grapes), imageUrl, dataSource, sourceUrl)
          .run();
        product = await database
          .prepare("SELECT id, data_source AS dataSource FROM wine_products WHERE cellar_id = ? AND barcode = ? LIMIT 1")
          .bind(cellarId, barcode)
          .first<{ id: string; dataSource: string }>();
      } else if (!identificationCandidate) {
        await database.prepare(`UPDATE wine_products SET name = ?, producer = ?, wine_type = ?, country = ?, region = ?,
          grapes_json = ?, image_url = COALESCE(?, image_url), data_source = ?, source_url = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND cellar_id = ?`)
          .bind(name, producer, wineType, country, region, JSON.stringify(grapes), imageUrl, dataSource, sourceUrl, product.id, cellarId)
          .run();
      }
      if (!product) fail("Vinen kunne ikke lagres.", 500);
      if (imageUrl) {
        await database.prepare(`UPDATE wine_products SET image_url = COALESCE(image_url, ?),
          updated_at = CURRENT_TIMESTAMP WHERE id = ? AND cellar_id = ?`)
          .bind(imageUrl, product.id, cellarId)
          .run();
      }

      const foodPairings = normalizeFoodPairings(identificationCandidate?.foodPairings);
      const servingStyle = normalizeServingStyle(identificationCandidate?.servingStyle);
      const servingAdvice = identificationCandidate ? text(identificationCandidate.servingAdvice, 500) || null : null;
      const aromas = parseStringList(identificationCandidate?.aromas);
      const flavors = parseStringList(identificationCandidate?.flavors);
      const tastingNote = identificationCandidate ? text(identificationCandidate.tastingNote, 1200) || null : null;
      const storageAdvice = identificationCandidate ? text(identificationCandidate.storageAdvice, 500) || null : null;
      const storageTemperature = temperatureRange(identificationCandidate?.storageTemperatureC);
      const servingTemperature = temperatureRange(identificationCandidate?.servingTemperatureC);

      let wineVintage = await database
        .prepare("SELECT id, drink_window_manual AS drinkWindowManual FROM wine_vintages WHERE product_id = ? AND vintage_label = ? LIMIT 1")
        .bind(product.id, vintage)
        .first<{ id: string; drinkWindowManual: number }>();
      if (!wineVintage) {
        const estimate = estimateDrinkWindow({ vintage, wineType, grapes, region });
        const suppliedStart = month(body.drinkStart);
        const suppliedEnd = month(body.drinkEnd);
        const isManual = Boolean(suppliedStart && suppliedEnd);
        const candidateStart = identificationCandidate && Number.isInteger(identificationCandidate.drinkFromYear)
          ? `${identificationCandidate.drinkFromYear}-01`
          : null;
        const candidateEnd = identificationCandidate && Number.isInteger(identificationCandidate.drinkToYear)
          ? `${identificationCandidate.drinkToYear}-12`
          : null;
        const usesCandidateWindow = Boolean(
          identificationCandidate && suppliedStart && suppliedEnd &&
          suppliedStart === candidateStart && suppliedEnd === candidateEnd,
        );
        const candidateConfidence = identificationCandidate && ["high", "medium", "low"].includes(String(identificationCandidate.confidence))
          ? String(identificationCandidate.confidence)
          : "low";
        const candidateReasons = identificationCandidate && Array.isArray(identificationCandidate.confidenceReasons)
          ? identificationCandidate.confidenceReasons.map(String).slice(0, 4).join(" ").slice(0, 1000)
          : "";
        const vintageId = crypto.randomUUID();
        await database.prepare(`INSERT OR IGNORE INTO wine_vintages
          (id, product_id, vintage_label, drink_start, drink_end, drink_source, drink_confidence, drink_explanation,
            drink_window_manual, screw_cap, food_pairings_json, serving_style, serving_advice, aromas_json, flavors_json, tasting_note,
            storage_advice, storage_temperature_min_c, storage_temperature_max_c,
            serving_temperature_min_c, serving_temperature_max_c, profile_source)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(
            vintageId,
            product.id,
            vintage,
            isManual ? suppliedStart : estimate.start,
            isManual ? suppliedEnd : estimate.end,
            usesCandidateWindow ? "external" : isManual ? "manual" : estimate.source,
            usesCandidateWindow ? candidateConfidence : isManual ? "high" : estimate.confidence,
            usesCandidateWindow
              ? candidateReasons || "Kildebelagt intervall fra den bekreftede etikettanalysen."
              : isManual ? "Perioden er satt av et medlem i vinskapet." : estimate.explanation,
            isManual && !usesCandidateWindow ? 1 : 0,
            screwCap,
            JSON.stringify(foodPairings),
            servingStyle,
            servingAdvice,
            JSON.stringify(aromas),
            JSON.stringify(flavors),
            tastingNote,
            storageAdvice,
            storageTemperature?.minC ?? null,
            storageTemperature?.maxC ?? null,
            servingTemperature?.minC ?? null,
            servingTemperature?.maxC ?? null,
            identificationCandidate ? "openai" : "manual",
          )
          .run();
        wineVintage = await database
          .prepare("SELECT id, drink_window_manual AS drinkWindowManual FROM wine_vintages WHERE product_id = ? AND vintage_label = ? LIMIT 1")
          .bind(product.id, vintage)
          .first<{ id: string; drinkWindowManual: number }>();
      }
      if (!wineVintage) fail("Årgangen kunne ikke lagres.", 500);
      if (identificationCandidate) {
        await database.prepare(`UPDATE wine_vintages SET food_pairings_json = ?, serving_style = ?, serving_advice = ?,
          aromas_json = ?, flavors_json = ?, tasting_note = ?, storage_advice = ?,
          storage_temperature_min_c = ?, storage_temperature_max_c = ?, serving_temperature_min_c = ?,
          serving_temperature_max_c = ?, profile_source = 'openai', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .bind(
            JSON.stringify(foodPairings),
            servingStyle,
            servingAdvice,
            JSON.stringify(aromas),
            JSON.stringify(flavors),
            tastingNote,
            storageAdvice,
            storageTemperature?.minC ?? null,
            storageTemperature?.maxC ?? null,
            servingTemperature?.minC ?? null,
            servingTemperature?.maxC ?? null,
            wineVintage.id,
          )
          .run();
      }

      const bottleStatements: D1PreparedStatement[] = [];
      for (let index = 0; index < count; index += 1) {
        bottleStatements.push(
          database.prepare(`INSERT INTO bottles
            (id, cellar_id, vintage_id, added_by, purchase_date, price_nok_ore)
            VALUES (?, ?, ?, ?, ?, ?)`)
            .bind(crypto.randomUUID(), cellarId, wineVintage.id, user.userId, purchaseDate, purchasePriceOre),
        );
      }
      await database.batch(bottleStatements);
      if (identificationCandidate && identificationRunId && identificationCandidateId) {
        await database.prepare(`INSERT INTO identification_confirmations
          (id, run_id, candidate_id, cellar_id, confirmed_by, product_id, vintage_id, confirmed_payload_json, was_edited)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(
            crypto.randomUUID(),
            identificationRunId,
            identificationCandidateId,
            cellarId,
            user.userId,
            product.id,
            wineVintage.id,
            JSON.stringify({
              name, producer, wineType, country, region, grapes, vintage,
              drinkStart: month(body.drinkStart), drinkEnd: month(body.drinkEnd),
              screwCap: screwCap == null ? null : Boolean(screwCap),
              foodPairings, servingStyle, servingAdvice, aromas, flavors, tastingNote,
              storageAdvice, storageTemperatureC: storageTemperature, servingTemperatureC: servingTemperature,
            }),
            body.candidateEdited ? 1 : 0,
          )
          .run();
      }
      return Response.json({ ok: true, vintageId: wineVintage.id, count }, { status: 201 });
    }

    if (action === "drinkOne") {
      const vintageId = required(body.vintageId, "Årgang", 80);
      const bottle = await database
        .prepare(`SELECT id FROM bottles WHERE cellar_id = ? AND vintage_id = ? AND status = 'available'
          ORDER BY added_at ASC, id ASC LIMIT 1`)
        .bind(cellarId, vintageId)
        .first<{ id: string }>();
      if (!bottle) fail("Det er ingen flasker igjen av denne vinen.", 409);
      const consumptionId = crypto.randomUUID();
      const results = await database.batch([
        database.prepare(`INSERT INTO consumptions (id, cellar_id, bottle_id, user_id)
          SELECT ?, cellar_id, id, ? FROM bottles
          WHERE id = ? AND cellar_id = ? AND status = 'available'`)
          .bind(consumptionId, user.userId, bottle.id, cellarId),
        database.prepare(`UPDATE bottles SET status = 'consumed', consumed_by = ?, consumed_at = CURRENT_TIMESTAMP, consumption_id = ?
          WHERE id = ? AND cellar_id = ? AND status = 'available'`)
          .bind(user.userId, consumptionId, bottle.id, cellarId),
      ]);
      if (Number(results[0].meta?.changes ?? 0) !== 1 || Number(results[1].meta?.changes ?? 0) !== 1) {
        fail("Flasken ble akkurat brukt av et annet medlem. Beholdningen er oppdatert.", 409);
      }
      return Response.json({ ok: true, consumptionId, bottleId: bottle.id });
    }

    if (action === "removeBottle") {
      const vintageId = required(body.vintageId, "Årgang", 80);
      const removalReason = text(body.reason, 30);
      if (!REMOVAL_REASONS.has(removalReason)) {
        fail("Velg hvorfor flasken fjernes.");
      }

      const bottle = await database
        .prepare(`SELECT id FROM bottles WHERE cellar_id = ? AND vintage_id = ? AND status = 'available'
          ORDER BY added_at ASC, id ASC LIMIT 1`)
        .bind(cellarId, vintageId)
        .first<{ id: string }>();
      if (!bottle) {
        const wine = await database.prepare(`SELECT 1 AS found FROM wine_vintages v
          JOIN wine_products p ON p.id = v.product_id
          WHERE v.id = ? AND p.cellar_id = ? LIMIT 1`)
          .bind(vintageId, cellarId)
          .first();
        if (!wine) fail("Vinen finnes ikke i dette vinskapet.", 404);
        fail("Det er ingen tilgjengelige flasker å fjerne.", 409);
      }

      const result = await database.prepare(`UPDATE bottles
        SET status = 'removed', removed_by = ?, removed_at = CURRENT_TIMESTAMP, removal_reason = ?
        WHERE id = ? AND cellar_id = ? AND status = 'available'`)
        .bind(user.userId, removalReason, bottle.id, cellarId)
        .run();
      if (Number(result.meta?.changes ?? 0) !== 1) {
        fail("Flasken ble akkurat endret av et annet medlem. Beholdningen er oppdatert.", 409);
      }
      return Response.json({ ok: true, bottleId: bottle.id, reason: removalReason });
    }

    if (action === "rateConsumption") {
      const consumptionId = required(body.consumptionId, "Historikkpost", 80);
      const ratingValue = body.rating == null || body.rating === "" ? null : Number(body.rating);
      if (ratingValue != null && (!Number.isInteger(ratingValue) || ratingValue < 1 || ratingValue > 5)) {
        fail("Vurderingen må være fra 1 til 5 stjerner.");
      }
      const consumedAt = text(body.consumedAt, 32);
      if (consumedAt && Number.isNaN(new Date(consumedAt).getTime())) fail("Datoen er ugyldig.");
      const result = await database.prepare(`UPDATE consumptions
        SET rating = ?, note = ?, food_tags_json = ?, occasion_tags_json = ?,
          consumed_at = COALESCE(?, consumed_at), updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND cellar_id = ?`)
        .bind(
          ratingValue,
          text(body.note, 1200) || null,
          JSON.stringify(parseStringList(body.foodTags)),
          JSON.stringify(parseStringList(body.occasionTags)),
          consumedAt || null,
          consumptionId,
          cellarId,
        )
        .run();
      if (Number(result.meta?.changes ?? 0) !== 1) fail("Historikkposten finnes ikke.", 404);
      return Response.json({ ok: true });
    }

    if (action === "undoConsumption") {
      const consumptionId = required(body.consumptionId, "Historikkpost", 80);
      const consumption = await database.prepare(`SELECT bottle_id AS bottleId FROM consumptions
        WHERE id = ? AND cellar_id = ? AND consumed_at >= datetime('now', '-15 minutes') LIMIT 1`)
        .bind(consumptionId, cellarId)
        .first<{ bottleId: string }>();
      if (!consumption) fail("Angrefristen er utløpt eller posten finnes ikke.", 409);
      await database.batch([
        database.prepare(`UPDATE bottles SET status = 'available', consumed_by = NULL, consumed_at = NULL, consumption_id = NULL
          WHERE id = ? AND cellar_id = ? AND consumption_id = ?`).bind(consumption.bottleId, cellarId, consumptionId),
        database.prepare("DELETE FROM consumptions WHERE id = ? AND cellar_id = ?").bind(consumptionId, cellarId),
      ]);
      return Response.json({ ok: true });
    }

    if (action === "createTag") {
      const name = required(body.name, "Navn", 60);
      const existing = await database.prepare("SELECT id FROM tags WHERE cellar_id = ? AND name = ? COLLATE NOCASE LIMIT 1")
        .bind(cellarId, name).first();
      if (existing) fail("En merkelapp med dette navnet finnes allerede.", 409);
      const tagId = crypto.randomUUID();
      try {
        await database.prepare("INSERT INTO tags (id, cellar_id, name, color) VALUES (?, ?, ?, ?)")
          .bind(tagId, cellarId, name, text(body.color, 20) || "burgundy")
          .run();
      } catch {
        fail("En merkelapp med dette navnet finnes allerede.", 409);
      }
      return Response.json({ ok: true, tagId }, { status: 201 });
    }

    if (action === "assignTag") {
      const vintageId = required(body.vintageId, "Vin", 80);
      const name = required(body.name, "Navn", 60);
      const wine = await database.prepare(`SELECT 1 AS found FROM bottles
        WHERE vintage_id = ? AND cellar_id = ? LIMIT 1`).bind(vintageId, cellarId).first();
      if (!wine) fail("Vinen finnes ikke.", 404);

      let tag = await database.prepare("SELECT id FROM tags WHERE cellar_id = ? AND name = ? COLLATE NOCASE LIMIT 1")
        .bind(cellarId, name).first<{ id: string }>();
      let created = false;
      if (!tag) {
        const tagId = crypto.randomUUID();
        try {
          await database.prepare("INSERT INTO tags (id, cellar_id, name, color) VALUES (?, ?, ?, 'burgundy')")
            .bind(tagId, cellarId, name).run();
          tag = { id: tagId };
          created = true;
        } catch {
          tag = await database.prepare("SELECT id FROM tags WHERE cellar_id = ? AND name = ? COLLATE NOCASE LIMIT 1")
            .bind(cellarId, name).first<{ id: string }>();
        }
      }
      if (!tag) fail("Merkelappen kunne ikke lagres.", 500);
      await database.prepare("INSERT OR IGNORE INTO wine_tags (vintage_id, tag_id) VALUES (?, ?)")
        .bind(vintageId, tag.id).run();
      return Response.json({ ok: true, tagId: tag.id, created }, { status: created ? 201 : 200 });
    }

    if (action === "renameTag") {
      const tagId = required(body.tagId, "Merkelapp", 80);
      const name = required(body.name, "Navn", 60);
      const existing = await database.prepare("SELECT id FROM tags WHERE cellar_id = ? AND id != ? AND name = ? COLLATE NOCASE LIMIT 1")
        .bind(cellarId, tagId, name).first();
      if (existing) fail("En merkelapp med dette navnet finnes allerede.", 409);
      const result = await database.prepare("UPDATE tags SET name = ? WHERE id = ? AND cellar_id = ?")
        .bind(name, tagId, cellarId)
        .run();
      if (Number(result.meta?.changes ?? 0) !== 1) fail("Merkelappen finnes ikke.", 404);
      return Response.json({ ok: true });
    }

    if (action === "mergeTags") {
      const sourceTagId = required(body.sourceTagId, "Merkelapp", 80);
      const targetTagId = required(body.targetTagId, "Merkelapp", 80);
      if (sourceTagId === targetTagId) fail("Velg to forskjellige merkelapper.");
      const [sourceTag, targetTag] = await Promise.all([
        database.prepare("SELECT id FROM tags WHERE id = ? AND cellar_id = ?").bind(sourceTagId, cellarId).first(),
        database.prepare("SELECT id FROM tags WHERE id = ? AND cellar_id = ?").bind(targetTagId, cellarId).first(),
      ]);
      if (!sourceTag || !targetTag) fail("En av merkelappene finnes ikke.", 404);
      await database.batch([
        database.prepare(`INSERT OR IGNORE INTO wine_tags (vintage_id, tag_id)
          SELECT vintage_id, ? FROM wine_tags WHERE tag_id = ?`).bind(targetTagId, sourceTagId),
        database.prepare("DELETE FROM wine_tags WHERE tag_id = ?").bind(sourceTagId),
        database.prepare("DELETE FROM tags WHERE id = ? AND cellar_id = ?").bind(sourceTagId, cellarId),
      ]);
      return Response.json({ ok: true, tagId: targetTagId });
    }

    if (action === "deleteTag") {
      const tagId = required(body.tagId, "Merkelapp", 80);
      const result = await database.prepare("DELETE FROM tags WHERE id = ? AND cellar_id = ?")
        .bind(tagId, cellarId)
        .run();
      if (Number(result.meta?.changes ?? 0) !== 1) fail("Merkelappen finnes ikke.", 404);
      return Response.json({ ok: true });
    }

    if (action === "toggleTag") {
      const tagId = required(body.tagId, "Merkelapp", 80);
      const vintageId = required(body.vintageId, "Vin", 80);
      const [tag, wine] = await Promise.all([
        database.prepare("SELECT 1 AS found FROM tags WHERE id = ? AND cellar_id = ?").bind(tagId, cellarId).first(),
        database.prepare(`SELECT 1 AS found FROM bottles WHERE vintage_id = ? AND cellar_id = ? LIMIT 1`).bind(vintageId, cellarId).first(),
      ]);
      if (!tag || !wine) fail("Vinen eller merkelappen finnes ikke.", 404);
      const assigned = await database.prepare("SELECT 1 AS found FROM wine_tags WHERE vintage_id = ? AND tag_id = ?")
        .bind(vintageId, tagId).first();
      if (assigned) {
        await database.prepare("DELETE FROM wine_tags WHERE vintage_id = ? AND tag_id = ?").bind(vintageId, tagId).run();
      } else {
        await database.prepare("INSERT INTO wine_tags (vintage_id, tag_id) VALUES (?, ?)").bind(vintageId, tagId).run();
      }
      return Response.json({ ok: true, assigned: !assigned });
    }

    if (action === "updateWineImage") {
      const vintageId = required(body.vintageId, "Vin", 80);
      const wine = await database.prepare(`SELECT p.id AS productId, p.image_url AS imageUrl
        FROM wine_vintages v JOIN wine_products p ON p.id = v.product_id
        WHERE v.id = ? AND p.cellar_id = ? LIMIT 1`)
        .bind(vintageId, cellarId)
        .first<{ productId: string; imageUrl: string | null }>();
      if (!wine) fail("Vinen finnes ikke.", 404);

      const imageId = text(body.imageId, 80);
      const nextImageUrl = imageId
        ? await ownedFrontImageUrl(database, imageId, cellarId, user.userId)
        : null;
      await database.prepare(`UPDATE wine_products SET image_url = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND cellar_id = ?`)
        .bind(nextImageUrl, wine.productId, cellarId)
        .run();
      if (wine.imageUrl !== nextImageUrl) {
        await deleteUnreferencedLabelImage(database, wine.imageUrl);
      }
      return Response.json({ ok: true, imageUrl: nextImageUrl });
    }

    if (action === "updateWine") {
      const vintageId = required(body.vintageId, "Vin", 80);
      const wine = await database.prepare(`SELECT p.id AS productId FROM wine_vintages v
        JOIN wine_products p ON p.id = v.product_id
        WHERE v.id = ? AND p.cellar_id = ? LIMIT 1`).bind(vintageId, cellarId).first<{ productId: string }>();
      if (!wine) fail("Vinen finnes ikke.", 404);
      const name = required(body.name, "Navn", 160);
      const start = month(body.drinkStart);
      const end = month(body.drinkEnd);
      if ((start && !end) || (!start && end) || (start && end && start > end)) {
        fail("Drikkeperioden må ha gyldig start og slutt.");
      }
      await database.batch([
        database.prepare(`UPDATE wine_products SET name = ?, producer = ?, wine_type = ?, country = ?, region = ?,
          grapes_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND cellar_id = ?`)
          .bind(
            name,
            text(body.producer, 120) || null,
            allowedWineType(body.wineType),
            text(body.country, 80) || null,
            text(body.region, 100) || null,
            JSON.stringify(parseStringList(body.grapes)),
            wine.productId,
            cellarId,
          ),
        database.prepare(`UPDATE wine_vintages SET drink_start = ?, drink_end = ?, drink_source = ?,
          drink_confidence = ?, drink_explanation = ?, drink_window_manual = ?, screw_cap = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`)
          .bind(
            start,
            end,
            start && end ? "manual" : "estimate",
            start && end ? "high" : "low",
            start && end ? "Perioden er satt av et medlem i vinskapet." : "Det finnes ikke nok informasjon til å beregne en periode.",
            start && end ? 1 : 0,
            screwCapValue(body.screwCap),
            vintageId,
          ),
      ]);
      return Response.json({ ok: true });
    }

    fail("Ukjent handling.", 404);
  } catch (error) {
    return jsonError(error);
  }
}
