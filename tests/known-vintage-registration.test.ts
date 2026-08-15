import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("reviewed known-vintage fields are validated and persisted with the new bottle", async () => {
  const source = await readFile(new URL("../app/api/actions/route.ts", import.meta.url), "utf8");
  const addWineStart = source.indexOf('if (action === "addWine")');
  const addWineEnd = source.indexOf('if (action === "drinkOne")', addWineStart);
  const addWineSource = source.slice(addWineStart, addWineEnd);

  assert.notEqual(addWineStart, -1, "expected addWine action");
  assert.match(addWineSource, /const knownVintageId = text\(body\.knownVintageId/);
  assert.match(addWineSource, /strictMonth\(body\.drinkStart, "Drikk fra"\)/);
  assert.match(addWineSource, /strictMonth\(body\.drinkEnd, "Drikk til"\)/);
  assert.match(addWineSource, /WHERE id = \? AND product_id = \? LIMIT 1/);
  assert.match(addWineSource, /Denne årgangen finnes allerede\. Velg den fra listen i stedet\./);
  assert.match(addWineSource, /UPDATE wine_vintages SET drink_start = \?, drink_end = \?, drink_source = \?/);
  assert.match(addWineSource, /const persistenceStatements: D1PreparedStatement\[\] = \[\];[\s\S]*knownVintageReviewUpdate[\s\S]*INSERT INTO bottles/);

  const knownValidation = addWineSource.indexOf("if (knownVintageId)");
  const firstProductUpdate = addWineSource.indexOf("UPDATE wine_products SET");
  assert.ok(knownValidation >= 0 && knownValidation < firstProductUpdate,
    "known vintage ownership and collision checks must run before product mutation");
});
