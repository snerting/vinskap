export const FOOD_PAIRING_OPTIONS = [
  { value: "red_meat", label: "Rødt kjøtt" },
  { value: "poultry", label: "Fugl" },
  { value: "pork", label: "Svin" },
  { value: "game", label: "Vilt" },
  { value: "fish", label: "Fisk" },
  { value: "shellfish", label: "Skalldyr" },
  { value: "vegetables", label: "Grønnsaker" },
  { value: "cheese", label: "Ost" },
  { value: "charcuterie", label: "Spekemat" },
  { value: "pasta", label: "Pasta" },
  { value: "pizza", label: "Pizza" },
  { value: "spicy_food", label: "Sterk mat" },
  { value: "dessert", label: "Dessert" },
] as const;

export type FoodPairing = typeof FOOD_PAIRING_OPTIONS[number]["value"];

export const FOOD_PAIRING_VALUES = FOOD_PAIRING_OPTIONS.map((option) => option.value) as FoodPairing[];

const FOOD_PAIRING_SET = new Set<string>(FOOD_PAIRING_VALUES);

export const SERVING_STYLE_VALUES = ["without_food", "with_or_without_food", "with_food", "unknown"] as const;
export type ServingStyle = typeof SERVING_STYLE_VALUES[number];

export const SERVING_STYLE_COPY: Record<ServingStyle, { label: string; description: string }> = {
  without_food: {
    label: "Fin uten mat",
    description: "Vinen egner seg godt som et glass alene.",
  },
  with_or_without_food: {
    label: "Med eller uten mat",
    description: "Vinen fungerer både alene og sammen med mat.",
  },
  with_food: {
    label: "Best med mat",
    description: "Vinen kommer best til sin rett sammen med mat.",
  },
  unknown: {
    label: "Servering ikke vurdert",
    description: "Det finnes ikke nok informasjon om servering uten mat.",
  },
};

export function normalizeFoodPairings(value: unknown): FoodPairing[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(String).filter((item): item is FoodPairing => FOOD_PAIRING_SET.has(item)))].slice(0, FOOD_PAIRING_VALUES.length);
}

export function normalizeServingStyle(value: unknown): ServingStyle {
  return SERVING_STYLE_VALUES.includes(value as ServingStyle) ? value as ServingStyle : "unknown";
}

export function canDrinkWithoutFood(style: ServingStyle): boolean {
  return style === "without_food" || style === "with_or_without_food";
}

export function matchesFoodFilters(
  foodPairings: FoodPairing[],
  servingStyle: ServingStyle,
  selectedPairings: FoodPairing[],
  withoutFood: boolean,
): boolean {
  return selectedPairings.every((pairing) => foodPairings.includes(pairing))
    && (!withoutFood || canDrinkWithoutFood(servingStyle));
}
