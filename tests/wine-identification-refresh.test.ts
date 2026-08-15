import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  validateVinmonopoletForceRefresh,
  vinmonopoletIdentificationRunMaterial,
  vinmonopoletRefreshBucket,
} from "../lib/wine-identification-refresh";

const PRODUCT_URL = "https://www.vinmonopolet.no/Land/Frankrike/Burgund/Testvin/p/12345601";

test("forceRefresh is accepted only as a boolean with a normalized Vinmonopolet URL", () => {
  assert.deepEqual(validateVinmonopoletForceRefresh(undefined, false, null), {
    ok: true,
    forceRefresh: false,
  });
  assert.deepEqual(validateVinmonopoletForceRefresh("true", true, PRODUCT_URL), {
    ok: false,
    reason: "invalid_type",
  });
  assert.deepEqual(validateVinmonopoletForceRefresh(true, true, null), {
    ok: false,
    reason: "requires_vinmonopolet_url",
  });
  assert.deepEqual(validateVinmonopoletForceRefresh(false, true, null), {
    ok: false,
    reason: "requires_vinmonopolet_url",
  });
  assert.deepEqual(validateVinmonopoletForceRefresh(true, true, PRODUCT_URL), {
    ok: true,
    forceRefresh: true,
  });
});

test("fresh Vinmonopolet lookups share a short throttle bucket without changing the normal cache key", () => {
  const cached = vinmonopoletIdentificationRunMaterial(PRODUCT_URL, "1234567890123", null);
  const cachedAgain = vinmonopoletIdentificationRunMaterial(PRODUCT_URL, "1234567890123", null);
  const bucketA = vinmonopoletRefreshBucket(120_000);
  const bucketAAgain = vinmonopoletRefreshBucket(179_999);
  const bucketB = vinmonopoletRefreshBucket(180_000);
  const freshA = vinmonopoletIdentificationRunMaterial(PRODUCT_URL, "1234567890123", bucketA);
  const freshAAgain = vinmonopoletIdentificationRunMaterial(PRODUCT_URL, "1234567890123", bucketAAgain);
  const freshB = vinmonopoletIdentificationRunMaterial(PRODUCT_URL, "1234567890123", bucketB);

  assert.equal(cachedAgain, cached);
  assert.equal(bucketAAgain, bucketA);
  assert.equal(freshAAgain, freshA);
  assert.notEqual(freshA, cached);
  assert.notEqual(freshB, cached);
  assert.notEqual(freshA, freshB);
});

test("the route deduplicates fresh requests inside the refresh bucket", async () => {
  const source = await readFile(new URL("../app/api/wine-identification/route.ts", import.meta.url), "utf8");

  assert.match(source, /const refreshBucket = forceRefresh \? vinmonopoletRefreshBucket\(\) : null/);
  assert.match(source, /let existing = await database\.prepare/);
  assert.match(source, /runId = crypto\.randomUUID\(\)/);
  assert.doesNotMatch(source, /let existing = forceRefresh\s*\? null/);
});
