import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import initSqlJs from "sql.js";

async function database() {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run("PRAGMA foreign_keys = ON");
  const migrationDirectory = new URL("../drizzle/", import.meta.url);
  const migrationFiles = (await readdir(migrationDirectory)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of migrationFiles) {
    const migration = await readFile(new URL(name, migrationDirectory), "utf8");
    for (const statement of migration.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) db.run(statement);
  }
  return db;
}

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

test("a user can own one cellar and be a member of another", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A'),('u2','b@example.no','B')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1'),('c2','B sitt','u2')");
  db.run("INSERT INTO memberships (cellar_id,user_id,role) VALUES ('c1','u1','owner'),('c2','u2','owner'),('c1','u2','member')");

  const accessible = db.exec(`SELECT c.id, c.name,
    CASE WHEN c.created_by = 'u2' THEN 'owner' ELSE m.role END AS access
    FROM memberships m JOIN cellars c ON c.id = m.cellar_id
    WHERE m.user_id = 'u2' ORDER BY c.id`)[0].values;

  assert.deepEqual(accessible, [
    ["c1", "A sitt", "member"],
    ["c2", "B sitt", "owner"],
  ]);
  db.close();
});

test("conditional drink operation consumes exactly one and never goes negative", async () => {
  const db = await database();
  db.run("INSERT INTO users (id,email,display_name) VALUES ('u1','a@example.no','A')");
  db.run("INSERT INTO cellars (id,name,created_by) VALUES ('c1','A sitt','u1')");
  db.run("INSERT INTO memberships (cellar_id,user_id) VALUES ('c1','u1')");
  db.run("INSERT INTO wine_products (id,cellar_id,barcode,name) VALUES ('p1','c1','7090057530011','Vin A')");
  db.run("INSERT INTO wine_vintages (id,product_id,vintage_label) VALUES ('v1','p1','2020')");
  db.run("INSERT INTO bottles (id,cellar_id,vintage_id,added_by) VALUES ('b1','c1','v1','u1')");

  const consume = (consumptionId: string) => {
    db.run("BEGIN");
    db.run(`INSERT INTO consumptions (id,cellar_id,bottle_id,user_id)
      SELECT ?,cellar_id,id,? FROM bottles WHERE id=? AND cellar_id=? AND status='available'`, [consumptionId, "u1", "b1", "c1"]);
    const inserted = db.getRowsModified();
    db.run("UPDATE bottles SET status='consumed',consumed_by=?,consumed_at=CURRENT_TIMESTAMP,consumption_id=? WHERE id=? AND cellar_id=? AND status='available'", ["u1", consumptionId, "b1", "c1"]);
    const updated = db.getRowsModified();
    db.run("COMMIT");
    return { inserted, updated };
  };

  assert.deepEqual(consume("x1"), { inserted: 1, updated: 1 });
  assert.deepEqual(consume("x2"), { inserted: 0, updated: 0 });
  const result = db.exec("SELECT status,(SELECT COUNT(*) FROM consumptions) AS history_count FROM bottles")[0].values[0];
  assert.deepEqual(result, ["consumed", 1]);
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
