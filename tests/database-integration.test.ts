import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import initSqlJs from "sql.js";
import { ACCOUNTING_ACTIVITY_SQL, normalizeAccountingActivityQueryRows } from "../lib/accounting-activity-query";
import { buildAccountingActivities } from "../lib/wine-accounting";
import {
  CONFIRMED_WINE_SOURCES_SQL,
  groupConfirmedWineSources,
  type ConfirmedWineSourceRow,
} from "../lib/wine-sources";

async function applyMigration(db: { run(sql: string): unknown }, name: string): Promise<void> {
  const migrationDirectory = new URL("../drizzle/", import.meta.url);
  const migration = await readFile(new URL(name, migrationDirectory), "utf8");
  for (const statement of migration.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) db.run(statement);
}

async function database(lastMigration?: string) {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run("PRAGMA foreign_keys = ON");
  const migrationDirectory = new URL("../drizzle/", import.meta.url);
  const migrationFiles = (await readdir(migrationDirectory)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of migrationFiles) {
    if (lastMigration && name > lastMigration) break;
    await applyMigration(db, name);
  }
  return db;
}

test("production reset migration preserves users and clears all wine, cellar, analysis, and cache data", async () => {
  const db = await database("0006_lyrical_fenris.sql");
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','jan@example.no','Jan')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','Jans vinskap','u1')");
  db.run("INSERT INTO memberships (cellar_id,user_id,role) VALUES ('c1','u1','owner')");
  db.run(`INSERT INTO invitations (id,cellar_id,token_hash,expires_at,created_by)
    VALUES ('invite1','c1','hash','2026-12-31','u1')`);
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','7090057530011','Testvin')");
  db.run("INSERT INTO wine_vintages (id,product_id,vintage_label) VALUES ('v1','p1','2022')");
  db.run("INSERT INTO bottles (id,cellar_id,vintage_id,added_by) VALUES ('b1','c1','v1','u1')");
  db.run("INSERT INTO consumptions (id,cellar_id,bottle_id,user_id) VALUES ('consume1','c1','b1','u1')");
  db.run("INSERT INTO tags (id,cellar_id,name) VALUES ('tag1','c1','Test')");
  db.run("INSERT INTO wine_tags (vintage_id,tag_id) VALUES ('v1','tag1')");
  db.run(`INSERT INTO product_lookup_cache (barcode,provider,status,payload_json,expires_at)
    VALUES ('7090057530011','test','found','{}','2026-12-31')`);
  db.run(`INSERT INTO product_lookup_feedback (barcode,cache_version,user_id,verdict)
    VALUES ('7090057530011',1,'u1','correct')`);
  db.run(`INSERT INTO identification_runs
    (id,cellar_id,requested_by,barcode,image_set_hash,prompt_version,schema_version,expires_at)
    VALUES ('run1','c1','u1','7090057530011','images','prompt','schema','2026-12-31')`);
  db.run(`INSERT INTO identification_candidates
    (id,run_id,candidate_id,ordinal,confidence,payload_json)
    VALUES ('candidate-row','run1','candidate1',0,'high','{}')`);
  db.run(`INSERT INTO identification_sources
    (id,run_id,source_id,url,title,retrieved_at,source_type)
    VALUES ('source-row','run1','source1','https://example.com','Kilde','2026-08-09','web')`);
  db.run(`INSERT INTO label_images
    (id,cellar_id,uploaded_by,analysis_run_id,barcode,r2_key,label_type,size_bytes,mime_type,sha256)
    VALUES ('image1','c1','u1','run1','7090057530011','c1/labels/front.jpg','front',100,'image/jpeg','hash')`);
  db.run(`INSERT INTO identification_confirmations
    (id,run_id,candidate_id,cellar_id,confirmed_by,product_id,vintage_id,confirmed_payload_json)
    VALUES ('confirmation1','run1','candidate1','c1','u1','p1','v1','{}')`);

  await applyMigration(db, "0007_clear-production-test-data.sql");

  assert.equal(db.exec("SELECT COUNT(*) FROM users")[0].values[0][0], 1);
  const clearedTables = [
    "cellars", "memberships", "invitations", "wine_products", "wine_vintages", "bottles",
    "consumptions", "tags", "wine_tags", "product_lookup_cache", "product_lookup_feedback",
    "identification_runs", "label_images", "identification_candidates", "identification_sources",
    "identification_confirmations",
  ];
  for (const table of clearedTables) {
    assert.equal(db.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0], 0, `${table} should be empty`);
  }
  assert.deepEqual(db.exec("SELECT r2_key FROM storage_cleanup_queue")[0].values, [["c1/labels/front.jpg"]]);
  db.close();
});

test("same barcode supports multiple vintages without cross-cellar leakage", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1'),('c2','B sitt','u2')");
  db.run("INSERT INTO memberships (cellar_id,user_id) VALUES ('c1','u1'),('c2','u2')");
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','7090057530011','Vin A'),('p2','c2','7090057530011','Vin B')");
  db.run("INSERT INTO wine_vintages (id,product_id,vintage_label) VALUES ('v19','p1','2019'),('v21','p1','2021'),('v20','p2','2020')");
  const vintages = db.exec("SELECT vintage_label FROM wine_vintages WHERE product_id='p1' ORDER BY vintage_label")[0].values.flat();
  assert.deepEqual(vintages, ["2019", "2021"]);
  const hidden = db.exec("SELECT p.name FROM wine_products p JOIN memberships m ON m.cellar_id=p.cellar_id WHERE m.user_id='u1'")[0].values.flat();
  assert.deepEqual(hidden, ["Vin A"]);
  db.close();
});

