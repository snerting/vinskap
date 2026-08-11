export type AccountingPeriod = "all" | "6m" | "12m" | "year" | "3y";

export type AccountingMonth = {
  month: string;
  addedValueNokOre: number;
  consumedValueNokOre: number;
  removedValueNokOre: number;
};

export type AccountingPoint = AccountingMonth & {
  inventoryValueNokOre: number;
};

export type AccountingActivityKind = "added" | "consumed";

export type AccountingActivityRow = {
  kind: AccountingActivityKind;
  date: string;
  vintageId: string;
  productId: string;
  name: string;
  producer: string | null;
  vintage: string;
  wineType: string;
  imageUrl: string | null;
  actorName: string;
  quantity: number;
  valueNokOre: number;
  unpricedQuantity: number;
};

export type AccountingActivityWine = Omit<AccountingActivityRow, "kind" | "date" | "actorName"> & {
  actors: string[];
};

export type AccountingActivity = {
  id: string;
  kind: AccountingActivityKind;
  date: string;
  actors: string[];
  quantity: number;
  valueNokOre: number;
  unpricedQuantity: number;
  wines: AccountingActivityWine[];
};

export type AccountingActivityMarker = { id: string; x: number; row: number };

export function layoutAccountingActivityMarkers(
  markers: Array<{ id: string; x: number }>,
  minimumSeparation: number,
): AccountingActivityMarker[] {
  const separation = Math.max(0, Number(minimumSeparation) || 0);
  const lastXByRow: number[] = [];
  return markers.map((marker) => {
    const markerX = Number.isFinite(marker.x) ? marker.x : 0;
    let row = lastXByRow.findIndex((lastX) => markerX - lastX >= separation);
    if (row === -1) row = lastXByRow.length;
    lastXByRow[row] = markerX;
    return { id: marker.id, x: markerX, row };
  });
}

export function accountingDateInTimeZone(timestamp: string, timeZone = "Europe/Oslo"): string {
  const value = timestamp.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return isAccountingDate(value) ? value : "";
  const normalized = value.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(value)
    ? value
    : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const result = `${values.year}-${values.month}-${values.day}`;
    return isAccountingDate(result) ? result : "";
  } catch {
    return "";
  }
}

function isAccountingDate(date: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day;
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set([...values].map((value) => value.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "nb"));
}

export function buildAccountingActivities(rows: AccountingActivityRow[]): AccountingActivity[] {
  type MutableWine = Omit<AccountingActivityWine, "actors"> & { actors: Set<string> };
  type MutableActivity = Omit<AccountingActivity, "actors" | "wines"> & {
    actors: Set<string>;
    wines: Map<string, MutableWine>;
  };

  const groups = new Map<string, MutableActivity>();
  for (const row of rows) {
    const quantity = Math.floor(Number(row.quantity));
    if (
      (row.kind !== "added" && row.kind !== "consumed")
      || !isAccountingDate(row.date)
      || !row.vintageId?.trim()
      || !row.productId?.trim()
      || !row.name?.trim()
      || !Number.isFinite(quantity)
      || quantity <= 0
    ) continue;

    const valueNokOre = Math.max(0, Number(row.valueNokOre) || 0);
    const unpricedQuantity = Math.min(
      quantity,
      Math.max(0, Math.floor(Number(row.unpricedQuantity) || 0)),
    );
    const id = `${row.kind}:${row.date}`;
    const activity = groups.get(id) ?? {
      id,
      kind: row.kind,
      date: row.date,
      actors: new Set<string>(),
      quantity: 0,
      valueNokOre: 0,
      unpricedQuantity: 0,
      wines: new Map<string, MutableWine>(),
    };
    if (row.actorName?.trim()) activity.actors.add(row.actorName.trim());
    activity.quantity += quantity;
    activity.valueNokOre += valueNokOre;
    activity.unpricedQuantity += unpricedQuantity;

    const wine = activity.wines.get(row.vintageId) ?? {
      vintageId: row.vintageId,
      productId: row.productId,
      name: row.name.trim(),
      producer: row.producer?.trim() || null,
      vintage: row.vintage?.trim() || "Ukjent årgang",
      wineType: row.wineType,
      imageUrl: row.imageUrl,
      actors: new Set<string>(),
      quantity: 0,
      valueNokOre: 0,
      unpricedQuantity: 0,
    };
    if (row.actorName?.trim()) wine.actors.add(row.actorName.trim());
    wine.quantity += quantity;
    wine.valueNokOre += valueNokOre;
    wine.unpricedQuantity += unpricedQuantity;
    activity.wines.set(row.vintageId, wine);
    groups.set(id, activity);
  }

  return [...groups.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind))
    .map((activity) => ({
      ...activity,
      actors: uniqueSorted(activity.actors),
      wines: [...activity.wines.values()]
        .sort((a, b) => a.name.localeCompare(b.name, "nb") || a.vintage.localeCompare(b.vintage, "nb"))
        .map((wine) => ({ ...wine, actors: uniqueSorted(wine.actors) })),
    }));
}

