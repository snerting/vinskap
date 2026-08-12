import assert from "node:assert/strict";
import test from "node:test";
import {
  groupConfirmedWineSources,
  wineSourcesForVintage,
  type ConfirmedWineSourceRow,
} from "../lib/wine-sources";

function row(overrides: Partial<ConfirmedWineSourceRow> = {}): ConfirmedWineSourceRow {
  return {
    confirmationId: "confirmation-1",
    vintageId: "vintage-1",
    candidatePayloadJson: JSON.stringify({
      fieldClaims: [
        { field: "name", origin: "external", sourceIds: ["source-1", "source-2"] },
        { field: "name", origin: "label", sourceIds: ["label-source"] },
        { field: "name", origin: "database", sourceIds: ["database-source"] },
      ],
    }),
    sourceId: "source-1",
    url: "https://producer.example/wine",
    title: "Produsentens faktaark",
    publisher: "Eksempelprodusenten",
    retrievedAt: "2026-08-11T10:00:00.000Z",
    sourceType: "web_search",
    ...overrides,
  };
}

test("keeps only candidate-relevant internet sources for a confirmed wine", () => {
  const grouped = groupConfirmedWineSources([
    row(),
    row({
      sourceId: "source-2",
      url: "https://merchant.example/wine",
      title: "Forhandlersiden",
      publisher: "Eksempelforhandleren",
    }),
    row({
      sourceId: "label-source",
      url: "https://labels.example/private-image",
      title: "Etikettbilde",
      sourceType: "other",
    }),
    row({
      sourceId: "database-source",
      url: "https://database.example/wine",
      title: "Intern databaseoppføring",
      sourceType: "database",
    }),
  ]);

  assert.deepEqual(grouped.get("vintage-1")?.map((source) => ({
    sourceId: source.sourceId,
    url: source.url,
    title: source.title,
  })), [
    {
      sourceId: "source-1",
      url: "https://producer.example/wine",
      title: "Produsentens faktaark",
    },
    {
      sourceId: "source-2",
      url: "https://merchant.example/wine",
      title: "Forhandlersiden",
    },
  ]);
});

test("unions confirmed analyses per vintage and deduplicates repeated URLs", () => {
  const grouped = groupConfirmedWineSources([
    row(),
    row({
      confirmationId: "confirmation-2",
      candidatePayloadJson: JSON.stringify({ fieldClaims: [{ origin: "external", sourceIds: ["source-3", "source-4"] }] }),
      sourceId: "source-3",
      title: "Nyere tittel for samme side",
    }),
    row({
      confirmationId: "confirmation-2",
      candidatePayloadJson: JSON.stringify({ fieldClaims: [{ origin: "external", sourceIds: ["source-3", "source-4"] }] }),
      sourceId: "source-4",
      url: "https://journal.example/review",
      title: "Vinomtale",
    }),
  ]);

  assert.deepEqual(grouped.get("vintage-1")?.map((source) => source.url), [
    "https://producer.example/wine",
    "https://journal.example/review",
  ]);
});

test("adds the legacy single URL only when no equivalent saved source exists", () => {
  const grouped = groupConfirmedWineSources([row()]);

  assert.equal(
    wineSourcesForVintage(grouped, "vintage-1", "https://producer.example/wine").length,
    1,
  );
  assert.deepEqual(
    wineSourcesForVintage(grouped, "vintage-without-analysis", "https://legacy.example/wine"),
    [{
      sourceId: "legacy",
      url: "https://legacy.example/wine",
      title: "Kilde til vinopplysningene",
      publisher: null,
      retrievedAt: null,
      sourceType: "legacy",
    }],
  );
  assert.deepEqual(wineSourcesForVintage(grouped, "vintage-without-analysis", "javascript:alert(1)"), []);
});
