export type AnalysisImageReference = {
  id: string;
  labelType: "front" | "back" | "extra";
  r2Key: string;
};

type ImageBucket = {
  delete(keys: string | string[]): Promise<void>;
};

const PRIVATE_LABEL_IMAGE_URL = /^\/api\/label-images\/([0-9a-f-]{36})$/i;

export function labelImageUrl(imageId: string): string {
  return `/api/label-images/${encodeURIComponent(imageId)}`;
}

export function labelImageIdFromUrl(value: string | null | undefined): string | null {
  const match = value?.match(PRIVATE_LABEL_IMAGE_URL);
  return match?.[1] ?? null;
}

export function imagesToDiscardAfterAnalysis<T extends AnalysisImageReference>(
  images: readonly T[],
  retainOverviewImage: boolean,
): T[] {
  let retainedFront = false;
  return images.filter((image) => {
    if (retainOverviewImage && image.labelType === "front" && !retainedFront) {
      retainedFront = true;
      return false;
    }
    return true;
  });
}

export async function discardAnalysisImageObjects(
  bucket: ImageBucket,
  images: readonly AnalysisImageReference[],
  retainOverviewImage: boolean,
): Promise<string[]> {
  const discarded = imagesToDiscardAfterAnalysis(images, retainOverviewImage);
  if (!discarded.length) return [];
  await bucket.delete(discarded.map((image) => image.r2Key));
  return discarded.map((image) => image.id);
}