export function filterAccountingActivities(
  activities: AccountingActivity[],
  visiblePoints: AccountingPoint[],
): AccountingActivity[] {
  const visibleMonths = new Set(visiblePoints.map((point) => point.month));
  return activities.filter((activity) => visibleMonths.has(activity.date.slice(0, 7)));
}

function monthIndex(month: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return Number.NaN;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return Number.NaN;
  return year * 12 + monthNumber - 1;
}

function monthFromIndex(index: number): string {
  const year = Math.floor(index / 12);
  const month = index % 12 + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function currentAccountingMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function buildAccountingTimeline(
  monthly: AccountingMonth[],
  currentMonth = currentAccountingMonth(),
): AccountingPoint[] {
  const currentIndex = monthIndex(currentMonth);
  if (!Number.isFinite(currentIndex)) return [];

  const normalized = new Map<number, AccountingMonth>();
  for (const item of monthly) {
    const index = monthIndex(item.month);
    if (!Number.isFinite(index) || index > currentIndex) continue;
    const existing = normalized.get(index) ?? {
      month: item.month,
      addedValueNokOre: 0,
      consumedValueNokOre: 0,
      removedValueNokOre: 0,
    };
    existing.addedValueNokOre += Math.max(0, Number(item.addedValueNokOre) || 0);
    existing.consumedValueNokOre += Math.max(0, Number(item.consumedValueNokOre) || 0);
    existing.removedValueNokOre += Math.max(0, Number(item.removedValueNokOre) || 0);
    normalized.set(index, existing);
  }

  const firstIndex = Math.min(currentIndex, ...normalized.keys());
  const points: AccountingPoint[] = [];
  let inventoryValueNokOre = 0;
  for (let index = firstIndex; index <= currentIndex; index += 1) {
    const month = monthFromIndex(index);
    const item = normalized.get(index) ?? {
      month,
      addedValueNokOre: 0,
      consumedValueNokOre: 0,
      removedValueNokOre: 0,
    };
    inventoryValueNokOre = Math.max(
      0,
      inventoryValueNokOre + item.addedValueNokOre - item.consumedValueNokOre - item.removedValueNokOre,
    );
    points.push({ ...item, month, inventoryValueNokOre });
  }
  return points;
}

export function filterAccountingTimeline(
  points: AccountingPoint[],
  period: AccountingPeriod,
  currentMonth = currentAccountingMonth(),
): AccountingPoint[] {
  if (period === "all") return points;
  const currentIndex = monthIndex(currentMonth);
  if (!Number.isFinite(currentIndex)) return points;
  const startIndex = period === "year"
    ? Math.floor(currentIndex / 12) * 12
    : currentIndex - ({ "6m": 5, "12m": 11, "3y": 35 }[period]);
  return points.filter((point) => monthIndex(point.month) >= startIndex);
}
