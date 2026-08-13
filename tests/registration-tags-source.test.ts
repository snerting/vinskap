import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("addWine validates and persists registration tags with the bottles", async () => {
  const source = await readFile(new URL("../app/api/actions/route.ts", import.meta.url), "utf8");
  const resolverStart = source.indexOf("async function resolveRegistrationTagAssignments");
  const resolverEnd = source.indexOf("function nullableTemperature", resolverStart);
  const resolverSource = source.slice(resolverStart, resolverEnd);
  const addWineStart = source.indexOf('if (action === "addWine")');
  const addWineEnd = source.indexOf('if (action === "drinkOne")', addWineStart);
  const addWineSource = source.slice(addWineStart, addWineEnd);

  assert.notEqual(resolverStart, -1, "expected registration-tag validation");
  assert.match(resolverSource, /tagIds\.length \+ tagNames\.length > 12/);
  assert.match(resolverSource, /FROM tags WHERE id = \? AND cellar_id = \?/);
  assert.match(resolverSource, /FROM tags WHERE cellar_id = \? AND name = \? COLLATE NOCASE/);
  assert.match(resolverSource, /En valgt merkelapp finnes ikke lenger i dette vinskapet/);

  assert.notEqual(addWineStart, -1, "expected addWine action");
  assert.match(addWineSource, /resolveRegistrationTagAssignments\([\s\S]*body\.tagIds[\s\S]*body\.newTagNames/);
  assert.match(addWineSource, /INSERT OR IGNORE INTO wine_tags/);
  assert.match(addWineSource, /INSERT INTO bottles/);
  assert.match(addWineSource, /persistenceStatements/);
  assert.match(addWineSource, /await database\.batch\(persistenceStatements\)/);
});
