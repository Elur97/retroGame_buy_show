import { describe, expect, it } from "vitest";
import { digitsOnly, draftToFilters, toDraft } from "./draft";
import { applyFilters, DEFAULT_FILTERS } from "./filter";
import type { Game } from "./data";

const game = (overrides: Partial<Game>): Game => ({
  id: "x",
  title: "ポケットモンスター 赤",
  platform: "GB",
  year: 1996,
  maker: "任天堂",
  genre: "RPG",
  aliases: [],
  image_url: null,
  image_credit: null,
  quotes: [],
  links: {},
  ...overrides,
});

describe("search-button draft application (regression: 検索するで何も出てこない)", () => {
  it("condition-less draft applies to the default filters and shows everything", () => {
    const result = draftToFilters(toDraft(DEFAULT_FILTERS));
    expect("filters" in result && result.filters).toEqual(DEFAULT_FILTERS);
    if ("filters" in result) {
      expect(applyFilters([game({})], result.filters, new Set())).toHaveLength(1);
    }
  });

  it("query-only draft filters by the query", () => {
    const result = draftToFilters({ ...toDraft(DEFAULT_FILTERS), query: "ポケモン" });
    if (!("filters" in result)) throw new Error("expected filters");
    const games = [game({ id: "a" }), game({ id: "b", title: "ELDEN RING" })];
    // ポケモン is not a substring of ポケットモンスター, so use the real title fragment.
    const result2 = draftToFilters({ ...toDraft(DEFAULT_FILTERS), query: "ポケット" });
    if (!("filters" in result2)) throw new Error("expected filters");
    expect(applyFilters(games, result2.filters, new Set()).map((g) => g.id)).toEqual(["a"]);
    expect(result.filters.query).toBe("ポケモン");
  });

  it("platform-only and year-only drafts apply", () => {
    const byPlatform = draftToFilters({ ...toDraft(DEFAULT_FILTERS), platform: "GB" });
    const byYear = draftToFilters({ ...toDraft(DEFAULT_FILTERS), yearFrom: "1995", yearTo: "2005" });
    if (!("filters" in byPlatform) || !("filters" in byYear)) throw new Error("expected filters");
    expect(applyFilters([game({})], byPlatform.filters, new Set())).toHaveLength(1);
    expect(applyFilters([game({})], byYear.filters, new Set())).toHaveLength(1);
  });

  it("3-digit year is a visible error, not a silent no-op filter", () => {
    const result = draftToFilters({ ...toDraft(DEFAULT_FILTERS), yearFrom: "199" });
    expect("error" in result && result.error).toContain("4桁");
  });

  it("full-width digits from a Japanese IME are folded, not dropped", () => {
    expect(digitsOnly("１９９５", 4)).toBe("1995");
    expect(digitsOnly("1995年", 4)).toBe("1995");
    expect(digitsOnly("１,０００円", 8)).toBe("1000");
  });

  it("inverted ranges are swapped on apply", () => {
    const result = draftToFilters({ ...toDraft(DEFAULT_FILTERS), yearFrom: "2005", yearTo: "1995" });
    if (!("filters" in result)) throw new Error("expected filters");
    expect(result.filters.yearFrom).toBe(1995);
    expect(result.filters.yearTo).toBe(2005);
  });
});
