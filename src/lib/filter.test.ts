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