test("invitation access survives migration and can be set to view-only", async () => {
  const db = await database("0011_light_maverick.sql");
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1')");
  db.run(`INSERT INTO invitations (id,cellar_id,email,token_hash,expires_at,created_by)
    VALUES ('legacy','c1','legacy@example.no','legacy-hash','2099-01-01','u1')`);

  await applyMigration(db, "0012_slow_frog_thor.sql");

  assert.deepEqual(db.exec("SELECT id,role FROM invitations")[0].values, [["legacy", "member"]]);
  db.run(`INSERT INTO invitations (id,cellar_id,email,role,token_hash,expires_at,created_by)
    VALUES ('viewer','c1','viewer@example.no','viewer','viewer-hash','2099-01-01','u1')`);
  assert.deepEqual(db.exec("SELECT id,role FROM invitations ORDER BY id")[0].values, [
    ["legacy", "member"],
    ["viewer", "viewer"],
  ]);
  db.close();
});

test("legacy vintage tags migrate once and bottles with the same barcode can diverge", async () => {
  const db = await database("0010_magenta_black_cat.sql");
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1')");
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','7090057530011','Vin A')");
  db.run("INSERT INTO wine_vintages (id,product_id,vintage_label) VALUES ('v1','p1','2022')");
  db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,added_by,added_at) VALUES
    ('b-source','c1','v1','u1','2026-08-01 10:00:00'),
    ('b-sibling','c1','v1','u1','2026-08-02 10:00:00')`);
  db.run("INSERT INTO tags (id,cellar_id,name) VALUES ('tag-a','c1','Hylle A'),('tag-b','c1','Kjeller')");
  db.run("INSERT INTO wine_tags (vintage_id,tag_id) VALUES ('v1','tag-a'),('v1','tag-b')");

  await applyMigration(db, "0011_light_maverick.sql");

  assert.deepEqual(db.exec(`SELECT bottle_id,tag_id FROM bottle_tags
    ORDER BY bottle_id,tag_id`)[0].values, [
    ["b-sibling", "tag-a"], ["b-sibling", "tag-b"],
    ["b-source", "tag-a"], ["b-source", "tag-b"],
  ]);

  db.run("DELETE FROM bottle_tags WHERE bottle_id='b-sibling' AND tag_id='tag-b'");
  db.run("INSERT INTO bottles (id,cellar_id,vintage_id,added_by,added_at) VALUES ('b-new','c1','v1','u1','2026-08-03 10:00:00')");
  db.run("INSERT INTO bottle_tags (bottle_id,tag_id) VALUES ('b-new','tag-a')");

  assert.deepEqual(db.exec(`SELECT bottle_id,GROUP_CONCAT(tag_id, ',') FROM (
      SELECT bottle_id,tag_id FROM bottle_tags ORDER BY bottle_id,tag_id
    ) GROUP BY bottle_id ORDER BY bottle_id`)[0].values, [
    ["b-new", "tag-a"],
    ["b-sibling", "tag-a"],
    ["b-source", "tag-a,tag-b"],
  ]);
  assert.ok(db.exec("PRAGMA index_list('bottle_tags')")[0].values.some((row) => row[1] === "idx_bottle_tags_tag_id"));

  db.run("DELETE FROM bottles WHERE id='b-sibling'");
  assert.equal(db.exec("SELECT COUNT(*) FROM bottle_tags WHERE bottle_id='b-sibling'")[0].values[0][0], 0);
  db.close();
});

test("confirmed wine sources include every cited source without cross-cellar leakage", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1'),('c2','B sitt','u2')");
  db.run(`INSERT INTO wine_products (id,cellar_id,barcode,name)
    VALUES ('p1','c1','7090057530011','Vin A'),('p2','c2','7090057530028','Vin B')`);
  db.run(`INSERT INTO wine_vintages (id,product_id,vintage_label)
    VALUES ('v1','p1','2022'),('v2','p2','2023')`);
  db.run(`INSERT INTO identification_runs
    (id,cellar_id,requested_by,barcode,image_set_hash,prompt_version,schema_version,expires_at)
    VALUES ('run1','c1','u1','7090057530011','images-1','prompt','schema','9999-12-31'),
           ('run2','c2','u2','7090057530028','images-2','prompt','schema','9999-12-31')`);
  db.run(`INSERT INTO identification_candidates
    (id,run_id,candidate_id,ordinal,confidence,payload_json)
    VALUES ('candidate-row-1','run1','candidate-1',0,'high',
      '{"fieldClaims":[{"field":"name","origin":"external","sourceIds":["source-1","source-2"]},{"field":"name","origin":"label","sourceIds":["source-label"]}]}'),
      ('candidate-row-2','run2','candidate-2',0,'high',
      '{"fieldClaims":[{"field":"name","origin":"external","sourceIds":["source-other"]}]}')`);
  db.run(`INSERT INTO identification_sources
    (id,run_id,source_id,url,title,retrieved_at,source_type)
    VALUES ('source-row-1','run1','source-1','https://producer.example/wine','Faktaark','2026-08-10','web'),
      ('source-row-2','run1','source-2','https://review.example/wine','Omtale','2026-08-10','web'),
      ('source-row-label','run1','source-label','https://labels.example/private-image','Etikettbilde','2026-08-10','other'),
      ('source-row-unused','run1','source-unused','https://unused.example/wine','Ikke sitert','2026-08-10','web'),
      ('source-row-other','run2','source-other','https://hidden.example/wine','Skjult','2026-08-10','web')`);
  db.run(`INSERT INTO identification_confirmations
    (id,run_id,candidate_id,cellar_id,confirmed_by,product_id,vintage_id,confirmed_payload_json)
    VALUES ('confirmation-1','run1','candidate-1','c1','u1','p1','v1','{}'),
      ('confirmation-2','run2','candidate-2','c2','u2','p2','v2','{}')`);

  const statement = db.prepare(CONFIRMED_WINE_SOURCES_SQL);
  statement.bind(["c1", "c1"]);
  const rows: ConfirmedWineSourceRow[] = [];
  while (statement.step()) rows.push(statement.getAsObject() as ConfirmedWineSourceRow);
  statement.free();

  const grouped = groupConfirmedWineSources(rows);
  assert.deepEqual(grouped.get("v1")?.map((source) => [source.title, source.url]), [
    ["Faktaark", "https://producer.example/wine"],
    ["Omtale", "https://review.example/wine"],
  ]);
  assert.equal(grouped.has("v2"), false);
  db.close();
});

test("wine vintages persist searchable food pairings, sensory profiles and temperature advice", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1')");
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','7090057530011','Vin A')");
  db.run(`INSERT INTO wine_vintages
    (id,product_id,vintage_label,food_pairings_json,serving_style,serving_advice,aromas_json,flavors_json,tasting_note,
      storage_advice,storage_temperature_min_c,storage_temperature_max_c,serving_temperature_min_c,serving_temperature_max_c,profile_source)
    VALUES ('v1','p1','2022','["red_meat","cheese"]','with_food','Best til mat','["kirsebær"]','["mørke bær"]','Fyldig og krydret',
      'Mørkt og rolig',10,12,14,16,'openai')`);

  const row = db.exec(`SELECT food_pairings_json, serving_style, serving_advice, aromas_json, flavors_json, tasting_note,
      storage_advice,storage_temperature_min_c,storage_temperature_max_c,serving_temperature_min_c,serving_temperature_max_c,profile_source
    FROM wine_vintages WHERE id = 'v1'`)[0].values[0];
  assert.deepEqual(row, ['["red_meat","cheese"]', "with_food", "Best til mat", '["kirsebær"]', '["mørke bær"]', "Fyldig og krydret", "Mørkt og rolig", 10, 12, 14, 16, "openai"]);
  db.close();
});

test("wine products and vintages persist field-level AI manual overrides", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1')");
  db.run(`INSERT INTO wine_products
    (id,cellar_id,barcode,name,data_source,ai_manual_fields_json)
    VALUES ('p1','c1','7090057530011','Vin A','openai_label','["name","grapes"]')`);
  db.run(`INSERT INTO wine_vintages
    (id,product_id,vintage_label,profile_source,ai_manual_fields_json)
    VALUES ('v1','p1','2022','openai','["vintage","tastingNote"]')`);

  assert.deepEqual(db.exec(`SELECT p.data_source,p.ai_manual_fields_json,
    v.profile_source,v.ai_manual_fields_json
    FROM wine_products p JOIN wine_vintages v ON v.product_id=p.id WHERE v.id='v1'`)[0].values[0], [
    "openai_label",
    '["name","grapes"]',
    "openai",
    '["vintage","tastingNote"]',
  ]);
  db.close();
});

test("screw-cap migration converts positive values to labels and removes the column", async () => {
  const db = await database("0008_sturdy_misty_knight.sql");
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1'),('c2','B sitt','u2')");
  db.run(`INSERT INTO wine_products (id,cellar_id,barcode,name)
    VALUES ('p1','c1','7090057530011','Vin A'),('p2','c2','7090057530028','Vin B')`);
  db.run(`INSERT INTO wine_vintages (id,product_id,vintage_label,screw_cap)
    VALUES ('v-yes-existing','p1','2023',1),('v-no','p1','2022',0),('v-unknown','p1','2021',NULL),('v-yes-new','p2','2020',1)`);
  db.run("INSERT INTO tags (id,cellar_id,name) VALUES ('existing-screw-cap','c1','Skrukork')");

  await applyMigration(db, "0009_fearless_mordo.sql");

  const columns = db.exec("PRAGMA table_info(wine_vintages)")[0].values.map((row) => row[1]);
  assert.equal(columns.includes("screw_cap"), false);
  assert.deepEqual(
    db.exec(`SELECT p.cellar_id, v.id, t.name
      FROM wine_tags wt
      JOIN wine_vintages v ON v.id = wt.vintage_id
      JOIN wine_products p ON p.id = v.product_id
      JOIN tags t ON t.id = wt.tag_id
      ORDER BY p.cellar_id`)[0].values,
    [["c1", "v-yes-existing", "Skrukork"], ["c2", "v-yes-new", "Skrukork"]],
  );
  assert.deepEqual(db.exec("SELECT cellar_id, COUNT(*) FROM tags GROUP BY cellar_id ORDER BY cellar_id")[0].values, [["c1", 1], ["c2", 1]]);
  db.close();
});

test("a user can own one cellar and be a member of another", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1'),('c2','B sitt','u2')");
  db.run("INSERT INTO memberships (cellar_id,user_id,role) VALUES ('c1','u1','owner'),('c2','u2','owner'),('c1','u2','member')");

  const accessible = db.exec(`SELECT c.id, c.name, owner_user.display_name AS owner_name,
    CASE WHEN c.created_by = 'u2' THEN 'owner' ELSE m.role END AS access
    FROM memberships m JOIN cellars c ON c.id = m.cellar_id
    JOIN users owner_user ON owner_user.id = c.created_by
    WHERE m.user_id = 'u2' ORDER BY c.id`)[0].values;

  assert.deepEqual(accessible, [
    ["c1", "A sitt", "A", "member"],
    ["c2", "B sitt", "B", "owner"],
  ]);
  db.close();
});

test("conditional drink operation consumes exactly the selected bottle and rejects stale or mismatched selections", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1'),('c2','B sitt','u2')");
  db.run("INSERT INTO memberships (cellar_id,user_id) VALUES ('c1','u1'),('c2','u2')");
  db.run(`INSERT INTO wine_products (id,cellar_id,barcode,name)
    VALUES ('p1','c1','7090057530011','Vin A'),
           ('p2','c1','7090057530012','Vin B'),
           ('p3','c2','7090057530013','Vin C')`);
  db.run(`INSERT INTO wine_vintages (id,product_id,vintage_label)
    VALUES ('v1','p1','2020'),('v2','p2','2021'),('v3','p3','2022')`);
  db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,added_by,added_at)
    VALUES ('b-old','c1','v1','u1','2026-08-01 10:00:00'),
           ('b-selected','c1','v1','u1','2026-08-02 10:00:00'),
           ('b-other-vintage','c1','v2','u1','2026-08-03 10:00:00'),
           ('b-other-cellar','c2','v3','u2','2026-08-04 10:00:00')`);

  const consume = (consumptionId: string, bottleId: string, cellarId: string, vintageId: string) => {
    db.run("BEGIN");
    db.run(`INSERT INTO consumptions (id,cellar_id,bottle_id,user_id)
      SELECT ?,cellar_id,id,? FROM bottles
      WHERE id=? AND cellar_id=? AND vintage_id=? AND status='available'`,
    [consumptionId, "u1", bottleId, cellarId, vintageId]);
    const inserted = db.getRowsModified();
    db.run(`UPDATE bottles SET status='consumed',consumed_by=?,consumed_at=CURRENT_TIMESTAMP,consumption_id=?
      WHERE id=? AND cellar_id=? AND vintage_id=? AND status='available'`,
    ["u1", consumptionId, bottleId, cellarId, vintageId]);
    const updated = db.getRowsModified();
    db.run("COMMIT");
    return { inserted, updated };
  };

  assert.deepEqual(consume("wrong-vintage", "b-selected", "c1", "v2"), { inserted: 0, updated: 0 });
  assert.deepEqual(consume("wrong-cellar", "b-selected", "c2", "v1"), { inserted: 0, updated: 0 });
  assert.equal(db.exec("SELECT COUNT(*) FROM consumptions")[0].values[0][0], 0);

  assert.deepEqual(consume("x1", "b-selected", "c1", "v1"), { inserted: 1, updated: 1 });
  assert.deepEqual(consume("x2", "b-selected", "c1", "v1"), { inserted: 0, updated: 0 });

  assert.deepEqual(db.exec("SELECT id,status,consumption_id FROM bottles ORDER BY id")[0].values, [
    ["b-old", "available", null],
    ["b-other-cellar", "available", null],
    ["b-other-vintage", "available", null],
    ["b-selected", "consumed", "x1"],
  ]);
  assert.deepEqual(db.exec("SELECT id,cellar_id,bottle_id,user_id FROM consumptions")[0].values, [
    ["x1", "c1", "b-selected", "u1"],
  ]);
  db.close();
});

