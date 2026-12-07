// Discord displays at most 25 choices. Keep incoming order within each rank.
export function rankedChoices<T>(
  entries: Iterable<T>,
  rank: (entry: T) => 0 | 1 | 2 | undefined,
) {
  const groups: [T[], T[], T[]] = [[], [], []];
  for (const entry of entries) {
    const priority = rank(entry);
    if (priority !== undefined && groups[priority].length < 25)
      groups[priority].push(entry);
    if (groups[0].length === 25) break;
  }
  return groups.flat().slice(0, 25);
}
