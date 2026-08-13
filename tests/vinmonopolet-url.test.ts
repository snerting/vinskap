import assert from "node:assert/strict";
import test from "node:test";
import { normalizeVinmonopoletProductUrl } from "../lib/vinmonopolet-url";

const PRODUCT_URL = "https://www.vinmonopolet.no/Land/Norge/Vestland/Balholm-Sprudlande-Margaret/p/11750201";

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
