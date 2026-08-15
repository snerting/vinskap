import {
  vinmonopoletUrlForVintage,
  type WineSource,
} from "./wine-sources";

export const KNOWN_WINE_VINTAGES_SQL = `SELECT
  v.id AS vintageId,
  v.vintage_label AS vintage,
  v.drink_start AS drinkStart,
  v.drink_end AS drinkEnd,
  SUM(CASE WHEN b.status = 'available' THEN 1 ELSE 0 END) AS availableCount,
  SUM(CASE WHEN b.status = 'consumed' THEN 1 ELSE 0 END) AS consumedCount,
  MAX(b.added_at) AS latestAdded
FROM wine_vintages v
LEFT JOIN bottles b ON b.vintage_id = v.id AND b.cellar_id = ?
WHERE v.product_id = ?
GROUP BY v.id
ORDER BY
  MAX(b.added_at) DESC,
  v.created_at DESC,
  CASE
    WHEN length(v.vintage_label) = 4 AND v.vintage_label NOT GLOB '*[^0-9]*'
      THEN CAST(v.vintage_label AS INTEGER)
    ELSE -1
  END DESC,
  v.vintage_label COLLATE NOCASE DESC,
  v.id DESC`;

export type KnownWineVintageRow = {
  vintageId: string;
  vintage: string;
  drinkStart: string | null;
  drinkEnd: string | null;
  availableCount: unknown;
  consumedCount: unknown;
  latestAdded: string | null;
};

export type KnownWineVintage = Omit<KnownWineVintageRow, "availableCount" | "consumedCount"> & {
  availableCount: number;
  consumedCount: number;
  vinmonopoletUrl: string | null;
};

export function knownWineVintage(
  row: KnownWineVintageRow,
  confirmedSources: ReadonlyMap<string, readonly WineSource[]>,
  legacySourceUrl: unknown,
): KnownWineVintage {
  return {
    ...row,
    availableCount: Number(row.availableCount ?? 0),
    consumedCount: Number(row.consumedCount ?? 0),
    latestAdded: typeof row.latestAdded === "string" && row.latestAdded ? row.latestAdded : null,
    vinmonopoletUrl: vinmonopoletUrlForVintage(confirmedSources, row.vintageId, legacySourceUrl),
  };
}
