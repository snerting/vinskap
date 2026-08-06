import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import initSqlJs from "sql.js";

async function database() {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run("PRAGMA foreign_keys = ON");
  const migration = await readFile(new URL("../drizzle/0000_tranquil_leader.sql", import.meta.url), "utf8");
  for (const statement of migration.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) db.run(statement);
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
