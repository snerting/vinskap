export const PRODUCT_AI_MANUAL_FIELD_NAMES = [
  "name",
  "producer",
  "barcode",
  "wineType",
  "country",
  "region",
  "grapes",
  "sourceUrl",
] as const;

export type ProductAiManualFieldName = typeof PRODUCT_AI_MANUAL_FIELD_NAMES[number];

export const VINTAGE_AI_MANUAL_FIELD_NAMES = [
  "vintage",
  "drinkStart",
  "drinkEnd",
  "drinkExplanation",
  "foodPairings",
  "servingStyle",
  "servingAdvice",
  "aromas",
  "flavors",
  "tastingNote",
  "storageAdvice",
  "storageTemperatureMinC",
  "storageTemperatureMaxC",
  "servingTemperatureMinC",
  "servingTemperatureMaxC",
] as const;

export type VintageAiManualFieldName = typeof VINTAGE_AI_MANUAL_FIELD_NAMES[number];

type EditableRecord<FieldName extends string> = Partial<Record<FieldName, unknown>>;

export function parseAiManualFields<const FieldName extends string>(
  value: string | null | undefined,
  allowedFields: readonly FieldName[],
): FieldName[] {
  if (!value) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const allowed = new Set<string>(allowedFields);
  return [...new Set(parsed.filter((field): field is FieldName => (
    typeof field === "string" && allowed.has(field)
  )))];
}

export function appendChangedAiManualFields<const FieldName extends string>({
  existingFields,
  allowedFields,
  stored,
  submitted,
  aiGenerated,
}: {
  existingFields: readonly FieldName[];
  allowedFields: readonly FieldName[];
  stored: EditableRecord<FieldName>;
  submitted: EditableRecord<FieldName>;
  aiGenerated: boolean;
}): FieldName[] {
  const result = [...new Set(existingFields)];
  if (!aiGenerated) return result;

  const overridden = new Set<FieldName>(result);
  for (const field of allowedFields) {
    if (!Object.prototype.hasOwnProperty.call(submitted, field)) continue;
    if (comparableValue(stored[field]) === comparableValue(submitted[field])) continue;
    if (!overridden.has(field)) {
      overridden.add(field);
      result.push(field);
    }
  }
  return result;
}

export function isFieldManuallyOverridden<FieldName extends string>(
  fields: readonly FieldName[],
  field: FieldName,
): boolean {
  return fields.includes(field);
}

function comparableValue(value: unknown): string {
  return JSON.stringify(normalizeComparableValue(value)) ?? "undefined";
}

function normalizeComparableValue(value: unknown): unknown {
  if (value == null) return null;
  if (typeof value === "string") return value.trim() || null;
  if (Array.isArray(value)) return value.map(normalizeComparableValue);
  if (typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, normalizeComparableValue(entry)]),
  );
}
