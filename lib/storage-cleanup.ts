type CleanupQuery = {
  all<T>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
};

type CleanupDatabase = {
  prepare(query: string): CleanupQuery;
};

type ImageBucket = {
  delete(keys: string | string[]): Promise<void>;
};

const DELETE_BATCH_SIZE = 1_000;

export async function purgeQueuedLabelImages(
  database: CleanupDatabase,
  getBucket: () => ImageBucket,
): Promise<number> {
  const result = await database.prepare(
    "SELECT r2_key AS r2Key FROM storage_cleanup_queue ORDER BY r2_key",
  ).all<{ r2Key: string }>();
  const keys = (result.results ?? []).map((row) => row.r2Key).filter(Boolean);
  if (!keys.length) return 0;

  const bucket = getBucket();
  for (let start = 0; start < keys.length; start += DELETE_BATCH_SIZE) {
    await bucket.delete(keys.slice(start, start + DELETE_BATCH_SIZE));
  }
  await database.prepare("DELETE FROM storage_cleanup_queue").run();
  return keys.length;
}
