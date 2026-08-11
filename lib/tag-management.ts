export type TagFilter = "all" | "used" | "unused";
export type TagSort = "name" | "usage";

export type TagListItem = {
  id: string;
  name: string;
  wineCount: number;
};

const norwegianTagCollator = new Intl.Collator("nb-NO", { sensitivity: "base", numeric: true });

export function normalizeTagQuery(value: string): string {
  return value.trim().toLocaleLowerCase("nb-NO");
}

export function tagNamesMatch(left: string, right: string): boolean {
  return normalizeTagQuery(left) === normalizeTagQuery(right);
}

export function countTags(tags: readonly TagListItem[]): { total: number; used: number; unused: number } {
  const used = tags.filter((tag) => tag.wineCount > 0).length;
  return { total: tags.length, used, unused: tags.length - used };
}

export function filterAndSortTags<T extends TagListItem>(
  tags: readonly T[],
  query: string,
  filter: TagFilter,
  sort: TagSort,
): T[] {
  const normalizedQuery = normalizeTagQuery(query);
  return tags
    .filter((tag) => !normalizedQuery || normalizeTagQuery(tag.name).includes(normalizedQuery))
    .filter((tag) => filter === "all" || (filter === "used" ? tag.wineCount > 0 : tag.wineCount === 0))
    .sort((left, right) => {
      if (sort === "usage" && left.wineCount !== right.wineCount) return right.wineCount - left.wineCount;
      return norwegianTagCollator.compare(left.name, right.name);
    });
}

export function orderTagsForPicker<T extends TagListItem>(tags: readonly T[], selectedTagIds: readonly string[]): T[] {
  const selected = new Set(selectedTagIds);
  return [...tags].sort((left, right) => {
    const selectionOrder = Number(selected.has(right.id)) - Number(selected.has(left.id));
    return selectionOrder || norwegianTagCollator.compare(left.name, right.name);
  });
}
