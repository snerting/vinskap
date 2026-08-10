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