test("removing a bottle changes the oldest available bottle without creating consumption history", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1'),('c2','B sitt','u2')");
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','7090057530011','Vin A'),('p2','c2','7090057530011','Vin B')");
  db.run("INSERT INTO wine_vintages (id,product_id,vintage_label) VALUES ('v1','p1','2020'),('v2','p2','2020')");
  db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,added_by,added_at)
    VALUES ('b-new','c1','v1','u1','2026-08-02 10:00:00'),
           ('b-old','c1','v1','u1','2026-08-01 10:00:00'),
           ('b-other-cellar','c2','v2','u2','2026-07-01 10:00:00')`);

  const selected = db.exec(`SELECT id FROM bottles
    WHERE cellar_id='c1' AND vintage_id='v1' AND status='available'
    ORDER BY added_at ASC, id ASC LIMIT 1`)[0].values[0][0];
  assert.equal(selected, "b-old");

  db.run(`UPDATE bottles
    SET status='removed',removed_by='u1',removed_at=CURRENT_TIMESTAMP,removal_reason='given_away'
    WHERE id=? AND cellar_id='c1' AND status='available'`, [selected]);
  assert.equal(db.getRowsModified(), 1);

  const removed = db.exec(`SELECT status,removed_by,removal_reason,removed_at IS NOT NULL
    FROM bottles WHERE id='b-old'`)[0].values[0];
  assert.deepEqual(removed, ["removed", "u1", "given_away", 1]);
  const untouched = db.exec("SELECT id,status FROM bottles WHERE id IN ('b-new','b-other-cellar') ORDER BY id")[0].values;
  assert.deepEqual(untouched, [["b-new", "available"], ["b-other-cellar", "available"]]);
  assert.equal(db.exec("SELECT COUNT(*) FROM consumptions")[0].values[0][0], 0);

  db.run(`UPDATE bottles SET status='removed',removed_by='u1',removed_at=CURRENT_TIMESTAMP,removal_reason='other'
    WHERE id='b-old' AND cellar_id='c1' AND status='available'`);
  assert.equal(db.getRowsModified(), 0);
  assert.throws(() => db.run(`UPDATE bottles SET removal_reason='sold' WHERE id='b-old'`), /CHECK constraint failed/i);
  assert.throws(() => db.run(`UPDATE bottles SET status='removed' WHERE id='b-new'`), /CHECK constraint failed/i);
  assert.throws(() => db.run(`UPDATE bottles SET removed_by='u1' WHERE id='b-new'`), /CHECK constraint failed/i);
  db.close();
});

test("bottles persist purchase date and exact NOK price per bottle", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1')");
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','7090057530011','Vin A')");
  db.run("INSERT INTO wine_vintages (id,product_id,vintage_label) VALUES ('v1','p1','2020')");
  db.run("INSERT INTO bottles (id,cellar_id,vintage_id,added_by) VALUES ('b-default','c1','v1','u1')");
  db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,added_by,purchase_date,price_nok_ore)
    VALUES ('b-paid','c1','v1','u1','2026-08-07',9999999)`);

  const defaults = db.exec("SELECT purchase_date,price_nok_ore,typeof(price_nok_ore) FROM bottles WHERE id='b-default'")[0].values[0];
  assert.match(String(defaults[0]), /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(defaults.slice(1), [0, "integer"]);
  const paid = db.exec("SELECT purchase_date,price_nok_ore FROM bottles WHERE id='b-paid'")[0].values[0];
  assert.deepEqual(paid, ["2026-08-07", 9_999_999]);

  assert.throws(() => db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,added_by,purchase_date)
    VALUES ('bad-date','c1','v1','u1','2026-02-30')`), /CHECK constraint failed/i);
  assert.throws(() => db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,added_by,price_nok_ore)
    VALUES ('bad-negative','c1','v1','u1',-1)`), /CHECK constraint failed/i);
  assert.throws(() => db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,added_by,price_nok_ore)
    VALUES ('bad-large','c1','v1','u1',10000000)`), /CHECK constraint failed/i);
  assert.throws(() => db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,added_by,price_nok_ore)
    VALUES ('bad-real','c1','v1','u1',12.5)`), /CHECK constraint failed/i);
  db.close();
});

