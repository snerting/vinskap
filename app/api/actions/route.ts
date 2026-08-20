import { getLabelBucket } from "@/db/runtime";
import {
  PRODUCT_AI_MANUAL_FIELD_NAMES,
  VINTAGE_AI_MANUAL_FIELD_NAMES,
  appendChangedAiManualFields,
  isFieldManuallyOverridden,
  parseAiManualFields,
  type ProductAiManualFieldName,
  type VintageAiManualFieldName,
} from "@/lib/ai-manual-overrides";
import { labelImageIdFromUrl, labelImageUrl } from "@/lib/label-image-retention";
import {
  VINTAGE_PROFILE_AI_MANUAL_FIELDS,
  cloneKnownVintageProfile,
} from "@/lib/known-vintage-profile";
import { estimateDrinkWindow, normalizeBarcode, normalizeVintage, parseStringList, safeJsonList } from "@/lib/wine-logic";
import { SERVING_STYLE_VALUES, normalizeFoodPairings, normalizeServingStyle } from "@/lib/wine-profile";
import { candidateInternetSourceIds } from "@/lib/wine-sources";
import { VINMONOPOLET_PRIMARY_SOURCE_ID } from "@/lib/vinmonopolet-url";
import { isShareAccessRole } from "@/lib/cellar-access";
import { ensureAppUser, getAppUser, jsonError, requireCellarEditor, requireCellarOwner } from "@/lib/server-auth";
import { isValidPurchaseDate, parsePurchasePriceOre, stableMiddayTimestamp, todayInTimeZone } from "@/lib/purchase";
import { normalizeTagQuery } from "@/lib/tag-management";

export const dynamic = "force-dynamic";

type Payload = Record<string, unknown>;
const REMOVAL_REASONS = new Set(["given_away", "broken", "other"]);
const AI_PRODUCT_SOURCES = new Set(["openai_label", "openai_cache"]);
const DRINK_AI_MANUAL_FIELDS = ["drinkStart", "drinkEnd", "drinkExplanation"] as const satisfies readonly VintageAiManualFieldName[];
const PROFILE_AI_MANUAL_FIELDS = VINTAGE_PROFILE_AI_MANUAL_FIELDS;

type WineUpdateRow = {
  productId: string;
  barcode: string;
  name: string;
  producer: string | null;
  wineType: string;
  country: string | null;
  region: string | null;
  grapesJson: string;
  dataSource: string;
  sourceUrl: string | null;
  productAiManualFieldsJson: string;
  vintage: string;
  drinkStart: string | null;
  drinkEnd: string | null;
  drinkSource: string;
  drinkConfidence: string;
  drinkExplanation: string | null;
  drinkWindowManual: number;
  foodPairingsJson: string;
  servingStyle: string;
  servingAdvice: string | null;
  aromasJson: string;
  flavorsJson: string;
  tastingNote: string | null;
  storageAdvice: string | null;
  storageTemperatureMinC: number | null;
  storageTemperatureMaxC: number | null;
  servingTemperatureMinC: number | null;
  servingTemperatureMaxC: number | null;
  profileSource: string;
  vintageAiManualFieldsJson: string;
};

type ExistingProductRow = {
  id: string;
  barcode: string;
  name: string;
  producer: string | null;
  wineType: string;
  country: string | null;
  region: string | null;
  grapesJson: string;
  imageUrl: string | null;
  dataSource: string;
  sourceUrl: string | null;
  aiManualFieldsJson: string;
};

type ExistingVintageRow = {
  id: string;
  drinkStart: string | null;
  drinkEnd: string | null;
  drinkSource: string;
  drinkConfidence: string;
  drinkExplanation: string | null;
  drinkWindowManual: number;
  profileSource: string;
  foodPairingsJson: string;
  servingStyle: string;
  servingAdvice: string | null;
  aromasJson: string;
  flavorsJson: string;
  tastingNote: string | null;
  storageAdvice: string | null;
  storageTemperatureMinC: number | null;
  storageTemperatureMaxC: number | null;
  servingTemperatureMinC: number | null;
  servingTemperatureMaxC: number | null;
  aiManualFieldsJson: string;
};

type RegistrationTagAssignment = {
  id: string;
  name: string;
  create: boolean;
};

function fail(message: string, status = 400): never {
  const error = new Error(message);
  Object.assign(error, { status });
  throw error;
}

function text(value: unknown, maximum = 180): string {
  return String(value ?? "").trim().slice(0, maximum);
}

function has(payload: Payload, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(payload, key);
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

function strictMonth(value: unknown, label: string): string | null {
  const candidate = text(value, 7);
  if (!candidate) return null;
  const normalized = month(candidate);
  if (!normalized) fail(`${label} må være en gyldig måned.`);
  return normalized;
}

function strictWineType(value: unknown): string {
  const candidate = text(value, 20).toLowerCase();
  if (!["red", "white", "rose", "sparkling", "dessert", "fortified", "other"].includes(candidate)) {
    fail("Velg en gyldig vintype.");
  }
  return candidate;
}

function strictServingStyle(value: unknown): string {
  const candidate = text(value, 40);
  if (!SERVING_STYLE_VALUES.includes(candidate as typeof SERVING_STYLE_VALUES[number])) {
    fail("Velg en gyldig serveringsmåte.");
  }
  return candidate;
}

function optionalHttpUrl(value: unknown): string | null {
  const candidate = text(value, 500);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Unsupported protocol");
  } catch {
    fail("Kildelenken må være en gyldig http- eller https-adresse.");
  }
  return candidate;
}

function normalizedStringList(value: unknown, maximumLength = 100): string[] {
  return [...new Set(parseStringList(value).map((item) => text(item, maximumLength)).filter(Boolean))];
}

function registrationTagValues(value: unknown, maximumLength: number, label: string): string[] {
  if (value == null) return [];
  if (!Array.isArray(value)) fail(`${label} har ugyldig format.`);
  return value.map((item) => text(item, maximumLength)).filter(Boolean);
}

async function resolveRegistrationTagAssignments(
  database: D1Database,
  cellarId: string,
  tagIdsValue: unknown,
  tagNamesValue: unknown,
): Promise<RegistrationTagAssignment[]> {
  const tagIds = [...new Set(registrationTagValues(tagIdsValue, 80, "Merkelappene"))];
  const seenNames = new Set<string>();
  const tagNames = registrationTagValues(tagNamesValue, 60, "Nye merkelapper").filter((name) => {
    const normalized = normalizeTagQuery(name);
    if (!normalized || seenNames.has(normalized)) return false;
    seenNames.add(normalized);
    return true;
  });
  if (tagIds.length + tagNames.length > 12) fail("Du kan legge til opptil 12 merkelapper om gangen.");

  const selectedTags = await Promise.all(tagIds.map((tagId) => database
    .prepare("SELECT id, name FROM tags WHERE id = ? AND cellar_id = ? LIMIT 1")
    .bind(tagId, cellarId)
    .first<{ id: string; name: string }>()));
  if (selectedTags.some((tag) => !tag)) {
    fail("En valgt merkelapp finnes ikke lenger i dette vinskapet. Oppdater siden og prøv igjen.", 409);
  }

  const assignments = new Map<string, RegistrationTagAssignment>();
  selectedTags.forEach((tag) => {
    if (tag) assignments.set(tag.id, { ...tag, create: false });
  });
  const matchingTags = await Promise.all(tagNames.map((name) => database
    .prepare("SELECT id, name FROM tags WHERE cellar_id = ? AND name = ? COLLATE NOCASE LIMIT 1")
    .bind(cellarId, name)
    .first<{ id: string; name: string }>()));
  tagNames.forEach((name, index) => {
    const existing = matchingTags[index];
    if (existing) assignments.set(existing.id, { ...existing, create: false });
    else {
      const id = crypto.randomUUID();
      assignments.set(id, { id, name, create: true });
    }
  });
  return [...assignments.values()];
}

