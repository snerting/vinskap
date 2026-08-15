import assert from "node:assert/strict";
import test from "node:test";
import {
  extractVinmonopoletProductUrl,
  newestVintageVinmonopoletUrl,
  normalizeVinmonopoletProductUrl,
} from "../lib/vinmonopolet-url";

const PRODUCT_URL = "https://www.vinmonopolet.no/Land/Norge/Vestland/Balholm-Sprudlande-Margaret/p/11750201";
const OTHER_PRODUCT_URL = "https://www.vinmonopolet.no/Land/Frankrike/Burgund/Annen-vin/p/12345601";

test("accepts and trims a Vinmonopolet product URL", () => {
  assert.equal(normalizeVinmonopoletProductUrl(PRODUCT_URL), PRODUCT_URL);
  assert.equal(normalizeVinmonopoletProductUrl(`  ${PRODUCT_URL}\n`), PRODUCT_URL);
  assert.equal(
    normalizeVinmonopoletProductUrl("https://vinmonopolet.no/p/11750201"),
    "https://www.vinmonopolet.no/p/11750201",
  );
  assert.equal(
    normalizeVinmonopoletProductUrl(`${PRODUCT_URL}?utm_source=vinskapet#produktdetaljer`),
    PRODUCT_URL,
  );
});

test("rejects non-HTTPS, non-Vinmonopolet and deceptive hosts", () => {
  const invalidUrls = [
    PRODUCT_URL.replace("https://", "http://"),
    "https://example.com/Land/Norge/Vestland/Balholm-Sprudlande-Margaret/p/11750201",
    "https://www.vinmonopolet.no.example.com/p/11750201",
    "https://www.vinmonopolet.no@evil.example/p/11750201",
    "https://bruker@www.vinmonopolet.no/p/11750201",
    "https://www.vinmonopolet.no:8443/p/11750201",
    "https://butikk.vinmonopolet.no/p/11750201",
  ];

  for (const value of invalidUrls) {
    assert.equal(normalizeVinmonopoletProductUrl(value), null, value);
  }
});

test("rejects malformed URLs and Vinmonopolet pages without a numeric product path", () => {
  const invalidUrls = [
    "",
    "ikke en lenke",
    "https://www.vinmonopolet.no/",
    "https://www.vinmonopolet.no/search",
    "https://www.vinmonopolet.no/p/",
    "https://www.vinmonopolet.no/p/produktnummer",
  ];

  for (const value of invalidUrls) {
    assert.equal(normalizeVinmonopoletProductUrl(value), null, value);
  }
});

test("extracts and normalizes a Vinmonopolet product URL from prose and Markdown", () => {
  const cases = [
    [PRODUCT_URL, PRODUCT_URL],
    [`Her er vinen: ${PRODUCT_URL}. God helg!`, PRODUCT_URL],
    [`[Se produktet](${PRODUCT_URL}?utm_source=deling#produktdetaljer)`, PRODUCT_URL],
    [`<https://vinmonopolet.no/p/11750201>`, "https://www.vinmonopolet.no/p/11750201"],
    [`**${PRODUCT_URL}**`, PRODUCT_URL],
    [`«${PRODUCT_URL}».`, PRODUCT_URL],
    [`(${PRODUCT_URL}/),`, PRODUCT_URL],
  ] as const;

  for (const [value, expected] of cases) {
    assert.equal(extractVinmonopoletProductUrl(value), expected, value);
  }
});

test("returns the first valid Vinmonopolet product URL in text", () => {
  assert.equal(
    extractVinmonopoletProductUrl(`Ignorer https://example.com/p/999999. Bruk ${OTHER_PRODUCT_URL}, ikke ${PRODUCT_URL}.`),
    OTHER_PRODUCT_URL,
  );
  assert.equal(
    extractVinmonopoletProductUrl(`Ugyldig https://www.vinmonopolet.no.example.com/p/999999 før ${PRODUCT_URL}`),
    PRODUCT_URL,
  );
});

test("does not extract insecure or deceptive Vinmonopolet-looking URLs", () => {
  const invalidTexts = [
    `Bare HTTP: ${PRODUCT_URL.replace("https://", "http://")}`,
    "Se https://www.vinmonopolet.no.example.com/p/11750201",
    "Se https://www.vinmonopolet.no@evil.example/p/11750201",
    "Se https://bruker@www.vinmonopolet.no/p/11750201",
    "Se https://www.vinmonopolet.no:8443/p/11750201",
    "Se https://butikk.vinmonopolet.no/p/11750201",
    "Se https://www.vinmonopolet.no/search?q=11750201",
  ];

  for (const value of invalidTexts) {
    assert.equal(extractVinmonopoletProductUrl(value), null, value);
  }
});

test("handles empty, non-string and excessively large clipboard values safely", () => {
  const invalidValues = [
    null,
    undefined,
    11750201,
    {},
    "",
    "ingen lenke her",
    `${"x".repeat(100_001)} ${PRODUCT_URL}`,
  ];

  for (const value of invalidValues) {
    assert.equal(extractVinmonopoletProductUrl(value), null, String(value).slice(0, 120));
  }
});

test("prefers the newest numeric vintage that has a valid Vinmonopolet link", () => {
  assert.equal(newestVintageVinmonopoletUrl([
    { vintage: "2021", vinmonopoletUrl: PRODUCT_URL, latestAdded: "2026-08-15" },
    { vintage: "2024", vinmonopoletUrl: OTHER_PRODUCT_URL, latestAdded: "2026-01-01" },
    { vintage: "2025", vinmonopoletUrl: "https://example.com/p/99999999", latestAdded: "2026-08-16" },
    { vintage: "NV", vinmonopoletUrl: "https://www.vinmonopolet.no/p/7777701", latestAdded: "2026-08-17" },
  ]), OTHER_PRODUCT_URL);
});

test("uses registration recency when linked vintages have no numeric year", () => {
  assert.equal(newestVintageVinmonopoletUrl([
    { vintage: "Ukjent", vinmonopoletUrl: PRODUCT_URL, latestAdded: "2026-02-01" },
    { vintage: "NV", vinmonopoletUrl: OTHER_PRODUCT_URL, latestAdded: "2026-08-01" },
  ]), OTHER_PRODUCT_URL);
  assert.equal(newestVintageVinmonopoletUrl([
    { vintage: "2024", vinmonopoletUrl: "javascript:alert(1)" },
  ]), null);
});
