import { accountingDateInTimeZone, type AccountingActivityRow } from "./wine-accounting";

export const ACCOUNTING_ACTIVITY_SQL = `SELECT
    activity.kind,
    activity.activityTimestamp,
    activity.vintageId,
    activity.productId,
    activity.name,
    activity.producer,
    activity.vintage,
    activity.wineType,
    activity.imageUrl,
    activity.actorName,
    COUNT(*) AS quantity,
    SUM(activity.valueNokOre) AS valueNokOre,
    SUM(CASE WHEN activity.valueNokOre = 0 THEN 1 ELSE 0 END) AS unpricedQuantity
  FROM (
    SELECT
      'added' AS kind,
      b.added_at AS activityTimestamp,
      b.vintage_id AS vintageId,
      p.id AS productId,
      p.name,
      p.producer,
      v.vintage_label AS vintage,
      p.wine_type AS wineType,
      p.image_url AS imageUrl,
      u.id AS actorId,
      u.display_name AS actorName,
      b.price_nok_ore AS valueNokOre
    FROM bottles b
    JOIN wine_vintages v ON v.id = b.vintage_id
    JOIN wine_products p ON p.id = v.product_id
    JOIN users u ON u.id = b.added_by
    WHERE b.cellar_id = ? AND p.cellar_id = ?

    UNION ALL

    SELECT
      'consumed' AS kind,
      c.consumed_at AS activityTimestamp,
      b.vintage_id AS vintageId,
      p.id AS productId,
      p.name,
      p.producer,
      v.vintage_label AS vintage,
      p.wine_type AS wineType,
      p.image_url AS imageUrl,
      u.id AS actorId,
      u.display_name AS actorName,
      b.price_nok_ore AS valueNokOre
    FROM consumptions c
    JOIN bottles b ON b.id = c.bottle_id
    JOIN wine_vintages v ON v.id = b.vintage_id
    JOIN wine_products p ON p.id = v.product_id
    JOIN users u ON u.id = c.user_id
    WHERE c.cellar_id = ? AND b.cellar_id = ? AND p.cellar_id = ?
  ) AS activity
  WHERE activity.activityTimestamp IS NOT NULL AND trim(activity.activityTimestamp) <> ''
  GROUP BY
    activity.kind,
    activity.activityTimestamp,
    activity.vintageId,
    activity.productId,
    activity.name,
    activity.producer,
    activity.vintage,
    activity.wineType,
    activity.imageUrl,
    activity.actorId,
    activity.actorName
  ORDER BY
    activity.activityTimestamp ASC,
    activity.kind ASC,
    activity.name COLLATE NOCASE ASC,
    activity.vintage COLLATE NOCASE ASC,
    activity.actorName COLLATE NOCASE ASC`;

export function normalizeAccountingActivityQueryRows(rows: Record<string, unknown>[]): AccountingActivityRow[] {
  return rows.flatMap((row) => {
    if (row.kind !== "added" && row.kind !== "consumed") return [];
    const text = (value: unknown) => typeof value === "string" ? value : "";
    const nullableText = (value: unknown) => typeof value === "string" && value.trim() ? value : null;
    const number = (value: unknown) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    return [{
      kind: row.kind,
      date: accountingDateInTimeZone(text(row.activityTimestamp)),
      vintageId: text(row.vintageId),
      productId: text(row.productId),
      name: text(row.name),
      producer: nullableText(row.producer),
      vintage: text(row.vintage),
      wineType: text(row.wineType),
      imageUrl: nullableText(row.imageUrl),
      actorName: text(row.actorName),
      quantity: number(row.quantity),
      valueNokOre: number(row.valueNokOre),
      unpricedQuantity: number(row.unpricedQuantity),
    }];
  });
}
