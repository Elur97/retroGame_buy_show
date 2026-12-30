import { describe, expect, it } from "vitest";
import type { Game } from "./data";
import { applyFilters, DEFAULT_FILTERS, normalizeSearch } from "./filter";

const game = (overrides: Partial<Game>): Game => ({
  id: "x",
  title: "ポケットモンスター 赤",
  platform: "GB",
  year: 1996,
  maker: "任天堂",
  genre: "RPG",
  aliases: ["pokemon"],
  image_url: null,
  image_credit: null,
  quotes: [],
  links: {},
  ...overrides,
});

describe("normalizeSearch", () => {
  it("folds kana, width and case", () => {
    expect(normalizeSearch("ポケモン")).toBe(normalizeSearch("ぽけもん"));
    expect(normalizeSearch("ＰＳ５")).toBe("ps5");
  });
});

describe("applyFilters", () => {
  const games = [
    game({ id: "a" }),
    game({
      id: "b",
      title: "ELDEN RING",
      platform: "PS5",
      year: 2022,
      aliases: [],
      quotes: [
        {
          site_id: "furuichi",
          site_name: "ふるいち",
          price_yen: 3000,
          condition: "通常版",
          source_title: "ELDEN RING",
          source_url: "https://furu1.net/kaitori/sell_game.html",
          fetched_at: "2026-12-30T00:00:00Z",
        },
      ],
    }),
  ];

  it("searches by alias and kana", () => {
    expect(applyFilters(games, { ...DEFAULT_FILTERS, query: "ぽけっと" }, new Set())).toHaveLength(1);
    expect(applyFilters(games, { ...DEFAULT_FILTERS, query: "pokemon" }, new Set())[0]?.id).toBe("a");
  });

  it("filters by price and sorts by price desc", () => {
    const result = applyFilters(games, { ...DEFAULT_FILTERS, onlyPriced: true }, new Set());
    expect(result.map((g) => g.id)).toEqual(["b"]);
  });

  it("keeps unknown-year records unless a year filter is set", () => {
    const unknown = [game({ id: "c", year: null, maker: null, genre: null })];
    expect(applyFilters(unknown, DEFAULT_FILTERS, new Set())).toHaveLength(1);
    expect(
      applyFilters(unknown, { ...DEFAULT_FILTERS, yearFrom: 1990 }, new Set()),
    ).toHaveLength(0);
  });
});

import { filtersFromSearchParams, filtersToSearchParams, normalizeFilters } from "./filter";

describe("edge cases", () => {
  const games = [
    game({ id: "a" }),
    game({
      id: "b", title: "ELDEN RING", platform: "PS5", year: 2022, aliases: [],
      quotes: [{ site_id: "furuichi", site_name: "ふるいち", price_yen: 3000, condition: "通常版", source_title: "ELDEN RING", source_url: "https://furu1.net/kaitori/sell_game.html", fetched_at: "2026-12-30T00:00:00Z" }],
    }),
    game({ id: "c", title: "クロノ・トリガー", platform: "SFC", year: null, maker: null, genre: null, aliases: [] }),
  ];

  it("trims and folds search input", () => {
    expect(applyFilters(games, { ...DEFAULT_FILTERS, query: "  ぽけっと　もんすたー " }, new Set())).toHaveLength(1);
    expect(applyFilters(games, { ...DEFAULT_FILTERS, query: "ＰＯＫＥＭＯＮ" }, new Set())).toHaveLength(1);
    expect(applyFilters(games, { ...DEFAULT_FILTERS, query: "!!!🎮" }, new Set())).toHaveLength(0);
    expect(applyFilters(games, { ...DEFAULT_FILTERS, query: "あ".repeat(500) }, new Set())).toHaveLength(0);
    expect(applyFilters(games, { ...DEFAULT_FILTERS, query: "" }, new Set())).toHaveLength(3);
  });

  it("swaps inverted year/price ranges instead of returning nothing", () => {
    expect(applyFilters(games, { ...DEFAULT_FILTERS, yearFrom: 2025, yearTo: 2020 }, new Set()).map((g) => g.id)).toEqual(["b"]);
    expect(applyFilters(games, { ...DEFAULT_FILTERS, priceMin: 5000, priceMax: 1000 }, new Set()).map((g) => g.id)).toEqual(["b"]);
    expect(normalizeFilters({ ...DEFAULT_FILTERS, priceMin: -100 }).priceMin).toBe(0);
  });

  it("combines multiple conditions", () => {
    const f = { ...DEFAULT_FILTERS, platform: "PS5", site: "furuichi", yearFrom: 2020, priceMax: 5000, onlyPriced: true };
    expect(applyFilters(games, f, new Set()).map((g) => g.id)).toEqual(["b"]);
    expect(applyFilters(games, { ...f, maker: "セガ" }, new Set())).toHaveLength(0);
    expect(applyFilters(games, { ...DEFAULT_FILTERS, onlyFavorites: true }, new Set(["c"])).map((g) => g.id)).toEqual(["c"]);
  });

  it("round-trips filters through the URL, including favorites", () => {
    const f = { ...DEFAULT_FILTERS, query: "クロノ", platform: "SFC", onlyFavorites: true, onlyPriced: true, sort: "title" as const };
    expect(filtersFromSearchParams(filtersToSearchParams(f))).toEqual(f);
  });

  it("ignores invalid URL parameters", () => {
    const f = filtersFromSearchParams(new URLSearchParams("y1=&y2=abc&p1=-5&sort=bogus&priced=yes"));
    expect(f.yearFrom).toBeNull();
    expect(f.yearTo).toBeNull();
    expect(f.priceMin).toBe(0);
    expect(f.sort).toBe(DEFAULT_FILTERS.sort);
    expect(f.onlyPriced).toBe(false);
    expect(applyFilters(games, filtersFromSearchParams(new URLSearchParams("platform=存在しない機種")), new Set())).toHaveLength(0);
  });

  it("sorts with unpriced/unknown-year last", () => {
    expect(applyFilters(games, { ...DEFAULT_FILTERS, sort: "price-asc" }, new Set())[0]?.id).toBe("b");
    expect(applyFilters(games, { ...DEFAULT_FILTERS, sort: "year-asc" }, new Set()).at(-1)?.id).toBe("c");
  });
});
