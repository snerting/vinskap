import {
  vinmonopoletUrlForVintage,
  type WineSource,
} from "./wine-sources";

export const KNOWN_WINE_VINTAGES_SQL = `WITH cellar_bottles AS (
  SELECT id, vintage_id, status, added_at, rowid AS insertion_order
  FROM bottles
  WHERE cellar_id = ?
)
SELECT
  v.id AS vintageId,
  v.vintage_label AS vintage,
  v.drink_start AS drinkStart,
  v.drink_end AS drinkEnd,
  SUM(CASE WHEN b.status = 'available' THEN 1 ELSE 0 END) AS availableCount,
  SUM(CASE WHEN b.status = 'consumed' THEN 1 ELSE 0 END) AS consumedCount,
  MAX(b.added_at) AS latestAdded,
  (
    SELECT GROUP_CONCAT(tag_id)
    FROM (
      SELECT bt.tag_id AS tag_id
      FROM bottle_tags bt
      WHERE bt.bottle_id = (
        SELECT latest_bottle.id
        FROM cellar_bottles latest_bottle
        WHERE latest_bottle.vintage_id = v.id
        ORDER BY latest_bottle.added_at DESC, latest_bottle.insertion_order DESC, latest_bottle.id DESC
        LIMIT 1
      )
      ORDER BY bt.tag_id ASC
    )
  ) AS tagIds
FROM wine_vintages v
LEFT JOIN cellar_bottles b ON b.vintage_id = v.id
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
  tagIds: string | null;
};

export type KnownWineVintage = Omit<KnownWineVintageRow, "availableCount" | "consumedCount" | "tagIds"> & {
  availableCount: number;
  consumedCount: number;
  tagIds: string[];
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
    tagIds: typeof row.tagIds === "string" && row.tagIds ? row.tagIds.split(",") : [],
    vinmonopoletUrl: vinmonopoletUrlForVintage(confirmedSources, row.vintageId, legacySourceUrl),
  };
}
