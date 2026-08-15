import assert from "node:assert/strict";
import test from "node:test";
import initSqlJs from "sql.js";
import {
  KNOWN_WINE_VINTAGES_SQL,
  knownWineVintage,
  type KnownWineVintageRow,
} from "../lib/known-wine-lookup";

test("known vintages are ordered by latest registered bottle and include status counts", async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run(`CREATE TABLE wine_vintages (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    vintage_label TEXT NOT NULL,
    drink_start TEXT,
    drink_end TEXT,
    created_at TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE bottles (
    id TEXT PRIMARY KEY,
    cellar_id TEXT NOT NULL,
    vintage_id TEXT NOT NULL,
    status TEXT NOT NULL,
    added_at TEXT NOT NULL
  )`);
  db.run(`INSERT INTO wine_vintages
    (id,product_id,vintage_label,drink_start,drink_end,created_at) VALUES
    ('v2021','p1','2021','2024-01','2031-12','2026-08-01 08:00:00'),
    ('v2022','p1','2022','2025-01','2032-12','2026-08-02 08:00:00'),
    ('v2024','p1','2024','2027-01','2035-12','2026-08-03 08:00:00'),
    ('v-other','p2','2025',NULL,NULL,'2026-08-15 08:00:00')`);
  db.run(`INSERT INTO bottles (id,cellar_id,vintage_id,status,added_at) VALUES
    ('b-2021-available','c1','v2021','available','2026-08-10 10:00:00'),
    ('b-2021-consumed','c1','v2021','consumed','2026-08-11 10:00:00'),
    ('b-2021-other-cellar','c2','v2021','available','2026-08-15 10:00:00'),
    ('b-2022-consumed-1','c1','v2022','consumed','2026-08-12 10:00:00'),
    ('b-2022-consumed-2','c1','v2022','consumed','2026-08-14 10:00:00')`);

  const statement = db.prepare(KNOWN_WINE_VINTAGES_SQL);
  statement.bind(["c1", "p1"]);
  const rows: KnownWineVintageRow[] = [];
  while (statement.step()) rows.push(statement.getAsObject() as KnownWineVintageRow);
  statement.free();

  const vintages = rows.map((row) => knownWineVintage(row, new Map(), null));
  assert.deepEqual(vintages.map((vintage) => ({
    vintageId: vintage.vintageId,
    availableCount: vintage.availableCount,
    consumedCount: vintage.consumedCount,
    latestAdded: vintage.latestAdded,
  })), [
    { vintageId: "v2022", availableCount: 0, consumedCount: 2, latestAdded: "2026-08-14 10:00:00" },
    { vintageId: "v2021", availableCount: 1, consumedCount: 1, latestAdded: "2026-08-11 10:00:00" },
    { vintageId: "v2024", availableCount: 0, consumedCount: 0, latestAdded: null },
  ]);

  db.close();
});
