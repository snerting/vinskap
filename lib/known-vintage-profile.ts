import {
  VINTAGE_AI_MANUAL_FIELD_NAMES,
  parseAiManualFields,
  type VintageAiManualFieldName,
} from "@/lib/ai-manual-overrides";

const DRINK_AI_MANUAL_FIELDS = new Set<VintageAiManualFieldName>([
  "drinkStart",
  "drinkEnd",
  "drinkExplanation",
]);

export const VINTAGE_PROFILE_AI_MANUAL_FIELDS = VINTAGE_AI_MANUAL_FIELD_NAMES.filter((field) => (
  field !== "vintage" && !DRINK_AI_MANUAL_FIELDS.has(field)
));

export type KnownVintageProfileSource = {
  foodPairingsJson: string;
  servingStyle: string;
  servingAdvice: string | null;
  aromasJson: string;
  flavorsJson: string;
  tastingNote: string | null;
  storageAdvice: string | null;
  storageTemperatureMinC: number | null;
  storageTemperatureMaxC: number | null;
  servingTemperatureMinC: number | null;
  servingTemperatureMaxC: number | null;
  profileSource: string;
  aiManualFieldsJson: string;
};

export type ClonedKnownVintageProfile = Omit<KnownVintageProfileSource, "aiManualFieldsJson"> & {
  aiManualFields: VintageAiManualFieldName[];
};

export function cloneKnownVintageProfile(source: KnownVintageProfileSource): ClonedKnownVintageProfile {
  return {
    foodPairingsJson: source.foodPairingsJson,
    servingStyle: source.servingStyle,
    servingAdvice: source.servingAdvice,
    aromasJson: source.aromasJson,
    flavorsJson: source.flavorsJson,
    tastingNote: source.tastingNote,
    storageAdvice: source.storageAdvice,
    storageTemperatureMinC: source.storageTemperatureMinC,
    storageTemperatureMaxC: source.storageTemperatureMaxC,
    servingTemperatureMinC: source.servingTemperatureMinC,
    servingTemperatureMaxC: source.servingTemperatureMaxC,
    profileSource: source.profileSource,
    aiManualFields: parseAiManualFields(source.aiManualFieldsJson, VINTAGE_AI_MANUAL_FIELD_NAMES)
      .filter((field) => VINTAGE_PROFILE_AI_MANUAL_FIELDS.includes(field)),
  };
}
