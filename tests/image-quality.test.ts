import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_SOURCE_IMAGE_BYTES,
  analyzeImagePixels,
  blocksWineOverviewImage,
  imageQualityIssues,
  prepareLabelImage,
} from "../lib/image-quality";
import { imageQualityFixtures } from "./fixtures/image-quality-fixtures";

function issues(name: keyof typeof imageQualityFixtures, width = 1400, height = 1000) {
  const metrics = analyzeImagePixels(imageQualityFixtures[name]);
  return { metrics, issues: imageQualityIssues(metrics, width, height) };
}

test("accepts a detailed, centered label fixture", () => {
  const result = issues("readableLabel");
  assert.ok(result.metrics.laplacianVariance > 115);
  assert.ok(result.metrics.centralEdgeShare > 0.42);
  assert.deepEqual(result.issues, []);
});

test("gives understandable guidance for dark and blurry fixtures", () => {
  const dark = issues("darkLabel").issues.map((issue) => issue.message);
  assert.ok(dark.includes("Bildet er for mørkt."));
  assert.ok(dark.includes("Hold kameraet roligere."));
  const blurry = issues("blurryLabel").issues.map((issue) => issue.message);
  assert.ok(blurry.includes("Hold kameraet roligere."));
});

test("detects broad glare and a label that occupies too little of the frame", () => {
  const glare = issues("glareLabel").issues.map((issue) => issue.message);
  assert.ok(glare.includes("Flytt lyset for å redusere gjenskinn."));
  const distant = issues("distantLabel").issues.map((issue) => issue.message);
  assert.ok(distant.includes("Gå nærmere etiketten."));
});

test("blocks images below the minimum resolution", () => {
  const result = issues("readableLabel", 640, 480).issues;
  assert.ok(result.some((issue) => issue.code === "too_small" && issue.severity === "error"));
});

test("allows low-resolution wine overview images while retaining other blocking errors", () => {
  assert.equal(blocksWineOverviewImage({
    code: "too_small",
    message: "Bildet har for lav oppløsning.",
    severity: "error",
  }), false);
  assert.equal(blocksWineOverviewImage({
    code: "decode_failed",
    message: "Bildet kunne ikke åpnes.",
    severity: "error",
  }), true);
});

test("rejects oversized and unsupported source files before image decoding", async () => {
  const oversized = new File([new Uint8Array(MAX_SOURCE_IMAGE_BYTES + 1)], "stor.png", { type: "image/png" });
  await assert.rejects(() => prepareLabelImage(oversized), /Bildet er for stort.*under 12 MB/);

  const unsupported = new File([new TextEncoder().encode("ikke et bilde")], "etikett.gif", { type: "image/gif" });
  await assert.rejects(() => prepareLabelImage(unsupported), /JPEG, PNG eller WebP/);
});
