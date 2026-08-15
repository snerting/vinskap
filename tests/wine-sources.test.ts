import assert from "node:assert/strict";
import test from "node:test";
import {
  groupConfirmedWineSources,
  vinmonopoletUrlForVintage,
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

test("selects a valid per-vintage Vinmonopolet URL with confirmed primary-source precedence", () => {
  const primaryUrl = "https://www.vinmonopolet.no/Land/Frankrike/Burgund/Primarvin/p/12345601?query=ignored";
  const grouped = groupConfirmedWineSources([
    row({
      sourceId: "merchant-source",
      url: "https://www.vinmonopolet.no/Land/Frankrike/Burgund/Forhandlervin/p/23456701",
      candidatePayloadJson: JSON.stringify({
        fieldClaims: [{ origin: "external", sourceIds: ["merchant-source", "vinmonopolet_primary"] }],
      }),
    }),
    row({
      sourceId: "vinmonopolet_primary",
      url: primaryUrl,
      candidatePayloadJson: JSON.stringify({
        fieldClaims: [{ origin: "external", sourceIds: ["merchant-source", "vinmonopolet_primary"] }],
      }),
    }),
  ]);

  assert.equal(
    vinmonopoletUrlForVintage(grouped, "vintage-1", "https://www.vinmonopolet.no/Land/Legacy/p/34567801"),
    "https://www.vinmonopolet.no/Land/Frankrike/Burgund/Primarvin/p/12345601",
  );
});

test("uses another confirmed Vinmonopolet product URL and only then a valid legacy URL", () => {
  const confirmedUrl = "https://vinmonopolet.no/Land/Italia/Piemonte/Testvin/p/45678901/";
  const grouped = groupConfirmedWineSources([
    row({
      sourceId: "vinmonopolet_primary",
      url: "https://example.com/not-vinmonopolet",
      candidatePayloadJson: JSON.stringify({
        fieldClaims: [{ origin: "external", sourceIds: ["vinmonopolet_primary", "source-2"] }],
      }),
    }),
    row({
      sourceId: "source-2",
      url: confirmedUrl,
      candidatePayloadJson: JSON.stringify({
        fieldClaims: [{ origin: "external", sourceIds: ["vinmonopolet_primary", "source-2"] }],
      }),
    }),
  ]);

  assert.equal(
    vinmonopoletUrlForVintage(grouped, "vintage-1", "https://www.vinmonopolet.no/Land/Legacy/p/56789001"),
    "https://www.vinmonopolet.no/Land/Italia/Piemonte/Testvin/p/45678901",
  );
  assert.equal(
    vinmonopoletUrlForVintage(
      new Map(),
      "vintage-without-confirmation",
      "https://vinmonopolet.no/Land/Spania/Rioja/Legacy/p/56789001?foo=bar#details",
    ),
    "https://www.vinmonopolet.no/Land/Spania/Rioja/Legacy/p/56789001",
  );
  assert.equal(
    vinmonopoletUrlForVintage(new Map(), "vintage-without-confirmation", "https://example.com/not-valid"),
    null,
  );
});
