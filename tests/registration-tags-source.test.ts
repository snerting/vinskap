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
  assert.match(addWineSource, /const bottleId = crypto\.randomUUID\(\)/);
  assert.match(addWineSource, /INSERT INTO bottles/);
  assert.match(addWineSource, /\.bind\(bottleId, cellarId, wineVintage\.id/);
  assert.match(addWineSource, /INSERT OR IGNORE INTO bottle_tags \(bottle_id, tag_id\)/);
  assert.match(addWineSource, /SELECT \?, tag_id FROM resolved/);
  assert.doesNotMatch(addWineSource, /INSERT OR IGNORE INTO wine_tags/);
  assert.match(addWineSource, /persistenceStatements/);
  assert.match(addWineSource, /await database\.batch\(persistenceStatements\)/);
});

test("tag editing, filtering and removal stay scoped to an explicit available bottle", async () => {
  const actions = await readFile(new URL("../app/api/actions/route.ts", import.meta.url), "utf8");
  const bootstrap = await readFile(new URL("../app/api/bootstrap/route.ts", import.meta.url), "utf8");
  const detail = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");

  assert.match(actions, /action === "assignTag"[\s\S]*required\(body\.bottleId/);
  assert.match(actions, /action === "toggleTag"[\s\S]*required\(body\.bottleId/);
  assert.match(actions, /action === "removeBottle"[\s\S]*required\(body\.bottleId/);
  assert.match(actions, /WHERE id = \? AND cellar_id = \? AND vintage_id = \? AND status = 'available'/);
  assert.match(bootstrap, /WHERE bt\.bottle_id = b\.id ORDER BY bt\.tag_id ASC/);
  assert.match(bootstrap, /tagged_bottle\.status = 'available'/);
  assert.match(detail, /Merkelapper per flaske/);
  assert.match(detail, /action: "removeBottle", vintageId: wine\.vintageId, bottleId: removalBottleId/);
});
