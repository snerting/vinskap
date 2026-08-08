import type { WineCandidate } from "./wine-identification";

export type InventoryWineForMatch = {
  vintageId: string;
  name: string;
  producer: string | null;
  vintage: string;
  country?: string | null;
  region?: string | null;
  availableCount: number;
};

export type RankedInventoryWine<T extends InventoryWineForMatch> = {
  wine: T;
  score: number;
};

function normalized(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("nb-NO")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function comparableTextScore(left: string | null | undefined, right: string | null | undefined, exact: number): number {
  const first = normalized(left);
  const second = normalized(right);
  if (!first || !second) return 0;
  if (first === second) return exact;
  if (first.includes(second) || second.includes(first)) return Math.max(2, exact - 3);

  const firstTokens = new Set(first.split(" ").filter((token) => token.length > 2));
  const secondTokens = new Set(second.split(" ").filter((token) => token.length > 2));
  if (!firstTokens.size || !secondTokens.size) return 0;
  const shared = [...firstTokens].filter((token) => secondTokens.has(token)).length;
  return Math.max(0, Math.min(exact - 4, shared * 2));
}

function candidateScore<T extends InventoryWineForMatch>(wine: T, candidate: WineCandidate): number {
  const nameScore = comparableTextScore(wine.name, candidate.name, 12);
  const producerScore = comparableTextScore(wine.producer, candidate.producer, 6);
  if (nameScore < 2) return Number.NEGATIVE_INFINITY;

  let score = nameScore + producerScore;
  score += comparableTextScore(wine.country, candidate.country, 2);
  score += comparableTextScore(wine.region, candidate.region ?? candidate.appellation, 2);

  if (candidate.vintageYear != null && /^\d{4}$/.test(wine.vintage)) {
    score += String(candidate.vintageYear) === wine.vintage ? 8 : -8;
  }
  return score;
}

export function rankInventoryWineMatches<T extends InventoryWineForMatch>(
  wines: T[],
  candidates: WineCandidate[],
): Array<RankedInventoryWine<T>> {
  return wines
    .filter((wine) => wine.availableCount > 0)
    .map((wine) => ({
      wine,
      score: candidates.reduce((best, candidate) => Math.max(best, candidateScore(wine, candidate)), Number.NEGATIVE_INFINITY),
    }))
    .filter((match) => match.score >= 7)
    .sort((left, right) => right.score - left.score || right.wine.availableCount - left.wine.availableCount || left.wine.name.localeCompare(right.wine.name, "nb-NO"));
}