function nullableTemperature(value: unknown, label: string): number | null {
  if (value == null || String(value).trim() === "") return null;
  const parsed = typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
  if (!Number.isFinite(parsed) || parsed < -5 || parsed > 35) {
    fail(`${label} må være et tall mellom -5 og 35 °C.`);
  }
  return parsed;
}

function validateTemperatureRange(minC: number | null, maxC: number | null, label: string): void {
  if ((minC == null) !== (maxC == null)) fail(`${label} må ha både minimum og maksimum.`);
  if (minC != null && maxC != null && minC > maxC) fail(`${label} har minimum som er høyere enn maksimum.`);
}

function normalizeEditableBarcode(value: unknown, currentBarcode: string): string {
  const candidate = text(value, 40);
  if (!candidate) return currentBarcode.startsWith("MANUAL-") ? currentBarcode : `MANUAL-${crypto.randomUUID()}`;
  if (candidate === currentBarcode && currentBarcode.startsWith("MANUAL-")) return currentBarcode;
  const normalized = normalizeBarcode(candidate);
  if (!normalized) fail("Strekkoden er ugyldig. Kontroller sifrene og prøv igjen.");
  return normalized;
}

function isAiProductSource(value: string): boolean {
  return AI_PRODUCT_SOURCES.has(value);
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

function normalizedCandidateWineType(value: unknown): string {
  const candidate = text(value, 60).toLowerCase();
  if (/spark|champ|cava|prosecco|musser/.test(candidate)) return "sparkling";
  if (/ros/.test(candidate)) return "rose";
  if (/white|hvit|blanc|bianco/.test(candidate)) return "white";
  if (/dessert|sweet|søt/.test(candidate)) return "dessert";
  if (/fortified|port|sherry|sterk/.test(candidate)) return "fortified";
  if (/red|rød|rouge|rosso/.test(candidate)) return "red";
  return "other";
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
        .prepare(`SELECT id, cellar_id AS cellarId, email, role, status, expires_at AS expiresAt
          FROM invitations WHERE token_hash = ? LIMIT 1`)
        .bind(tokenHash)
        .first<{ id: string; cellarId: string; email: string | null; role: string; status: string; expiresAt: string }>();
      if (!invite || invite.status !== "pending") fail("Invitasjonen er ugyldig eller allerede brukt.", 410);
      if (new Date(invite.expiresAt) <= new Date()) fail("Invitasjonen har utløpt.", 410);
      if (invite.email && invite.email.toLowerCase() !== user.email.toLowerCase()) {
        fail("Invitasjonen er sendt til en annen e-postadresse.", 403);
      }
      await database.batch([
        database.prepare(`INSERT INTO memberships (cellar_id, user_id, role) VALUES (?, ?, ?)
          ON CONFLICT(cellar_id, user_id) DO UPDATE SET role = CASE
            WHEN memberships.role = 'owner' THEN memberships.role ELSE excluded.role END`)
          .bind(invite.cellarId, user.userId, isShareAccessRole(invite.role) ? invite.role : "member"),
        database.prepare(`UPDATE invitations SET status = 'accepted', accepted_by = ?, accepted_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'`).bind(user.userId, invite.id),
      ]);
      return Response.json({ ok: true, cellarId: invite.cellarId });
    }

    const cellarId = required(body.cellarId, "Vinskap", 80);

    if (action === "invite") {
      await requireCellarOwner(database, user.userId, cellarId);
      const email = text(body.email, 180).toLowerCase() || null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Skriv inn en gyldig e-postadresse.");
      const role = isShareAccessRole(body.role) ? body.role : null;
      if (!role) fail("Velg hvilken tilgang personen skal få.");
      const token = invitationToken();
      const tokenHash = await sha256(token);
      const inviteId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await database
        .prepare(`INSERT INTO invitations (id, cellar_id, email, role, token_hash, expires_at, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(inviteId, cellarId, email, role, tokenHash, expiresAt, user.userId)
        .run();
      return Response.json({ ok: true, token, expiresAt }, { status: 201 });
    }

    if (action === "updateMemberRole") {
      await requireCellarOwner(database, user.userId, cellarId);
      const memberId = required(body.memberId, "Medlem", 100);
      const role = isShareAccessRole(body.role) ? body.role : null;
      if (!role) fail("Velg en gyldig tilgang.");
      if (memberId === user.userId) fail("Eierens tilgang kan ikke endres.");
      const result = await database.prepare(`UPDATE memberships SET role = ?
        WHERE cellar_id = ? AND user_id = ?
          AND user_id <> (SELECT created_by FROM cellars WHERE id = ?)`)
        .bind(role, cellarId, memberId, cellarId)
        .run();
      if (Number(result.meta?.changes ?? 0) !== 1) fail("Medlemmet finnes ikke, eller tilgangen kan ikke endres.", 404);
      return Response.json({ ok: true, memberId, role });
    }

    if (action === "removeMember") {
      await requireCellarOwner(database, user.userId, cellarId);
      const memberId = required(body.memberId, "Medlem", 100);
      if (memberId === user.userId) fail("Eieren kan ikke fjernes fra sitt eget vinskap.");
      const result = await database.prepare(`DELETE FROM memberships
        WHERE cellar_id = ? AND user_id = ?
          AND user_id <> (SELECT created_by FROM cellars WHERE id = ?)`)
        .bind(cellarId, memberId, cellarId)
        .run();
      if (Number(result.meta?.changes ?? 0) !== 1) fail("Medlemmet finnes ikke, eller tilgangen kan ikke fjernes.", 404);
      return Response.json({ ok: true, memberId });
    }

    await requireCellarEditor(database, user.userId, cellarId);

    if (action === "updateBottleDetails") {
      const bottleId = required(body.bottleId, "Flaske", 80);
      const purchaseDate = required(body.purchaseDate, "Kjøpsdato", 10);
      const addedDate = required(body.addedDate, "Dato lagt til", 10);
      if (!isValidPurchaseDate(purchaseDate)) fail("Velg en gyldig kjøpsdato.");
      const addedAt = stableMiddayTimestamp(addedDate);
      if (!addedAt) fail("Velg en gyldig dato for når flasken ble lagt til.");
      const purchasePriceOre = parsePurchasePriceOre(body.purchasePrice);
      if (purchasePriceOre === null) {
        fail("Pris må være et positivt beløp med maks 5 siffer og 2 desimaler.");
      }
      const result = await database.prepare(`UPDATE bottles
        SET price_nok_ore = ?, purchase_date = ?, added_at = ?
        WHERE id = ? AND cellar_id = ? AND status IN ('available', 'consumed')`)
        .bind(purchasePriceOre, purchaseDate, addedAt, bottleId, cellarId)
        .run();
      if (Number(result.meta?.changes ?? 0) !== 1) fail("Flasken finnes ikke eller kan ikke oppdateres.", 404);
      return Response.json({ ok: true, bottleId, purchaseDate, priceNokOre: purchasePriceOre, addedAt });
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
      const overviewImageId = text(body.overviewImageId, 80);
      const imageUrl = overviewImageId
        ? await ownedFrontImageUrl(database, overviewImageId, cellarId, user.userId)
        : null;
      let dataSource = ["open_food_facts", "upcitemdb", "local_sample", "openai_label", "openai_cache"].includes(text(body.dataSource, 30))
        ? text(body.dataSource, 30)
        : "manual";
      let sourceUrl = text(body.sourceUrl, 500) || null;
      const vintage = normalizeVintage(text(body.vintage, 20));
      const knownVintageId = text(body.knownVintageId, 80);
      const knownDrinkStart = knownVintageId ? strictMonth(body.drinkStart, "Drikk fra") : null;
      const knownDrinkEnd = knownVintageId ? strictMonth(body.drinkEnd, "Drikk til") : null;
      if (knownVintageId && ((knownDrinkStart && !knownDrinkEnd) || (!knownDrinkStart && knownDrinkEnd) || (knownDrinkStart && knownDrinkEnd && knownDrinkStart > knownDrinkEnd))) {
        fail("Drikkeperioden må ha gyldig start og slutt.");
      }
      const count = Math.max(1, Math.min(99, Number(body.count) || 1));
      const suppliedPurchaseDate = body.purchaseDate == null ? "" : String(body.purchaseDate).trim();
      const purchaseDate = suppliedPurchaseDate || todayInTimeZone();
      if (!isValidPurchaseDate(purchaseDate)) fail("Velg en gyldig kjøpsdato.");
      const purchasePriceOre = parsePurchasePriceOre(body.purchasePrice);
      if (purchasePriceOre === null) {
        fail("Pris må være et positivt beløp med maks 5 siffer og 2 desimaler.");
      }
      const tagAssignments = await resolveRegistrationTagAssignments(
        database,
        cellarId,
        body.tagIds,
        body.newTagNames,
      );
      const identificationRunId = text(body.identificationRunId, 80);
      const identificationCandidateId = text(body.identificationCandidateId, 80);
      let identificationCandidate: Record<string, unknown> | null = null;
      if (identificationRunId || identificationCandidateId) {
        if (!identificationRunId || !identificationCandidateId) fail("Forslaget kunne ikke lagres. Prøv på nytt eller registrer manuelt.");
        const candidateRow = await database.prepare(`SELECT c.payload_json AS payloadJson
          FROM identification_candidates c JOIN identification_runs r ON r.id = c.run_id
          WHERE r.id = ? AND c.candidate_id = ? AND r.cellar_id = ? AND r.requested_by = ?
            AND r.status = 'completed' LIMIT 1`)
          .bind(identificationRunId, identificationCandidateId, cellarId, user.userId)
          .first<{ payloadJson: string }>();
        if (!candidateRow) fail("Forslaget kunne ikke lagres. Prøv på nytt eller registrer manuelt.", 404);
        try {
          identificationCandidate = JSON.parse(candidateRow.payloadJson) as Record<string, unknown>;
        } catch {
          fail("Forslaget kunne ikke lagres. Prøv på nytt eller registrer manuelt.", 409);
        }
        const internetSourceIds = candidateInternetSourceIds(identificationCandidate);
        const candidateSources = await database.prepare(`SELECT source_id AS sourceId, url
          FROM identification_sources WHERE run_id = ? ORDER BY rowid ASC`)
          .bind(identificationRunId)
          .all<{ sourceId: string; url: string }>();
        const relevantSources = (candidateSources.results ?? []).filter((source) => internetSourceIds.has(source.sourceId));
        sourceUrl = relevantSources.find((source) => source.sourceId === VINMONOPOLET_PRIMARY_SOURCE_ID)?.url
          ?? relevantSources[0]?.url
          ?? null;
        dataSource = "openai_label";
      }

      const candidateProductBaseline: Partial<Record<ProductAiManualFieldName, unknown>> = {};
      const candidateProductSubmission: Partial<Record<ProductAiManualFieldName, unknown>> = {};
      const candidateVintageBaseline: Partial<Record<VintageAiManualFieldName, unknown>> = {};
      const candidateVintageSubmission: Partial<Record<VintageAiManualFieldName, unknown>> = {};
      if (identificationCandidate) {
        Object.assign(candidateProductBaseline, {
          name: text(identificationCandidate.name, 160) || null,
          producer: text(identificationCandidate.producer, 120) || null,
          wineType: normalizedCandidateWineType(identificationCandidate.wineType),
          country: text(identificationCandidate.country, 80) || null,
          region: text(identificationCandidate.region, 100) || text(identificationCandidate.appellation, 100) || null,
          grapes: normalizedStringList(identificationCandidate.grapes),
        });
        Object.assign(candidateProductSubmission, { name, producer, wineType, country, region, grapes });
        Object.assign(candidateVintageBaseline, {
          vintage: normalizeVintage(
            Number.isInteger(identificationCandidate.vintageYear) ? Number(identificationCandidate.vintageYear) : null,
          ),
          drinkStart: Number.isInteger(identificationCandidate.drinkFromYear) ? `${identificationCandidate.drinkFromYear}-01` : null,
          drinkEnd: Number.isInteger(identificationCandidate.drinkToYear) ? `${identificationCandidate.drinkToYear}-12` : null,
        });
        Object.assign(candidateVintageSubmission, {
          vintage,
          drinkStart: month(body.drinkStart),
          drinkEnd: month(body.drinkEnd),
        });
      }
      const initialProductAiManualFields = appendChangedAiManualFields({
        existingFields: [],
        allowedFields: PRODUCT_AI_MANUAL_FIELD_NAMES,
        stored: candidateProductBaseline,
        submitted: candidateProductSubmission,
        aiGenerated: Boolean(identificationCandidate),
      });
      const initialVintageAiManualFields = appendChangedAiManualFields({
        existingFields: [],
        allowedFields: VINTAGE_AI_MANUAL_FIELD_NAMES,
        stored: candidateVintageBaseline,
        submitted: candidateVintageSubmission,
        aiGenerated: Boolean(identificationCandidate),
      });

      let product = await database
        .prepare(`SELECT id, barcode, name, producer, wine_type AS wineType, country, region,
          grapes_json AS grapesJson, image_url AS imageUrl, data_source AS dataSource,
          source_url AS sourceUrl, ai_manual_fields_json AS aiManualFieldsJson
          FROM wine_products WHERE cellar_id = ? AND barcode = ? LIMIT 1`)
        .bind(cellarId, barcode)
        .first<ExistingProductRow>();
      let knownSourceVintage: ExistingVintageRow | null = null;
      if (knownVintageId) {
        if (!product) fail("Den valgte vinen finnes ikke lenger.", 409);
        const [sourceVintage, targetVintage] = await Promise.all([
          database.prepare(`SELECT id, drink_start AS drinkStart, drink_end AS drinkEnd,
            drink_source AS drinkSource, drink_confidence AS drinkConfidence,
            drink_explanation AS drinkExplanation, drink_window_manual AS drinkWindowManual,
            food_pairings_json AS foodPairingsJson, serving_style AS servingStyle,
            serving_advice AS servingAdvice, aromas_json AS aromasJson, flavors_json AS flavorsJson,
            tasting_note AS tastingNote, storage_advice AS storageAdvice,
            storage_temperature_min_c AS storageTemperatureMinC,
            storage_temperature_max_c AS storageTemperatureMaxC,
            serving_temperature_min_c AS servingTemperatureMinC,
            serving_temperature_max_c AS servingTemperatureMaxC,
            profile_source AS profileSource, ai_manual_fields_json AS aiManualFieldsJson
            FROM wine_vintages WHERE id = ? AND product_id = ? LIMIT 1`)
            .bind(knownVintageId, product.id)
            .first<ExistingVintageRow>(),
          database.prepare(`SELECT id FROM wine_vintages
            WHERE product_id = ? AND vintage_label = ? LIMIT 1`)
            .bind(product.id, vintage)
            .first<{ id: string }>(),
        ]);
        if (!sourceVintage) fail("Den valgte årgangen finnes ikke lenger.", 409);
        if (targetVintage && targetVintage.id !== knownVintageId) {
          fail("Denne årgangen finnes allerede. Velg den fra listen i stedet.", 409);
        }
        knownSourceVintage = sourceVintage;
      }
      if (!product) {
        const productId = crypto.randomUUID();
        await database.prepare(`INSERT OR IGNORE INTO wine_products
          (id, cellar_id, barcode, name, producer, wine_type, country, region, grapes_json, image_url,
            data_source, source_url, ai_manual_fields_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(
            productId,
            cellarId,
            barcode,
            name,
            producer,
            wineType,
            country,
            region,
            JSON.stringify(grapes),
            imageUrl,
            dataSource,
            sourceUrl,
            JSON.stringify(initialProductAiManualFields),
          )
          .run();
        product = await database
          .prepare(`SELECT id, barcode, name, producer, wine_type AS wineType, country, region,
            grapes_json AS grapesJson, image_url AS imageUrl, data_source AS dataSource,
            source_url AS sourceUrl, ai_manual_fields_json AS aiManualFieldsJson
            FROM wine_products WHERE cellar_id = ? AND barcode = ? LIMIT 1`)
          .bind(cellarId, barcode)
          .first<ExistingProductRow>();
      } else if (!identificationCandidate) {
        const manualFields = parseAiManualFields(product.aiManualFieldsJson, PRODUCT_AI_MANUAL_FIELD_NAMES);
        const incomingIsAi = isAiProductSource(dataSource);
        const nextDataSource = isAiProductSource(product.dataSource)
          ? product.dataSource
          : incomingIsAi ? dataSource : product.dataSource;
        const nextName = incomingIsAi && isFieldManuallyOverridden(manualFields, "name") ? product.name : name;
        const nextProducer = incomingIsAi && isFieldManuallyOverridden(manualFields, "producer") ? product.producer : producer;
        const nextWineType = incomingIsAi && isFieldManuallyOverridden(manualFields, "wineType") ? product.wineType : wineType;
        const nextCountry = incomingIsAi && isFieldManuallyOverridden(manualFields, "country") ? product.country : country;
        const nextRegion = incomingIsAi && isFieldManuallyOverridden(manualFields, "region") ? product.region : region;
        const nextGrapes = incomingIsAi && isFieldManuallyOverridden(manualFields, "grapes") ? safeJsonList(product.grapesJson) : grapes;
        const nextSourceUrl = incomingIsAi && isFieldManuallyOverridden(manualFields, "sourceUrl") ? product.sourceUrl : sourceUrl;
        await database.prepare(`UPDATE wine_products SET name = ?, producer = ?, wine_type = ?, country = ?, region = ?,
          grapes_json = ?, image_url = COALESCE(?, image_url), data_source = ?, source_url = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND cellar_id = ?`)
          .bind(
            nextName,
            nextProducer,
            nextWineType,
            nextCountry,
            nextRegion,
            JSON.stringify(nextGrapes),
            imageUrl,
            nextDataSource,
            nextSourceUrl,
            product.id,
            cellarId,
          )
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
        .prepare(`SELECT id, drink_start AS drinkStart, drink_end AS drinkEnd,
          drink_source AS drinkSource, drink_confidence AS drinkConfidence,
          drink_explanation AS drinkExplanation, drink_window_manual AS drinkWindowManual,
          food_pairings_json AS foodPairingsJson, serving_style AS servingStyle,
          serving_advice AS servingAdvice, aromas_json AS aromasJson, flavors_json AS flavorsJson,
          tasting_note AS tastingNote, storage_advice AS storageAdvice,
          storage_temperature_min_c AS storageTemperatureMinC,
          storage_temperature_max_c AS storageTemperatureMaxC,
          serving_temperature_min_c AS servingTemperatureMinC,
          serving_temperature_max_c AS servingTemperatureMaxC,
          profile_source AS profileSource, ai_manual_fields_json AS aiManualFieldsJson
          FROM wine_vintages WHERE product_id = ? AND vintage_label = ? LIMIT 1`)
        .bind(product.id, vintage)
        .first<ExistingVintageRow>();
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
        const inheritedProfile = knownSourceVintage && !identificationCandidate
          ? cloneKnownVintageProfile(knownSourceVintage)
          : null;
        const inheritedProfileManualFields = inheritedProfile?.aiManualFields ?? initialVintageAiManualFields;
        const vintageId = crypto.randomUUID();
        await database.prepare(`INSERT OR IGNORE INTO wine_vintages
          (id, product_id, vintage_label, drink_start, drink_end, drink_source, drink_confidence, drink_explanation,
            drink_window_manual, food_pairings_json, serving_style, serving_advice, aromas_json, flavors_json, tasting_note,
            storage_advice, storage_temperature_min_c, storage_temperature_max_c,
            serving_temperature_min_c, serving_temperature_max_c, profile_source, ai_manual_fields_json)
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
            inheritedProfile?.foodPairingsJson ?? JSON.stringify(foodPairings),
            inheritedProfile?.servingStyle ?? servingStyle,
            inheritedProfile?.servingAdvice ?? servingAdvice,
            inheritedProfile?.aromasJson ?? JSON.stringify(aromas),
            inheritedProfile?.flavorsJson ?? JSON.stringify(flavors),
            inheritedProfile?.tastingNote ?? tastingNote,
            inheritedProfile?.storageAdvice ?? storageAdvice,
            inheritedProfile?.storageTemperatureMinC ?? storageTemperature?.minC ?? null,
            inheritedProfile?.storageTemperatureMaxC ?? storageTemperature?.maxC ?? null,
            inheritedProfile?.servingTemperatureMinC ?? servingTemperature?.minC ?? null,
            inheritedProfile?.servingTemperatureMaxC ?? servingTemperature?.maxC ?? null,
            inheritedProfile?.profileSource ?? (identificationCandidate ? "openai" : "manual"),
            JSON.stringify(inheritedProfileManualFields),
          )
          .run();
        wineVintage = await database
          .prepare(`SELECT id, drink_start AS drinkStart, drink_end AS drinkEnd,
            drink_source AS drinkSource, drink_confidence AS drinkConfidence,
            drink_explanation AS drinkExplanation, drink_window_manual AS drinkWindowManual,
            food_pairings_json AS foodPairingsJson, serving_style AS servingStyle,
            serving_advice AS servingAdvice, aromas_json AS aromasJson, flavors_json AS flavorsJson,
            tasting_note AS tastingNote, storage_advice AS storageAdvice,
            storage_temperature_min_c AS storageTemperatureMinC,
            storage_temperature_max_c AS storageTemperatureMaxC,
            serving_temperature_min_c AS servingTemperatureMinC,
            serving_temperature_max_c AS servingTemperatureMaxC,
            profile_source AS profileSource, ai_manual_fields_json AS aiManualFieldsJson
            FROM wine_vintages WHERE product_id = ? AND vintage_label = ? LIMIT 1`)
          .bind(product.id, vintage)
          .first<ExistingVintageRow>();
      }
      if (!wineVintage) fail("Årgangen kunne ikke lagres.", 500);
      let knownVintageReviewUpdate: {
        start: string | null;
        end: string | null;
        source: string;
        confidence: string;
        explanation: string;
        manual: number;
        aiManualFieldsJson: string;
      } | null = null;
      if (knownVintageId && wineVintage.id === knownVintageId && (knownDrinkStart !== wineVintage.drinkStart || knownDrinkEnd !== wineVintage.drinkEnd)) {
        const explanation = knownDrinkStart && knownDrinkEnd
          ? "Perioden er satt av et medlem i vinskapet."
          : "Det finnes ikke nok informasjon til å beregne en periode.";
        const existingManualFields = parseAiManualFields(wineVintage.aiManualFieldsJson, VINTAGE_AI_MANUAL_FIELD_NAMES);
        const drinkHasAiOrigin = wineVintage.drinkSource === "external"
          || DRINK_AI_MANUAL_FIELDS.some((field) => existingManualFields.includes(field));
        const aiManualFields = appendChangedAiManualFields({
          existingFields: existingManualFields,
          allowedFields: VINTAGE_AI_MANUAL_FIELD_NAMES,
          stored: {
            drinkStart: wineVintage.drinkStart,
            drinkEnd: wineVintage.drinkEnd,
            drinkExplanation: wineVintage.drinkExplanation,
          },
          submitted: {
            drinkStart: knownDrinkStart,
            drinkEnd: knownDrinkEnd,
            drinkExplanation: explanation,
          },
          aiGenerated: drinkHasAiOrigin,
        });
        knownVintageReviewUpdate = {
          start: knownDrinkStart,
          end: knownDrinkEnd,
          source: knownDrinkStart && knownDrinkEnd ? "manual" : "estimate",
          confidence: knownDrinkStart && knownDrinkEnd ? "high" : "low",
          explanation,
          manual: knownDrinkStart && knownDrinkEnd ? 1 : 0,
          aiManualFieldsJson: JSON.stringify(aiManualFields),
        };
      }
      if (identificationCandidate) {
        const manualFields = parseAiManualFields(wineVintage.aiManualFieldsJson, VINTAGE_AI_MANUAL_FIELD_NAMES);
        const nextFoodPairings = isFieldManuallyOverridden(manualFields, "foodPairings")
          ? normalizeFoodPairings(safeJsonList(wineVintage.foodPairingsJson))
          : foodPairings;
        const nextServingStyle = isFieldManuallyOverridden(manualFields, "servingStyle")
          ? normalizeServingStyle(wineVintage.servingStyle)
          : servingStyle;
        const nextServingAdvice = isFieldManuallyOverridden(manualFields, "servingAdvice") ? wineVintage.servingAdvice : servingAdvice;
        const nextAromas = isFieldManuallyOverridden(manualFields, "aromas") ? safeJsonList(wineVintage.aromasJson) : aromas;
        const nextFlavors = isFieldManuallyOverridden(manualFields, "flavors") ? safeJsonList(wineVintage.flavorsJson) : flavors;
        const nextTastingNote = isFieldManuallyOverridden(manualFields, "tastingNote") ? wineVintage.tastingNote : tastingNote;
        const nextStorageAdvice = isFieldManuallyOverridden(manualFields, "storageAdvice") ? wineVintage.storageAdvice : storageAdvice;
        const nextStorageTemperatureMinC = isFieldManuallyOverridden(manualFields, "storageTemperatureMinC")
          ? wineVintage.storageTemperatureMinC
          : storageTemperature?.minC ?? null;
        const nextStorageTemperatureMaxC = isFieldManuallyOverridden(manualFields, "storageTemperatureMaxC")
          ? wineVintage.storageTemperatureMaxC
          : storageTemperature?.maxC ?? null;
        const nextServingTemperatureMinC = isFieldManuallyOverridden(manualFields, "servingTemperatureMinC")
          ? wineVintage.servingTemperatureMinC
          : servingTemperature?.minC ?? null;
        const nextServingTemperatureMaxC = isFieldManuallyOverridden(manualFields, "servingTemperatureMaxC")
          ? wineVintage.servingTemperatureMaxC
          : servingTemperature?.maxC ?? null;
        const candidateHasProfile = foodPairings.length > 0
          || servingStyle !== "unknown"
          || Boolean(servingAdvice || aromas.length || flavors.length || tastingNote || storageAdvice)
          || storageTemperature != null || servingTemperature != null;
        const nextProfileSource = wineVintage.profileSource === "openai" || candidateHasProfile ? "openai" : wineVintage.profileSource;
        await database.prepare(`UPDATE wine_vintages SET food_pairings_json = ?, serving_style = ?, serving_advice = ?,
          aromas_json = ?, flavors_json = ?, tasting_note = ?, storage_advice = ?,
          storage_temperature_min_c = ?, storage_temperature_max_c = ?, serving_temperature_min_c = ?,
          serving_temperature_max_c = ?, profile_source = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .bind(
            JSON.stringify(nextFoodPairings),
            nextServingStyle,
            nextServingAdvice,
            JSON.stringify(nextAromas),
            JSON.stringify(nextFlavors),
            nextTastingNote,
            nextStorageAdvice,
            nextStorageTemperatureMinC,
            nextStorageTemperatureMaxC,
            nextServingTemperatureMinC,
            nextServingTemperatureMaxC,
            nextProfileSource,
            wineVintage.id,
          )
          .run();
      }

      const persistenceStatements: D1PreparedStatement[] = [];
      if (knownVintageReviewUpdate) {
        persistenceStatements.push(
          database.prepare(`UPDATE wine_vintages SET drink_start = ?, drink_end = ?, drink_source = ?,
            drink_confidence = ?, drink_explanation = ?, drink_window_manual = ?, ai_manual_fields_json = ?,
            updated_at = CURRENT_TIMESTAMP WHERE id = ? AND product_id = ?`)
            .bind(
              knownVintageReviewUpdate.start,
              knownVintageReviewUpdate.end,
              knownVintageReviewUpdate.source,
              knownVintageReviewUpdate.confidence,
              knownVintageReviewUpdate.explanation,
              knownVintageReviewUpdate.manual,
              knownVintageReviewUpdate.aiManualFieldsJson,
              wineVintage.id,
              product.id,
            ),
        );
      }
      tagAssignments.forEach((tag) => {
        if (!tag.create) return;
        persistenceStatements.push(
          database.prepare("INSERT OR IGNORE INTO tags (id, cellar_id, name, color) VALUES (?, ?, ?, 'burgundy')")
            .bind(tag.id, cellarId, tag.name),
        );
      });
      const tagValueRows = tagAssignments
        .map((tag, index) => `('${tag.create ? "name" : "id"}', ?, ${index})`)
        .join(", ");
      for (let index = 0; index < count; index += 1) {
        const bottleId = crypto.randomUUID();
        persistenceStatements.push(
          database.prepare(`INSERT INTO bottles
            (id, cellar_id, vintage_id, added_by, purchase_date, price_nok_ore)
            VALUES (?, ?, ?, ?, ?, ?)`)
            .bind(bottleId, cellarId, wineVintage.id, user.userId, purchaseDate, purchasePriceOre),
        );
        if (tagAssignments.length > 0) {
          persistenceStatements.push(
            database.prepare(`WITH desired(kind, value, ordinal) AS (VALUES ${tagValueRows}),
              resolved AS (
                SELECT desired.ordinal, (
                  SELECT t.id FROM tags t
                  WHERE t.cellar_id = ? AND (
                    (desired.kind = 'id' AND t.id = desired.value)
                    OR (desired.kind = 'name' AND t.name = desired.value COLLATE NOCASE)
                  )
                  ORDER BY t.created_at ASC, t.id ASC
                  LIMIT 1
                ) AS tag_id
                FROM desired
              )
              INSERT OR IGNORE INTO bottle_tags (bottle_id, tag_id)
              SELECT ?, tag_id FROM resolved WHERE tag_id IS NOT NULL ORDER BY ordinal`)
              .bind(
                ...tagAssignments.map((tag) => tag.create ? tag.name : tag.id),
                cellarId,
                bottleId,
              ),
          );
        }
      }
      await database.batch(persistenceStatements);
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
      const bottleId = required(body.bottleId, "Flaske", 80);
      const consumptionId = crypto.randomUUID();
      const results = await database.batch([
        database.prepare(`INSERT INTO consumptions (id, cellar_id, bottle_id, user_id)
          SELECT ?, cellar_id, id, ? FROM bottles
          WHERE id = ? AND cellar_id = ? AND vintage_id = ? AND status = 'available'`)
          .bind(consumptionId, user.userId, bottleId, cellarId, vintageId),
        database.prepare(`UPDATE bottles SET status = 'consumed', consumed_by = ?, consumed_at = CURRENT_TIMESTAMP, consumption_id = ?
          WHERE id = ? AND cellar_id = ? AND vintage_id = ? AND status = 'available'`)
          .bind(user.userId, consumptionId, bottleId, cellarId, vintageId),
      ]);
      if (Number(results[0].meta?.changes ?? 0) !== 1 || Number(results[1].meta?.changes ?? 0) !== 1) {
        fail("Den valgte flasken er ikke lenger tilgjengelig. Velg en annen flaske.", 409);
      }
      return Response.json({ ok: true, consumptionId, bottleId });
    }

    if (action === "removeBottle") {
      const vintageId = required(body.vintageId, "Årgang", 80);
      const bottleId = required(body.bottleId, "Flaske", 80);
      const removalReason = text(body.reason, 30);
      if (!REMOVAL_REASONS.has(removalReason)) {
        fail("Velg hvorfor flasken fjernes.");
      }

      const bottle = await database
        .prepare(`SELECT id FROM bottles
          WHERE id = ? AND cellar_id = ? AND vintage_id = ? AND status = 'available' LIMIT 1`)
        .bind(bottleId, cellarId, vintageId)
        .first<{ id: string }>();
      if (!bottle) {
        fail("Den valgte flasken er ikke lenger tilgjengelig. Velg en annen flaske.", 409);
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
      const bottleId = required(body.bottleId, "Flaske", 80);
      const name = required(body.name, "Navn", 60);
      const bottle = await database.prepare(`SELECT 1 AS found FROM bottles
        WHERE id = ? AND cellar_id = ? AND status = 'available' LIMIT 1`).bind(bottleId, cellarId).first();
      if (!bottle) fail("Flasken finnes ikke eller er ikke lenger tilgjengelig.", 404);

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
      await database.prepare("INSERT OR IGNORE INTO bottle_tags (bottle_id, tag_id) VALUES (?, ?)")
        .bind(bottleId, tag.id).run();
      return Response.json({ ok: true, bottleId, tagId: tag.id, created }, { status: created ? 201 : 200 });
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
        database.prepare(`INSERT OR IGNORE INTO bottle_tags (bottle_id, tag_id)
          SELECT bt.bottle_id, ? FROM bottle_tags bt
          JOIN bottles b ON b.id = bt.bottle_id
          WHERE bt.tag_id = ? AND b.cellar_id = ?`).bind(targetTagId, sourceTagId, cellarId),
        database.prepare(`DELETE FROM bottle_tags WHERE tag_id = ? AND bottle_id IN (
          SELECT id FROM bottles WHERE cellar_id = ?
        )`).bind(sourceTagId, cellarId),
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
      const bottleId = required(body.bottleId, "Flaske", 80);
      const [tag, bottle] = await Promise.all([
        database.prepare("SELECT 1 AS found FROM tags WHERE id = ? AND cellar_id = ?").bind(tagId, cellarId).first(),
        database.prepare(`SELECT 1 AS found FROM bottles
          WHERE id = ? AND cellar_id = ? AND status = 'available' LIMIT 1`).bind(bottleId, cellarId).first(),
      ]);
      if (!tag || !bottle) fail("Flasken eller merkelappen finnes ikke.", 404);
      const assigned = await database.prepare("SELECT 1 AS found FROM bottle_tags WHERE bottle_id = ? AND tag_id = ?")
        .bind(bottleId, tagId).first();
      if (assigned) {
        await database.prepare("DELETE FROM bottle_tags WHERE bottle_id = ? AND tag_id = ?").bind(bottleId, tagId).run();
      } else {
        await database.prepare("INSERT INTO bottle_tags (bottle_id, tag_id) VALUES (?, ?)").bind(bottleId, tagId).run();
      }
      return Response.json({ ok: true, bottleId, assigned: !assigned });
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
      const wine = await database.prepare(`SELECT
        p.id AS productId, p.barcode, p.name, p.producer, p.wine_type AS wineType,
        p.country, p.region, p.grapes_json AS grapesJson, p.data_source AS dataSource,
        p.source_url AS sourceUrl, p.ai_manual_fields_json AS productAiManualFieldsJson,
        v.vintage_label AS vintage, v.drink_start AS drinkStart, v.drink_end AS drinkEnd,
        v.drink_source AS drinkSource, v.drink_confidence AS drinkConfidence,
        v.drink_explanation AS drinkExplanation, v.drink_window_manual AS drinkWindowManual,
        v.food_pairings_json AS foodPairingsJson, v.serving_style AS servingStyle,
        v.serving_advice AS servingAdvice, v.aromas_json AS aromasJson,
        v.flavors_json AS flavorsJson, v.tasting_note AS tastingNote,
        v.storage_advice AS storageAdvice,
        v.storage_temperature_min_c AS storageTemperatureMinC,
        v.storage_temperature_max_c AS storageTemperatureMaxC,
        v.serving_temperature_min_c AS servingTemperatureMinC,
        v.serving_temperature_max_c AS servingTemperatureMaxC,
        v.profile_source AS profileSource, v.ai_manual_fields_json AS vintageAiManualFieldsJson
        FROM wine_vintages v
        JOIN wine_products p ON p.id = v.product_id
        WHERE v.id = ? AND p.cellar_id = ? LIMIT 1`)
        .bind(vintageId, cellarId)
        .first<WineUpdateRow>();
      if (!wine) fail("Vinen finnes ikke.", 404);

      const name = has(body, "name") ? required(body.name, "Navn", 160) : wine.name;
      const producer = has(body, "producer") ? text(body.producer, 120) || null : wine.producer;
      const barcode = has(body, "barcode") ? normalizeEditableBarcode(body.barcode, wine.barcode) : wine.barcode;
      const wineType = has(body, "wineType") ? strictWineType(body.wineType) : wine.wineType;
      const country = has(body, "country") ? text(body.country, 80) || null : wine.country;
      const region = has(body, "region") ? text(body.region, 100) || null : wine.region;
      const grapes = has(body, "grapes") ? normalizedStringList(body.grapes) : safeJsonList(wine.grapesJson);
      const sourceUrl = has(body, "sourceUrl") ? optionalHttpUrl(body.sourceUrl) : wine.sourceUrl;

      let vintage = wine.vintage;
      if (has(body, "vintage")) {
        try {
          vintage = normalizeVintage(text(body.vintage, 20));
        } catch (error) {
          fail(error instanceof Error ? error.message : "Årgangen er ugyldig.");
        }
      }

      const start = has(body, "drinkStart") ? strictMonth(body.drinkStart, "Drikk fra") : wine.drinkStart;
      const end = has(body, "drinkEnd") ? strictMonth(body.drinkEnd, "Drikk til") : wine.drinkEnd;
      if ((start && !end) || (!start && end) || (start && end && start > end)) {
        fail("Drikkeperioden må ha gyldig start og slutt.");
      }
      const drinkWindowChanged = start !== wine.drinkStart || end !== wine.drinkEnd;
      const drinkExplanation = has(body, "drinkExplanation")
        ? text(body.drinkExplanation, 1200) || null
        : drinkWindowChanged
          ? start && end
            ? "Perioden er satt av et medlem i vinskapet."
            : "Det finnes ikke nok informasjon til å beregne en periode."
          : wine.drinkExplanation;
      const drinkSource = drinkWindowChanged ? start && end ? "manual" : "estimate" : wine.drinkSource;
      const drinkConfidence = drinkWindowChanged ? start && end ? "high" : "low" : wine.drinkConfidence;
      const drinkWindowManual = drinkWindowChanged ? start && end ? 1 : 0 : Number(wine.drinkWindowManual ?? 0);

      let foodPairings = normalizeFoodPairings(safeJsonList(wine.foodPairingsJson));
      if (has(body, "foodPairings")) {
        if (!Array.isArray(body.foodPairings)) fail("Matforslag må sendes som en liste.");
        foodPairings = normalizeFoodPairings(body.foodPairings);
      }
      const servingStyle = has(body, "servingStyle") ? strictServingStyle(body.servingStyle) : normalizeServingStyle(wine.servingStyle);
      const servingAdvice = has(body, "servingAdvice") ? text(body.servingAdvice, 500) || null : wine.servingAdvice;
      const aromas = has(body, "aromas") ? normalizedStringList(body.aromas) : safeJsonList(wine.aromasJson);
      const flavors = has(body, "flavors") ? normalizedStringList(body.flavors) : safeJsonList(wine.flavorsJson);
      const tastingNote = has(body, "tastingNote") ? text(body.tastingNote, 1200) || null : wine.tastingNote;
      const storageAdvice = has(body, "storageAdvice") ? text(body.storageAdvice, 500) || null : wine.storageAdvice;
      const storageTemperatureMinC = has(body, "storageTemperatureMinC")
        ? nullableTemperature(body.storageTemperatureMinC, "Minimum for oppbevaring")
        : wine.storageTemperatureMinC;
      const storageTemperatureMaxC = has(body, "storageTemperatureMaxC")
        ? nullableTemperature(body.storageTemperatureMaxC, "Maksimum for oppbevaring")
        : wine.storageTemperatureMaxC;
      const servingTemperatureMinC = has(body, "servingTemperatureMinC")
        ? nullableTemperature(body.servingTemperatureMinC, "Minimum drikketemperatur")
        : wine.servingTemperatureMinC;
      const servingTemperatureMaxC = has(body, "servingTemperatureMaxC")
        ? nullableTemperature(body.servingTemperatureMaxC, "Maksimum drikketemperatur")
        : wine.servingTemperatureMaxC;
      if (has(body, "storageTemperatureMinC") || has(body, "storageTemperatureMaxC")) {
        validateTemperatureRange(storageTemperatureMinC, storageTemperatureMaxC, "Oppbevaringstemperaturen");
      }
      if (has(body, "servingTemperatureMinC") || has(body, "servingTemperatureMaxC")) {
        validateTemperatureRange(servingTemperatureMinC, servingTemperatureMaxC, "Drikketemperaturen");
      }

      const [barcodeCollision, vintageCollision] = await Promise.all([
        barcode === wine.barcode ? null : database.prepare(`SELECT id FROM wine_products
          WHERE cellar_id = ? AND barcode = ? AND id <> ? LIMIT 1`)
          .bind(cellarId, barcode, wine.productId).first<{ id: string }>(),
        vintage === wine.vintage ? null : database.prepare(`SELECT id FROM wine_vintages
          WHERE product_id = ? AND vintage_label = ? AND id <> ? LIMIT 1`)
          .bind(wine.productId, vintage, vintageId).first<{ id: string }>(),
      ]);
      if (barcodeCollision) fail("En annen vin i vinskapet bruker allerede denne strekkoden.", 409);
      if (vintageCollision) fail("Denne årgangen finnes allerede for vinen.", 409);

      const storedProductFields: Partial<Record<ProductAiManualFieldName, unknown>> = {
        name: wine.name,
        producer: wine.producer,
        barcode: wine.barcode,
        wineType: wine.wineType,
        country: wine.country,
        region: wine.region,
        grapes: safeJsonList(wine.grapesJson),
        sourceUrl: wine.sourceUrl,
      };
      const submittedProductFields: Partial<Record<ProductAiManualFieldName, unknown>> = {};
      if (has(body, "name")) submittedProductFields.name = name;
      if (has(body, "producer")) submittedProductFields.producer = producer;
      if (has(body, "barcode")) submittedProductFields.barcode = barcode;
      if (has(body, "wineType")) submittedProductFields.wineType = wineType;
      if (has(body, "country")) submittedProductFields.country = country;
      if (has(body, "region")) submittedProductFields.region = region;
      if (has(body, "grapes")) submittedProductFields.grapes = grapes;
      if (has(body, "sourceUrl")) submittedProductFields.sourceUrl = sourceUrl;
      const productAiManualFields = appendChangedAiManualFields({
        existingFields: parseAiManualFields(wine.productAiManualFieldsJson, PRODUCT_AI_MANUAL_FIELD_NAMES),
        allowedFields: PRODUCT_AI_MANUAL_FIELD_NAMES,
        stored: storedProductFields,
        submitted: submittedProductFields,
        aiGenerated: isAiProductSource(wine.dataSource),
      });

      const storedVintageFields: Partial<Record<VintageAiManualFieldName, unknown>> = {
        vintage: wine.vintage,
        drinkStart: wine.drinkStart,
        drinkEnd: wine.drinkEnd,
        drinkExplanation: wine.drinkExplanation,
        foodPairings: normalizeFoodPairings(safeJsonList(wine.foodPairingsJson)),
        servingStyle: normalizeServingStyle(wine.servingStyle),
        servingAdvice: wine.servingAdvice,
        aromas: safeJsonList(wine.aromasJson),
        flavors: safeJsonList(wine.flavorsJson),
        tastingNote: wine.tastingNote,
        storageAdvice: wine.storageAdvice,
        storageTemperatureMinC: wine.storageTemperatureMinC,
        storageTemperatureMaxC: wine.storageTemperatureMaxC,
        servingTemperatureMinC: wine.servingTemperatureMinC,
        servingTemperatureMaxC: wine.servingTemperatureMaxC,
      };
      const vintageIdentitySubmission: Partial<Record<VintageAiManualFieldName, unknown>> = {};
      const drinkSubmission: Partial<Record<VintageAiManualFieldName, unknown>> = {};
      const profileSubmission: Partial<Record<VintageAiManualFieldName, unknown>> = {};
      if (has(body, "vintage")) vintageIdentitySubmission.vintage = vintage;
      if (has(body, "drinkStart")) drinkSubmission.drinkStart = start;
      if (has(body, "drinkEnd")) drinkSubmission.drinkEnd = end;
      if (has(body, "drinkExplanation")) drinkSubmission.drinkExplanation = drinkExplanation;
      if (has(body, "foodPairings")) profileSubmission.foodPairings = foodPairings;
      if (has(body, "servingStyle")) profileSubmission.servingStyle = servingStyle;
      if (has(body, "servingAdvice")) profileSubmission.servingAdvice = servingAdvice;
      if (has(body, "aromas")) profileSubmission.aromas = aromas;
      if (has(body, "flavors")) profileSubmission.flavors = flavors;
      if (has(body, "tastingNote")) profileSubmission.tastingNote = tastingNote;
      if (has(body, "storageAdvice")) profileSubmission.storageAdvice = storageAdvice;
      if (has(body, "storageTemperatureMinC")) profileSubmission.storageTemperatureMinC = storageTemperatureMinC;
      if (has(body, "storageTemperatureMaxC")) profileSubmission.storageTemperatureMaxC = storageTemperatureMaxC;
      if (has(body, "servingTemperatureMinC")) profileSubmission.servingTemperatureMinC = servingTemperatureMinC;
      if (has(body, "servingTemperatureMaxC")) profileSubmission.servingTemperatureMaxC = servingTemperatureMaxC;

      let vintageAiManualFields = parseAiManualFields(wine.vintageAiManualFieldsJson, VINTAGE_AI_MANUAL_FIELD_NAMES);
      vintageAiManualFields = appendChangedAiManualFields({
        existingFields: vintageAiManualFields,
        allowedFields: VINTAGE_AI_MANUAL_FIELD_NAMES,
        stored: storedVintageFields,
        submitted: vintageIdentitySubmission,
        aiGenerated: isAiProductSource(wine.dataSource),
      });
      const drinkHasAiOrigin = wine.drinkSource === "external"
        || DRINK_AI_MANUAL_FIELDS.some((field) => vintageAiManualFields.includes(field));
      vintageAiManualFields = appendChangedAiManualFields({
        existingFields: vintageAiManualFields,
        allowedFields: VINTAGE_AI_MANUAL_FIELD_NAMES,
        stored: storedVintageFields,
        submitted: drinkSubmission,
        aiGenerated: drinkHasAiOrigin,
      });
      vintageAiManualFields = appendChangedAiManualFields({
        existingFields: vintageAiManualFields,
        allowedFields: VINTAGE_AI_MANUAL_FIELD_NAMES,
        stored: storedVintageFields,
        submitted: profileSubmission,
        aiGenerated: wine.profileSource === "openai" || PROFILE_AI_MANUAL_FIELDS.some((field) => vintageAiManualFields.includes(field)),
      });

      await database.batch([
        database.prepare(`UPDATE wine_products SET barcode = ?, name = ?, producer = ?, wine_type = ?,
          country = ?, region = ?, grapes_json = ?, source_url = ?, ai_manual_fields_json = ?,
          updated_at = CURRENT_TIMESTAMP WHERE id = ? AND cellar_id = ?`)
          .bind(
            barcode,
            name,
            producer,
            wineType,
            country,
            region,
            JSON.stringify(grapes),
            sourceUrl,
            JSON.stringify(productAiManualFields),
            wine.productId,
            cellarId,
          ),
        database.prepare(`UPDATE wine_vintages SET vintage_label = ?, drink_start = ?, drink_end = ?,
          drink_source = ?, drink_confidence = ?, drink_explanation = ?, drink_window_manual = ?,
          food_pairings_json = ?, serving_style = ?, serving_advice = ?, aromas_json = ?,
          flavors_json = ?, tasting_note = ?, storage_advice = ?, storage_temperature_min_c = ?,
          storage_temperature_max_c = ?, serving_temperature_min_c = ?, serving_temperature_max_c = ?,
          ai_manual_fields_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
          .bind(
            vintage,
            start,
            end,
            drinkSource,
            drinkConfidence,
            drinkExplanation,
            drinkWindowManual,
            JSON.stringify(foodPairings),
            servingStyle,
            servingAdvice,
            JSON.stringify(aromas),
            JSON.stringify(flavors),
            tastingNote,
            storageAdvice,
            storageTemperatureMinC,
            storageTemperatureMaxC,
            servingTemperatureMinC,
            servingTemperatureMaxC,
            JSON.stringify(vintageAiManualFields),
            vintageId,
          ),
      ]);
      return Response.json({
        ok: true,
        vintageId,
        barcode: barcode.startsWith("MANUAL-") ? null : barcode,
        vintage,
        productAiManualFields,
        vintageAiManualFields,
      });
    }

    fail("Ukjent handling.", 404);
  } catch (error) {
    return jsonError(error);
  }
}
