import assert from "node:assert/strict";
import test from "node:test";
import {
  discardAnalysisImageObjects,
  imagesToDiscardAfterAnalysis,
  labelImageIdFromUrl,
  labelImageUrl,
  type AnalysisImageReference,
} from "../lib/label-image-retention";
import { purgeQueuedLabelImages } from "../lib/storage-cleanup";

const images: AnalysisImageReference[] = [
  { id: "front-1", labelType: "front", r2Key: "cellar/labels/front.jpg" },
  { id: "back-1", labelType: "back", r2Key: "cellar/labels/back.jpg" },
  { id: "extra-1", labelType: "extra", r2Key: "cellar/labels/extra.jpg" },
];

test("keeps only the first front label needed as an overview image", () => {
  assert.deepEqual(
    imagesToDiscardAfterAnalysis(images, true).map((image) => image.id),
    ["back-1", "extra-1"],
  );
});

test("discards every analysis image when no new overview image is needed", () => {
  assert.deepEqual(
    imagesToDiscardAfterAnalysis(images, false).map((image) => image.id),
    ["front-1", "back-1", "extra-1"],
  );
});

test("deletes discarded R2 objects in one operation and reports their image ids", async () => {
  const deletedKeys: string[][] = [];
  const discardedIds = await discardAnalysisImageObjects({
    async delete(keys) {
      deletedKeys.push(Array.isArray(keys) ? keys : [keys]);
    },
  }, images, true);

  assert.deepEqual(deletedKeys, [["cellar/labels/back.jpg", "cellar/labels/extra.jpg"]]);
  assert.deepEqual(discardedIds, ["back-1", "extra-1"]);
});

test("accepts only private uploaded label images as overview image references", () => {
  const imageId = "123e4567-e89b-42d3-a456-426614174000";
  const privateUrl = labelImageUrl(imageId);

  assert.equal(privateUrl, `/api/label-images/${imageId}`);
  assert.equal(labelImageIdFromUrl(privateUrl), imageId);
  assert.equal(labelImageIdFromUrl("https://example.com/shared-wine.jpg"), null);
  assert.equal(labelImageIdFromUrl("/api/label-images/not-an-image-id"), null);
  assert.equal(labelImageIdFromUrl(null), null);
});

test("deletes queued private image objects before clearing the cleanup queue", async () => {
  const statements: string[] = [];
  const deletedKeys: string[][] = [];
  const database = {
    prepare(query: string) {
      statements.push(query);
      return {
        async all<T>() {
          return { results: [{ r2Key: "cellar/old-front.jpg" }, { r2Key: "cellar/old-back.jpg" }] as T[] };
        },
        async run() {
          return undefined;
        },
      };
    },
  };

  const deleted = await purgeQueuedLabelImages(database, () => ({
    async delete(keys) {
      deletedKeys.push(Array.isArray(keys) ? keys : [keys]);
    },
  }));

  assert.equal(deleted, 2);
  assert.deepEqual(deletedKeys, [["cellar/old-front.jpg", "cellar/old-back.jpg"]]);
  assert.deepEqual(statements, [
    "SELECT r2_key AS r2Key FROM storage_cleanup_queue ORDER BY r2_key",
    "DELETE FROM storage_cleanup_queue",
  ]);
});

test("keeps the cleanup queue when private image deletion fails", async () => {
  const statements: string[] = [];
  const database = {
    prepare(query: string) {
      statements.push(query);
      return {
        async all<T>() {
          return { results: [{ r2Key: "cellar/old-front.jpg" }] as T[] };
        },
        async run() {
          return undefined;
        },
      };
    },
  };

  await assert.rejects(
    purgeQueuedLabelImages(database, () => ({
      async delete() {
        throw new Error("R2 unavailable");
      },
    })),
    /R2 unavailable/,
  );
  assert.deepEqual(statements, ["SELECT r2_key AS r2Key FROM storage_cleanup_queue ORDER BY r2_key"]);
});
