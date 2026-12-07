export const PAGE_SIZE = 10;

export function pageRange(page: number, length: number) {
  const first = page * PAGE_SIZE + 1;
  return length === 1 ? String(first) : `${first}–${first + length - 1}`;
}
