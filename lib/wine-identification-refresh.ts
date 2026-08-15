export type VinmonopoletRefreshValidation =
  | { ok: true; forceRefresh: boolean }
  | { ok: false; reason: "invalid_type" | "requires_vinmonopolet_url" };

export function validateVinmonopoletForceRefresh(
  value: unknown,
  wasProvided: boolean,
  vinmonopoletUrl: string | null,
): VinmonopoletRefreshValidation {
  if (!wasProvided) return { ok: true, forceRefresh: false };
  if (typeof value !== "boolean") return { ok: false, reason: "invalid_type" };
  if (!vinmonopoletUrl) return { ok: false, reason: "requires_vinmonopolet_url" };
  return { ok: true, forceRefresh: value };
}

export const VINMONOPOLET_REFRESH_WINDOW_MS = 60_000;

export function vinmonopoletRefreshBucket(
  nowMs = Date.now(),
  windowMs = VINMONOPOLET_REFRESH_WINDOW_MS,
): string {
  return String(Math.floor(nowMs / windowMs));
}

export function vinmonopoletIdentificationRunMaterial(
  vinmonopoletUrl: string,
  barcode: string | null,
  refreshBucket: string | null,
): string {
  const cachedMaterial = `vinmonopolet:${vinmonopoletUrl}:barcode:${barcode ?? "none"}`;
  return refreshBucket ? `${cachedMaterial}:refresh-bucket:${refreshBucket}` : cachedMaterial;
}
