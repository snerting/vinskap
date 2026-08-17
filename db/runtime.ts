import { env } from "cloudflare:workers";
import { purgeQueuedLabelImages } from "@/lib/storage-cleanup";

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS storage_cleanup_queue (
    r2_key TEXT PRIMARY KEY NOT NULL,
    queued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS cellars (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS memberships (
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (cellar_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS invitations (
    id TEXT PRIMARY KEY NOT NULL,
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    email TEXT,
    role TEXT NOT NULL DEFAULT 'member',
    token_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending',
    expires_at TEXT NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id),
    accepted_by TEXT REFERENCES users(id),
    accepted_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS wine_products (
    id TEXT PRIMARY KEY NOT NULL,
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    barcode TEXT NOT NULL,
    name TEXT NOT NULL,
    producer TEXT,
    wine_type TEXT NOT NULL DEFAULT 'red',
    country TEXT,
    region TEXT,
    grapes_json TEXT NOT NULL DEFAULT '[]',
    image_url TEXT,
    data_source TEXT NOT NULL DEFAULT 'manual',
    source_url TEXT,
    ai_manual_fields_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS wine_vintages (
    id TEXT PRIMARY KEY NOT NULL,
    product_id TEXT NOT NULL REFERENCES wine_products(id) ON DELETE CASCADE,
    vintage_label TEXT NOT NULL,
    drink_start TEXT,
    drink_end TEXT,
    drink_source TEXT NOT NULL DEFAULT 'estimate',
    drink_confidence TEXT NOT NULL DEFAULT 'low',
    drink_explanation TEXT,
    drink_window_manual INTEGER NOT NULL DEFAULT 0,
    food_pairings_json TEXT NOT NULL DEFAULT '[]',
    serving_style TEXT NOT NULL DEFAULT 'unknown',
    serving_advice TEXT,
    aromas_json TEXT NOT NULL DEFAULT '[]',
    flavors_json TEXT NOT NULL DEFAULT '[]',
    tasting_note TEXT,
    storage_advice TEXT,
    storage_temperature_min_c REAL,
    storage_temperature_max_c REAL,
    serving_temperature_min_c REAL,
    serving_temperature_max_c REAL,
    profile_source TEXT NOT NULL DEFAULT 'manual',
    ai_manual_fields_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS bottles (
    id TEXT PRIMARY KEY NOT NULL,
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    vintage_id TEXT NOT NULL REFERENCES wine_vintages(id),
    status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'consumed', 'removed')),
    added_by TEXT NOT NULL REFERENCES users(id),
    added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    purchase_date TEXT NOT NULL DEFAULT CURRENT_DATE CHECK(date(purchase_date) = purchase_date),
    price_nok_ore INTEGER NOT NULL DEFAULT 0 CHECK(typeof(price_nok_ore) = 'integer' AND price_nok_ore BETWEEN 0 AND 9999999),
    consumed_by TEXT REFERENCES users(id),
    consumed_at TEXT,
    consumption_id TEXT,
    removed_by TEXT REFERENCES users(id),
    removed_at TEXT,
    removal_reason TEXT CHECK(removal_reason IS NULL OR removal_reason IN ('given_away', 'broken', 'other')),
    CHECK(
      (status = 'removed' AND removed_by IS NOT NULL AND removed_at IS NOT NULL AND removal_reason IS NOT NULL)
      OR (status <> 'removed' AND removed_by IS NULL AND removed_at IS NULL AND removal_reason IS NULL)
    )
  )`,
  `CREATE TABLE IF NOT EXISTS consumptions (
    id TEXT PRIMARY KEY NOT NULL,
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    bottle_id TEXT NOT NULL UNIQUE REFERENCES bottles(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    consumed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    rating INTEGER CHECK(rating IS NULL OR rating BETWEEN 1 AND 5),
    note TEXT,
    food_tags_json TEXT NOT NULL DEFAULT '[]',
    occasion_tags_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY NOT NULL,
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'burgundy',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS wine_tags (
    vintage_id TEXT NOT NULL REFERENCES wine_vintages(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (vintage_id, tag_id)
  )`,
  `CREATE TABLE IF NOT EXISTS bottle_tags (
    bottle_id TEXT NOT NULL REFERENCES bottles(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (bottle_id, tag_id)
  )`,
  `CREATE TABLE IF NOT EXISTS product_lookup_cache (
    barcode TEXT PRIMARY KEY NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_enrichment_attempt_at TEXT,
    ai_enrichment_json TEXT,
    cache_version INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS product_lookup_feedback (
    barcode TEXT NOT NULL REFERENCES product_lookup_cache(barcode) ON DELETE CASCADE,
    cache_version INTEGER NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    verdict TEXT NOT NULL CHECK(verdict IN ('correct', 'incorrect')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (barcode, cache_version, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS identification_runs (
    id TEXT PRIMARY KEY NOT NULL,
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    requested_by TEXT NOT NULL REFERENCES users(id),
    barcode TEXT NOT NULL,
    image_set_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    model TEXT,
    fallback_model TEXT,
    used_fallback INTEGER NOT NULL DEFAULT 0,
    prompt_version TEXT NOT NULL,
    schema_version TEXT NOT NULL,
    response_json TEXT,
    error_code TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS label_images (
    id TEXT PRIMARY KEY NOT NULL,
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    uploaded_by TEXT NOT NULL REFERENCES users(id),
    analysis_run_id TEXT REFERENCES identification_runs(id) ON DELETE SET NULL,
    barcode TEXT NOT NULL,
    r2_key TEXT NOT NULL UNIQUE,
    label_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    mime_type TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS identification_candidates (
    id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES identification_runs(id) ON DELETE CASCADE,
    candidate_id TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    producer TEXT,
    name TEXT,
    vintage_year INTEGER,
    confidence TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS identification_sources (
    id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES identification_runs(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    publisher TEXT,
    retrieved_at TEXT NOT NULL,
    source_type TEXT NOT NULL,
    supports_fields_json TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS identification_confirmations (
    id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES identification_runs(id) ON DELETE CASCADE,
    candidate_id TEXT NOT NULL,
    cellar_id TEXT NOT NULL REFERENCES cellars(id) ON DELETE CASCADE,
    confirmed_by TEXT NOT NULL REFERENCES users(id),
    product_id TEXT NOT NULL REFERENCES wine_products(id),
    vintage_id TEXT NOT NULL REFERENCES wine_vintages(id),
    confirmed_payload_json TEXT NOT NULL,
    was_edited INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_memberships_user_id ON memberships(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_invitations_cellar_status ON invitations(cellar_id, status)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wine_products_cellar_barcode ON wine_products(cellar_id, barcode)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_wine_vintages_product_vintage ON wine_vintages(product_id, vintage_label)`,
  `CREATE INDEX IF NOT EXISTS idx_wine_vintages_drink_end ON wine_vintages(drink_end)`,
  `CREATE INDEX IF NOT EXISTS idx_bottles_cellar_status_vintage ON bottles(cellar_id, status, vintage_id)`,
  `CREATE INDEX IF NOT EXISTS idx_consumptions_cellar_date ON consumptions(cellar_id, consumed_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_cellar_name ON tags(cellar_id, name COLLATE NOCASE)`,
  `CREATE INDEX IF NOT EXISTS idx_bottle_tags_tag_id ON bottle_tags(tag_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_identification_runs_dedupe ON identification_runs(cellar_id, barcode, image_set_hash, prompt_version, schema_version)`,
  `CREATE INDEX IF NOT EXISTS idx_identification_runs_cellar_barcode_status ON identification_runs(cellar_id, barcode, status)`,
  `CREATE INDEX IF NOT EXISTS idx_identification_runs_status_expires ON identification_runs(status, expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_identification_runs_cellar_created ON identification_runs(cellar_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_label_images_cellar_barcode_created ON label_images(cellar_id, barcode, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_label_images_run ON label_images(analysis_run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_label_images_cellar_hash ON label_images(cellar_id, sha256)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_identification_candidates_run_candidate ON identification_candidates(run_id, candidate_id)`,
  `CREATE INDEX IF NOT EXISTS idx_identification_candidates_run_ordinal ON identification_candidates(run_id, ordinal)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_identification_sources_run_source ON identification_sources(run_id, source_id)`,
  `CREATE INDEX IF NOT EXISTS idx_identification_sources_run ON identification_sources(run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_identification_confirmations_cellar_created ON identification_confirmations(cellar_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_identification_confirmations_run ON identification_confirmations(run_id)`,
  `CREATE INDEX IF NOT EXISTS idx_product_lookup_feedback_tally ON product_lookup_feedback(barcode, cache_version, verdict)`,
];

const BACKFILL_LEGACY_BOTTLE_TAGS = `INSERT OR IGNORE INTO bottle_tags (bottle_id, tag_id)
  SELECT b.id, wt.tag_id
  FROM bottles b
  JOIN wine_tags wt ON wt.vintage_id = b.vintage_id`;

let schemaPromise: Promise<void> | null = null;

const VINTAGE_PROFILE_COLUMNS = [
  ["food_pairings_json", "ALTER TABLE wine_vintages ADD COLUMN food_pairings_json TEXT NOT NULL DEFAULT '[]'"],
  ["serving_style", "ALTER TABLE wine_vintages ADD COLUMN serving_style TEXT NOT NULL DEFAULT 'unknown'"],
  ["serving_advice", "ALTER TABLE wine_vintages ADD COLUMN serving_advice TEXT"],
  ["aromas_json", "ALTER TABLE wine_vintages ADD COLUMN aromas_json TEXT NOT NULL DEFAULT '[]'"],
  ["flavors_json", "ALTER TABLE wine_vintages ADD COLUMN flavors_json TEXT NOT NULL DEFAULT '[]'"],
  ["tasting_note", "ALTER TABLE wine_vintages ADD COLUMN tasting_note TEXT"],
  ["storage_advice", "ALTER TABLE wine_vintages ADD COLUMN storage_advice TEXT"],
  ["storage_temperature_min_c", "ALTER TABLE wine_vintages ADD COLUMN storage_temperature_min_c REAL"],
  ["storage_temperature_max_c", "ALTER TABLE wine_vintages ADD COLUMN storage_temperature_max_c REAL"],
  ["serving_temperature_min_c", "ALTER TABLE wine_vintages ADD COLUMN serving_temperature_min_c REAL"],
  ["serving_temperature_max_c", "ALTER TABLE wine_vintages ADD COLUMN serving_temperature_max_c REAL"],
  ["profile_source", "ALTER TABLE wine_vintages ADD COLUMN profile_source TEXT NOT NULL DEFAULT 'manual'"],
  ["ai_manual_fields_json", "ALTER TABLE wine_vintages ADD COLUMN ai_manual_fields_json TEXT NOT NULL DEFAULT '[]'"],
] as const;

const WINE_PRODUCT_COLUMNS = [
  ["ai_manual_fields_json", "ALTER TABLE wine_products ADD COLUMN ai_manual_fields_json TEXT NOT NULL DEFAULT '[]'"],
] as const;

const PRODUCT_LOOKUP_CACHE_COLUMNS = [
  ["last_enrichment_attempt_at", "ALTER TABLE product_lookup_cache ADD COLUMN last_enrichment_attempt_at TEXT"],
  ["ai_enrichment_json", "ALTER TABLE product_lookup_cache ADD COLUMN ai_enrichment_json TEXT"],
  ["cache_version", "ALTER TABLE product_lookup_cache ADD COLUMN cache_version INTEGER NOT NULL DEFAULT 1"],
] as const;

const INVITATION_COLUMNS = [
  ["role", "ALTER TABLE invitations ADD COLUMN role TEXT NOT NULL DEFAULT 'member'"],
] as const;

async function ensureVintageProfileColumns(database: D1Database): Promise<void> {
  const result = await database.prepare("PRAGMA table_info(wine_vintages)").all<{ name: string }>();
  const existing = new Set((result.results ?? []).map((column) => column.name));
  const missing = VINTAGE_PROFILE_COLUMNS.filter(([name]) => !existing.has(name));
  if (missing.length) {
    await database.batch(missing.map(([, statement]) => database.prepare(statement)));
  }
}

async function ensureWineProductColumns(database: D1Database): Promise<void> {
  const result = await database.prepare("PRAGMA table_info(wine_products)").all<{ name: string }>();
  const existing = new Set((result.results ?? []).map((column) => column.name));
  const missing = WINE_PRODUCT_COLUMNS.filter(([name]) => !existing.has(name));
  if (missing.length) {
    await database.batch(missing.map(([, statement]) => database.prepare(statement)));
  }
}

async function ensureProductLookupCacheColumns(database: D1Database): Promise<void> {
  const result = await database.prepare("PRAGMA table_info(product_lookup_cache)").all<{ name: string }>();
  const existing = new Set((result.results ?? []).map((column) => column.name));
  const missing = PRODUCT_LOOKUP_CACHE_COLUMNS.filter(([name]) => !existing.has(name));
  if (missing.length) {
    await database.batch(missing.map(([, statement]) => database.prepare(statement)));
  }
}

async function ensureInvitationColumns(database: D1Database): Promise<void> {
  const result = await database.prepare("PRAGMA table_info(invitations)").all<{ name: string }>();
  const existing = new Set((result.results ?? []).map((column) => column.name));
  const missing = INVITATION_COLUMNS.filter(([name]) => !existing.has(name));
  if (missing.length) {
    await database.batch(missing.map(([, statement]) => database.prepare(statement)));
  }
}

export function getD1(): D1Database {
  if (!env.DB) throw new Error("Databasebindingen DB er ikke tilgjengelig.");
  return env.DB;
}

export function getLabelBucket(): R2Bucket {
  if (!env.LABEL_IMAGES) throw new Error("Bildelagringen er ikke tilgjengelig.");
  return env.LABEL_IMAGES;
}

export async function ensureSchema(): Promise<D1Database> {
  const database = getD1();
  schemaPromise ??= (async () => {
    const bottleTagsAlreadyExisted = Boolean(await database.prepare(
      "SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'bottle_tags' LIMIT 1",
    ).first());
    const schemaStatements = bottleTagsAlreadyExisted
      ? SCHEMA_STATEMENTS
      : [...SCHEMA_STATEMENTS, BACKFILL_LEGACY_BOTTLE_TAGS];
    await database.batch(schemaStatements.map((statement) => database.prepare(statement)));
    await ensureWineProductColumns(database);
    await ensureVintageProfileColumns(database);
    await ensureProductLookupCacheColumns(database);
    await ensureInvitationColumns(database);
    await database.prepare("PRAGMA optimize").run();
    await purgeQueuedLabelImages(database, getLabelBucket).catch(() => undefined);
  })().catch((error) => {
    schemaPromise = null;
    throw error;
  });
  await schemaPromise;
  return database;
}

export async function seedDemoCellar(database: D1Database, userId: string): Promise<void> {
  const cellarId = "demo-cellar";
  const vintageProfiles = [
    ["demo-vintage-1", '["poultry","game","vegetables","cheese"]', "with_or_without_food", "Elegant og frisk nok alene, men særlig god til fugl, sopp og milde viltretter.", '["kirsebær","bringebær","fiol","skogbunn"]', '["røde bær","mildt krydder","jordlige toner"]', "Lett til middels fyldig med frisk syre, fine tanniner og en nyansert, rødfruktig avslutning."],
    ["demo-vintage-2", '["fish","shellfish","vegetables","spicy_food"]', "with_or_without_food", "Frisk og aromatisk både alene og til sjømat, grønnsaker eller lett krydret mat.", '["lime","grønt eple","hvit fersken","blomster"]', '["sitrus","steinfrukt","mineralitet"]', "Slank og livlig med tydelig syre, moden frukt og en ren, mineralsk avslutning."],
    ["demo-vintage-3", '["fish","shellfish","cheese"]', "without_food", "Et godt aperitiffvalg som også passer til lette sjømatretter og milde oster.", '["grønt eple","sitrus","hvite blomster","brioche"]', '["eple","sitron","lett brødpreg"]', "Frisk musserende vin med fine bobler, sprø frukt og et forsiktig kremet preg."],
    ["demo-vintage-4", '["red_meat","pork","game","cheese"]', "with_food", "Struktur og utviklede toner kommer best til sin rett med smakfulle kjøttretter eller fast ost.", '["mørke kirsebær","plomme","vanilje","tobakk"]', '["modne mørke bær","krydder","eik","lær"]', "Fyldig og avrundet med moden frukt, integrerte tanniner og en lang, krydret avslutning."],
  ] as const;
  const profileStatements = () => vintageProfiles.map((profile) => database.prepare(`UPDATE wine_vintages
    SET food_pairings_json = ?, serving_style = ?, serving_advice = ?, aromas_json = ?, flavors_json = ?, tasting_note = ?
    WHERE id = ?`).bind(profile[1], profile[2], profile[3], profile[4], profile[5], profile[6], profile[0]));
  const screwCapTagStatements = () => [
    database.prepare("INSERT OR IGNORE INTO tags (id, cellar_id, name, color) VALUES ('demo-tag-3', ?, 'Skrukork', 'burgundy')").bind(cellarId),
    database.prepare(`INSERT OR IGNORE INTO bottle_tags (bottle_id, tag_id)
      SELECT b.id, t.id
      FROM bottles b
      JOIN tags t ON t.cellar_id = b.cellar_id
      WHERE b.id IN ('demo-bottle-2-1', 'demo-bottle-2-2')
        AND b.cellar_id = ?
        AND t.name = 'Skrukork' COLLATE NOCASE`).bind(cellarId),
  ];
  const exists = await database
    .prepare("SELECT 1 AS found FROM memberships WHERE user_id = ? LIMIT 1")
    .bind(userId)
    .first();
  if (exists) {
    await database.batch([
      database.prepare("UPDATE wine_products SET barcode = '7090057530011' WHERE id = 'demo-product-1'"),
      database.prepare("UPDATE wine_products SET barcode = '7090057530028' WHERE id = 'demo-product-2'"),
      database.prepare("UPDATE wine_products SET barcode = '7090057530035' WHERE id = 'demo-product-3'"),
      database.prepare("UPDATE wine_products SET barcode = '7090057530042' WHERE id = 'demo-product-4'"),
      ...profileStatements(),
      ...screwCapTagStatements(),
    ]);
    return;
  }

  const products = [
    ["demo-product-1", "7090057530011", "Fjellro Pinot Noir", "Fjellro Vin", "red", "Frankrike", "Bourgogne", '["Pinot Noir"]'],
    ["demo-product-2", "7090057530028", "Solhelling Riesling", "Weingut Sonnenhang", "white", "Tyskland", "Mosel", '["Riesling"]'],
    ["demo-product-3", "7090057530035", "Kystbris Crémant", "Maison de la Côte", "sparkling", "Frankrike", "Loire", '["Chenin Blanc","Chardonnay"]'],
    ["demo-product-4", "7090057530042", "Casa Luna Tempranillo", "Bodega Casa Luna", "red", "Spania", "Rioja", '["Tempranillo"]'],
  ] as const;
  const vintages = [
    ["demo-vintage-1", "demo-product-1", "2020", "2024-01", "2027-12", "medium", "Pinot Noir fra Bourgogne gir et moderat lagringsestimat."],
    ["demo-vintage-2", "demo-product-2", "2021", "2023-01", "2028-12", "medium", "Riesling fra Mosel kan ofte utvikle seg fint over flere år."],
    ["demo-vintage-3", "demo-product-3", "NV", null, null, "low", "NV uten tappedato gir for lite grunnlag for et estimat."],
    ["demo-vintage-4", "demo-product-4", "2017", "2021-01", "2025-12", "medium", "Rioja og Tempranillo gir et forsiktig, lengre estimat."],
  ] as const;

  const statements: D1PreparedStatement[] = [
    database.prepare("INSERT OR IGNORE INTO cellars (id, name, created_by) VALUES (?, ?, ?)").bind(cellarId, "Hjemme hos Berg", userId),
    database.prepare("INSERT OR IGNORE INTO memberships (cellar_id, user_id, role) VALUES (?, ?, 'owner')").bind(cellarId, userId),
  ];

  for (const product of products) {
    statements.push(
      database.prepare(`INSERT OR IGNORE INTO wine_products
        (id, cellar_id, barcode, name, producer, wine_type, country, region, grapes_json, data_source)
        VALUES (?, 'demo-cellar', ?, ?, ?, ?, ?, ?, ?, 'local_sample')`).bind(...product),
    );
  }
  for (const vintage of vintages) {
    statements.push(
      database.prepare(`INSERT OR IGNORE INTO wine_vintages
        (id, product_id, vintage_label, drink_start, drink_end, drink_source, drink_confidence, drink_explanation)
        VALUES (?, ?, ?, ?, ?, 'estimate', ?, ?)`).bind(...vintage),
    );
  }
  statements.push(...profileStatements());

  const bottleCounts = [3, 2, 1, 1];
  bottleCounts.forEach((count, vintageIndex) => {
    for (let index = 0; index < count; index += 1) {
      statements.push(
        database.prepare("INSERT OR IGNORE INTO bottles (id, cellar_id, vintage_id, added_by, added_at) VALUES (?, ?, ?, ?, datetime('now', ?))")
          .bind(`demo-bottle-${vintageIndex + 1}-${index + 1}`, cellarId, `demo-vintage-${vintageIndex + 1}`, userId, `-${vintageIndex * 2 + index + 1} days`),
      );
    }
  });

  statements.push(
    database.prepare("INSERT OR IGNORE INTO tags (id, cellar_id, name, color) VALUES ('demo-tag-1', ?, 'Må kjøpes igjen', 'sage')").bind(cellarId),
    database.prepare("INSERT OR IGNORE INTO tags (id, cellar_id, name, color) VALUES ('demo-tag-2', ?, 'God til hvit fisk', 'gold')").bind(cellarId),
    database.prepare(`INSERT OR IGNORE INTO bottle_tags (bottle_id, tag_id)
      SELECT id, 'demo-tag-2' FROM bottles
      WHERE id IN ('demo-bottle-2-1', 'demo-bottle-2-2')`),
    database.prepare(`INSERT OR IGNORE INTO bottle_tags (bottle_id, tag_id)
      SELECT id, 'demo-tag-1' FROM bottles
      WHERE id IN ('demo-bottle-1-1', 'demo-bottle-1-2', 'demo-bottle-1-3')`),
    ...screwCapTagStatements(),
  );

  await database.batch(statements);
}
