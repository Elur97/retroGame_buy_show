import { describe, expect, it } from "vitest";
import { pagerSlots } from "./pager";

describe("pagerSlots", () => {
  it("always returns 7 slots for many pages, whatever the current page", () => {
    for (let page = 1; page <= 300; page++) {
      expect(pagerSlots(page, 300)).toHaveLength(7);
    }
  });

  it("keeps first and last page reachable and includes the current page", () => {
    for (let page = 1; page <= 300; page++) {
      const slots = pagerSlots(page, 300);
      expect(slots[0]).toBe(1);
      expect(slots[6]).toBe(300);
      expect(slots).toContain(page);
    }
  });

  it("has no duplicate page numbers", () => {
    for (let page = 1; page <= 50; page++) {
      const numbers = pagerSlots(page, 50).filter((s) => typeof s === "number");
      expect(new Set(numbers).size).toBe(numbers.length);
    }
  });

  it("shows every page when there are few", () => {
    expect(pagerSlots(1, 1)).toEqual([1]);
    expect(pagerSlots(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pagerSlots(7, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("clamps out-of-range current pages", () => {
    expect(pagerSlots(0, 300)).toContain(1);
    expect(pagerSlots(999, 300)).toContain(300);
  });
});