test("available bottle details stay scoped to the selected cellar", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','Ada'),('u2','b@example.no','Bjørn')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','Ada sitt','u1'),('c2','Bjørn sitt','u2')");
  db.run("INSERT INTO memberships (cellar_id,user_id) VALUES ('c1','u1'),('c1','u2'),('c2','u2')");
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','11111111','Vin A'),('p2','c2','22222222','Vin B')");
  db.run("INSERT INTO wine_vintages (id,product_id,vintage_label) VALUES ('v1','p1','2020'),('v2','p2','2021')");
  db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,status,added_by,added_at,purchase_date,price_nok_ore)
    VALUES ('b-old','c1','v1','available','u1','2026-08-01 10:00:00','2026-07-01',29990),
           ('b-new','c1','v1','available','u2','2026-08-03 10:00:00','2026-08-02',34990),
           ('b-consumed','c1','v1','consumed','u1','2026-08-04 10:00:00','2026-08-04',39990),
           ('b-other-cellar','c2','v2','available','u2','2026-08-05 10:00:00','2026-08-05',49990),
           ('b-mismatched-vintage','c1','v2','available','u1','2026-08-06 10:00:00','2026-08-06',59990)`);

  const rows = db.exec(`SELECT
      b.id AS bottleId, b.vintage_id AS vintageId, b.purchase_date AS purchaseDate,
      b.price_nok_ore AS priceNokOre, b.added_at AS addedAt,
      u.display_name AS addedBy
    FROM bottles b
    JOIN wine_vintages v ON v.id = b.vintage_id
    JOIN wine_products p ON p.id = v.product_id
    JOIN users u ON u.id = b.added_by
    WHERE b.cellar_id = 'c1' AND p.cellar_id = 'c1' AND b.status = 'available'
    ORDER BY b.vintage_id ASC, b.purchase_date DESC, b.added_at DESC, b.id DESC`)[0].values;

  assert.deepEqual(rows, [
    ["b-new", "v1", "2026-08-02", 34990, "2026-08-03 10:00:00", "Bjørn"],
    ["b-old", "v1", "2026-07-01", 29990, "2026-08-01 10:00:00", "Ada"],
  ]);

  db.run(`UPDATE bottles SET price_nok_ore = 42550, purchase_date = '2026-06-15',
    added_at = '2026-06-16T12:00:00.000Z'
    WHERE id = 'b-new' AND cellar_id = 'c1' AND status IN ('available', 'consumed')`);
  assert.deepEqual(db.exec(`SELECT id, price_nok_ore, purchase_date, added_at FROM bottles
    WHERE id IN ('b-new', 'b-old', 'b-other-cellar') ORDER BY id`)[0].values, [
    ["b-new", 42550, "2026-06-15", "2026-06-16T12:00:00.000Z"],
    ["b-old", 29990, "2026-07-01", "2026-08-01 10:00:00"],
    ["b-other-cellar", 49990, "2026-08-05", "2026-08-05 10:00:00"],
  ]);
  db.close();
});

test("wine accounting totals and monthly values use purchase and consumption dates", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','Ada'),('u2','b@example.no','Bjørn')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','Ada sitt','u1'),('c2','Bjørn sitt','u2')");
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','11111111','Vin A'),('p2','c2','22222222','Vin B')");
  db.run("INSERT INTO wine_vintages (id,product_id,vintage_label) VALUES ('v1','p1','2020'),('v2','p2','2021')");
  db.run(`INSERT INTO bottles
    (id,cellar_id,vintage_id,status,added_by,added_at,purchase_date,price_nok_ore,consumed_by,consumed_at,consumption_id,removed_by,removed_at,removal_reason)
    VALUES
      ('available-priced','c1','v1','available','u1','2026-08-01','2026-06-10',30000,NULL,NULL,NULL,NULL,NULL,NULL),
      ('available-unpriced','c1','v1','available','u1','2026-08-01','2026-07-10',0,NULL,NULL,NULL,NULL,NULL,NULL),
      ('consumed','c1','v1','consumed','u1','2026-05-01','2026-05-01',25000,'u1','2026-08-01','consume-1',NULL,NULL,NULL),
      ('consumed-unpriced','c1','v1','consumed','u1','2026-05-01','2026-05-15',0,'u1','2026-08-01','consume-2',NULL,NULL,NULL),
      ('removed','c1','v1','removed','u1','2026-04-01','2026-04-01',15000,NULL,NULL,NULL,'u1','2026-07-12','given_away'),
      ('other-cellar','c2','v2','available','u2','2026-08-01','2026-08-01',90000,NULL,NULL,NULL,NULL,NULL,NULL)`);
  db.run(`INSERT INTO consumptions (id,cellar_id,bottle_id,user_id,consumed_at)
    VALUES ('consume-1','c1','consumed','u1','2026-06-20'),
           ('consume-2','c1','consumed-unpriced','u1','2026-07-20')`);

  const summary = db.exec(`SELECT
      SUM(CASE WHEN status = 'available' THEN price_nok_ore ELSE 0 END),
      SUM(CASE WHEN status = 'consumed' THEN price_nok_ore ELSE 0 END),
      SUM(CASE WHEN status = 'available' AND price_nok_ore = 0 THEN 1 ELSE 0 END),
      SUM(CASE WHEN status = 'consumed' AND price_nok_ore = 0 THEN 1 ELSE 0 END)
    FROM bottles WHERE cellar_id = 'c1'`)[0].values[0];
  assert.deepEqual(summary, [30000, 25000, 1, 1]);

  const monthly = db.exec(`SELECT kind, month, SUM(valueNokOre) FROM (
      SELECT 'added' AS kind, substr(purchase_date, 1, 7) AS month, price_nok_ore AS valueNokOre
      FROM bottles WHERE cellar_id = 'c1'
      UNION ALL
      SELECT 'consumed' AS kind, substr(c.consumed_at, 1, 7) AS month, b.price_nok_ore AS valueNokOre
      FROM consumptions c JOIN bottles b ON b.id = c.bottle_id WHERE c.cellar_id = 'c1'
      UNION ALL
      SELECT 'removed' AS kind, substr(removed_at, 1, 7) AS month, price_nok_ore AS valueNokOre
      FROM bottles WHERE cellar_id = 'c1' AND status = 'removed' AND removed_at IS NOT NULL
    ) GROUP BY kind, month ORDER BY month ASC, kind ASC`)[0].values;
  assert.deepEqual(monthly, [
    ["added", "2026-04", 15000],
    ["added", "2026-05", 25000],
    ["added", "2026-06", 30000],
    ["consumed", "2026-06", 25000],
    ["added", "2026-07", 0],
    ["consumed", "2026-07", 0],
    ["removed", "2026-07", 15000],
  ]);

  const unpriced = db.exec(`SELECT b.id, b.status, b.purchase_date, COALESCE(c.consumed_at, b.consumed_at)
    FROM bottles b LEFT JOIN consumptions c ON c.bottle_id = b.id
    WHERE b.cellar_id = 'c1' AND b.price_nok_ore = 0 AND b.status IN ('available', 'consumed')
    ORDER BY b.id`)[0].values;
  assert.deepEqual(unpriced, [
    ["available-unpriced", "available", "2026-07-10", null],
    ["consumed-unpriced", "consumed", "2026-05-15", "2026-07-20"],
  ]);

  db.run(`UPDATE bottles SET price_nok_ore = 19900
    WHERE id = 'available-unpriced' AND cellar_id = 'c1' AND status IN ('available', 'consumed')`);
  assert.equal(db.exec("SELECT price_nok_ore FROM bottles WHERE id = 'available-unpriced'")[0].values[0][0], 19900);
  assert.equal(db.exec("SELECT price_nok_ore FROM bottles WHERE id = 'other-cellar'")[0].values[0][0], 90000);
  db.close();
});

test("accounting activity query groups bottles by day, wine and actor without cellar leakage", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','ada@example.no','Ada'),('u2','bjorn@example.no','Bjørn')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','Ada sitt','u1'),('c2','Bjørn sitt','u2')");
  db.run(`INSERT INTO wine_products (id,cellar_id,barcode,name,producer,wine_type,image_url)
    VALUES ('p1','c1','11111111','Alfavinen','Produsent A','red','/api/label-images/front-a'),
           ('p2','c1','22222222','Betavinen',NULL,'white',NULL),
           ('p3','c2','33333333','Skjult vin','Produsent C','sparkling','/api/label-images/front-c')`);
  db.run(`INSERT INTO wine_vintages (id,product_id,vintage_label)
    VALUES ('v1','p1','2020'),('v2','p2','2021'),('v3','p3','2022')`);
  db.run(`INSERT INTO bottles
    (id,cellar_id,vintage_id,status,added_by,added_at,purchase_date,price_nok_ore,
      consumed_by,consumed_at,consumption_id,removed_by,removed_at,removal_reason)
    VALUES
      ('b1','c1','v1','consumed','u1','2026-08-02 08:00:00','2026-01-01',10000,
        'u1','2026-09-01 08:00:00','consume-1',NULL,NULL,NULL),
      ('b2','c1','v1','consumed','u1','2026-08-02T18:30:00.000Z','2026-02-01',0,
        'u1','2026-09-01 09:00:00','consume-2',NULL,NULL,NULL),
      ('b3','c1','v1','removed','u1','2026-08-02 20:00:00','2026-03-01',25000,
        NULL,NULL,NULL,'u1','2026-08-08 12:00:00','given_away'),
      ('b4','c1','v1','consumed','u2','2026-08-02 21:00:00','2026-04-01',12000,
        'u2','2026-09-02 08:00:00','consume-3',NULL,NULL,NULL),
      ('b5','c1','v2','available','u1','2026-08-02 22:00:00','2026-05-01',0,
        NULL,NULL,NULL,NULL,NULL,NULL),
      ('b6','c1','v1','available','u1','2026-08-03 08:00:00','2026-06-01',7000,
        NULL,NULL,NULL,NULL,NULL,NULL),
      ('b7','c2','v3','consumed','u2','2026-08-02 08:00:00','2026-07-01',50000,
        'u2','2026-08-10 08:00:00','consume-other',NULL,NULL,NULL),
      ('b-cross-product','c1','v3','consumed','u1','2026-08-02 08:00:00','2026-07-02',60000,
        'u1','2026-08-10 09:00:00','consume-cross-product',NULL,NULL,NULL),
      ('b-cross-bottle','c2','v3','consumed','u2','2026-08-02 08:00:00','2026-07-03',70000,
        'u2','2026-08-10 10:00:00','consume-cross-bottle',NULL,NULL,NULL)`);
  db.run(`INSERT INTO consumptions (id,cellar_id,bottle_id,user_id,consumed_at)
    VALUES ('consume-1','c1','b1','u1','2026-08-10 09:00:00'),
           ('consume-2','c1','b2','u1','2026-08-10T21:30:00.000Z'),
           ('consume-3','c1','b4','u2','2026-08-10 22:00:00'),
           ('consume-other','c2','b7','u2','2026-08-10 08:00:00'),
           ('consume-cross-product','c1','b-cross-product','u1','2026-08-10 09:00:00'),
           ('consume-cross-bottle','c1','b-cross-bottle','u1','2026-08-10 10:00:00')`);

  const statement = db.prepare(ACCOUNTING_ACTIVITY_SQL);
  statement.bind(["c1", "c1", "c1", "c1", "c1"]);
  const rows: Record<string, unknown>[] = [];
  while (statement.step()) rows.push(statement.getAsObject());
  statement.free();

  assert.equal(rows.some((row) => row.name === "Skjult vin"), false);
  const activities = buildAccountingActivities(normalizeAccountingActivityQueryRows(rows));
  assert.deepEqual(activities.map((activity) => ({
    id: activity.id,
    actors: activity.actors,
    quantity: activity.quantity,
    valueNokOre: activity.valueNokOre,
    unpricedQuantity: activity.unpricedQuantity,
    wines: activity.wines.map((wine) => ({
      name: wine.name,
      vintage: wine.vintage,
      actors: wine.actors,
      quantity: wine.quantity,
      valueNokOre: wine.valueNokOre,
      unpricedQuantity: wine.unpricedQuantity,
    })),
  })), [
    {
      id: "added:2026-08-02", actors: ["Ada", "Bjørn"], quantity: 4,
      valueNokOre: 47000, unpricedQuantity: 1,
      wines: [{ name: "Alfavinen", vintage: "2020", actors: ["Ada", "Bjørn"], quantity: 4, valueNokOre: 47000, unpricedQuantity: 1 }],
    },
    {
      id: "added:2026-08-03", actors: ["Ada"], quantity: 2,
      valueNokOre: 7000, unpricedQuantity: 1,
      wines: [
        { name: "Alfavinen", vintage: "2020", actors: ["Ada"], quantity: 1, valueNokOre: 7000, unpricedQuantity: 0 },
        { name: "Betavinen", vintage: "2021", actors: ["Ada"], quantity: 1, valueNokOre: 0, unpricedQuantity: 1 },
      ],
    },
    {
      id: "consumed:2026-08-10", actors: ["Ada"], quantity: 2,
      valueNokOre: 10000, unpricedQuantity: 1,
      wines: [{ name: "Alfavinen", vintage: "2020", actors: ["Ada"], quantity: 2, valueNokOre: 10000, unpricedQuantity: 1 }],
    },
    {
      id: "consumed:2026-08-11", actors: ["Bjørn"], quantity: 1,
      valueNokOre: 12000, unpricedQuantity: 0,
      wines: [{ name: "Alfavinen", vintage: "2020", actors: ["Bjørn"], quantity: 1, valueNokOre: 12000, unpricedQuantity: 0 }],
    },
  ]);
  db.close();
});

test("label metadata and analyses stay scoped to cellar membership", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1'),('c2','B sitt','u2')");
  db.run("INSERT INTO memberships (cellar_id,user_id) VALUES ('c1','u1'),('c2','u2')");
  db.run(`INSERT INTO identification_runs
    (id,cellar_id,requested_by,barcode,image_set_hash,status,prompt_version,schema_version,expires_at)
    VALUES ('r1','c1','u1','7090057530011','h1','completed','p1','s1','2099-01-01'),
           ('r2','c2','u2','7090057530011','h2','completed','p1','s1','2099-01-01')`);
  db.run(`INSERT INTO label_images
    (id,cellar_id,uploaded_by,analysis_run_id,barcode,r2_key,label_type,size_bytes,mime_type,sha256)
    VALUES ('i1','c1','u1','r1','7090057530011','c1/private.jpg','front',1000,'image/jpeg','a'),
           ('i2','c2','u2','r2','7090057530011','c2/private.jpg','front',1000,'image/jpeg','b')`);

  const visible = db.exec(`SELECT li.id, li.r2_key FROM label_images li
    JOIN memberships m ON m.cellar_id = li.cellar_id WHERE m.user_id = 'u1' ORDER BY li.id`)[0].values;
  assert.deepEqual(visible, [["i1", "c1/private.jpg"]]);
  db.close();
});

test("analysis dedupe includes cellar, barcode, image set, prompt and schema version", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1')");
  const insert = () => db.run(`INSERT INTO identification_runs
    (id,cellar_id,requested_by,barcode,image_set_hash,status,prompt_version,schema_version,expires_at)
    VALUES (lower(hex(randomblob(16))),'c1','u1','7090057530011','same-images','pending','prompt-v1','schema-v1','2099-01-01')`);
  insert();
  assert.throws(insert, /UNIQUE constraint failed/i);
  db.close();
});

test("product cache feedback is unique per user and cache version and cascades on removal", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run(`INSERT INTO product_lookup_cache
    (barcode,provider,status,payload_json,expires_at)
    VALUES ('7090057530011','test','found','{}','2099-01-01')`);
  db.run(`INSERT INTO product_lookup_feedback (barcode,cache_version,user_id,verdict)
    VALUES ('7090057530011',1,'u1','correct')
    ON CONFLICT(barcode,cache_version,user_id) DO UPDATE SET verdict=excluded.verdict`);
  db.run(`INSERT INTO product_lookup_feedback (barcode,cache_version,user_id,verdict)
    VALUES ('7090057530011',1,'u1','incorrect')
    ON CONFLICT(barcode,cache_version,user_id) DO UPDATE SET verdict=excluded.verdict`);
  assert.deepEqual(db.exec("SELECT user_id,verdict FROM product_lookup_feedback")[0].values, [["u1", "incorrect"]]);

  db.run("UPDATE product_lookup_cache SET cache_version=2 WHERE barcode='7090057530011'");
  db.run(`INSERT INTO product_lookup_feedback (barcode,cache_version,user_id,verdict)
    VALUES ('7090057530011',2,'u1','correct'),('7090057530011',2,'u2','correct')`);
  assert.deepEqual(db.exec(`SELECT cache_version,COUNT(*) FROM product_lookup_feedback
    GROUP BY cache_version ORDER BY cache_version`)[0].values, [[1, 1], [2, 2]]);

  db.run("DELETE FROM product_lookup_cache WHERE barcode='7090057530011'");
  assert.equal(db.exec("SELECT COUNT(*) FROM product_lookup_feedback")[0].values[0][0], 0);
  db.close();
});
