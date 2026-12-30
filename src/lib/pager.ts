/** Fixed-slot pagination: for 7+ pages the slot count is always 7
 *  (first, window, last, with "…" filling gaps), so moving between pages
 *  never changes the number or position of buttons. Combined with fixed
 *  button widths in CSS, the pager stays on one line and nothing shifts. */
export type PagerSlot = number | "…";

export function pagerSlots(current: number, pageCount: number): PagerSlot[] {
  // NaN / Infinity / negative inputs (crafted URLs, rapid state churn)
  // degrade to a single page instead of throwing on Array length.
  if (!Number.isFinite(pageCount) || pageCount < 1) return [1];
  pageCount = Math.floor(pageCount);
  if (!Number.isFinite(current)) current = 1;
  current = Math.floor(current);
  if (pageCount <= 7) {
    return Array.from({ length: Math.max(1, pageCount) }, (_, i) => i + 1);
  }
  const page = Math.min(Math.max(1, current), pageCount);
  if (page <= 4) return [1, 2, 3, 4, 5, "…", pageCount];
  if (page >= pageCount - 3) {
    return [1, "…", pageCount - 4, pageCount - 3, pageCount - 2, pageCount - 1, pageCount];
  }
  return [1, "…", page - 1, page, page + 1, "…", pageCount];
}
