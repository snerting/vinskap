import assert from "node:assert/strict";
import test from "node:test";
import {
  countTags,
  filterAndSortTags,
  normalizeTagQuery,
  orderTagsForPicker,
  tagNamesMatch,
  type TagListItem,
} from "../lib/tag-management";

const tags: TagListItem[] = [
  { id: "albarino", name: "Albarino", wineCount: 0 },
  { id: "zinfandel", name: "Zinfandel", wineCount: 9 },
  { id: "aerlig", name: "Ærlig", wineCount: 2 },
  { id: "okologisk", name: "Økologisk", wineCount: 2 },
  { id: "argang", name: "Årgang", wineCount: 9 },
];

test("counts empty and populated tag collections", () => {
  assert.deepEqual(countTags([]), { total: 0, used: 0, unused: 0 });
  assert.deepEqual(countTags(tags), { total: 5, used: 4, unused: 1 });
});

test("normalizes trimmed Norwegian queries and matches names case-insensitively", () => {
  assert.equal(normalizeTagQuery("  KJØP IGJEN \n"), "kjøp igjen");
  assert.equal(tagNamesMatch("  ØKOLOGISK ", "økologisk"), true);
  assert.equal(tagNamesMatch("Årgang", "årGANG"), true);
  assert.equal(tagNamesMatch("Kjøp igjen", "Kjøp senere"), false);
});

test("searches trimmed Norwegian text case-insensitively", () => {
  const searchable: TagListItem[] = [
    { id: "later", name: "KJØP SENERE", wineCount: 0 },
    { id: "again", name: "Må kjøpes igjen", wineCount: 3 },
    { id: "eco", name: "Økologisk", wineCount: 1 },
  ];

  assert.deepEqual(
    filterAndSortTags(searchable, "  kjøP  ", "all", "name").map((tag) => tag.id),
    ["later", "again"],
  );
});

test("filters all, used and unused tags", () => {
  assert.deepEqual(
    filterAndSortTags(tags, "", "all", "name").map((tag) => tag.id),
    ["albarino", "zinfandel", "aerlig", "okologisk", "argang"],
  );
  assert.deepEqual(
    filterAndSortTags(tags, "", "used", "name").map((tag) => tag.id),
    ["zinfandel", "aerlig", "okologisk", "argang"],
  );
  assert.deepEqual(
    filterAndSortTags(tags, "", "unused", "name").map((tag) => tag.id),
    ["albarino"],
  );
});

test("sorts names in Norwegian A-to-Å order", () => {
  assert.deepEqual(
    filterAndSortTags([...tags].reverse(), "", "all", "name").map((tag) => tag.name),
    ["Albarino", "Zinfandel", "Ærlig", "Økologisk", "Årgang"],
  );
});

test("sorts by usage descending with Norwegian name order as the tie-breaker", () => {
  assert.deepEqual(
    filterAndSortTags(tags, "", "all", "usage").map((tag) => `${tag.name}:${tag.wineCount}`),
    ["Zinfandel:9", "Årgang:9", "Ærlig:2", "Økologisk:2", "Albarino:0"],
  );
});

test("orders selected picker tags first and alphabetizes both groups", () => {
  const originalOrder = tags.map((tag) => tag.id);

  assert.deepEqual(
    orderTagsForPicker(tags, ["okologisk", "albarino"]).map((tag) => tag.id),
    ["albarino", "okologisk", "zinfandel", "aerlig", "argang"],
  );
  assert.deepEqual(tags.map((tag) => tag.id), originalOrder);
});
