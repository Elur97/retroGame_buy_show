import { describe, expect, it } from "vitest";
import type { Game } from "./data";
import { dedupeGames, parseHistory, shardIndexSchema, siteSchema } from "./data";
import {
  applyFilters,
  DEFAULT_FILTERS,
  filtersFromSearchParams,
  MAX_PRICE,
  MAX_QUERY_LENGTH,
  normalizeFilters,
} from "./filter";
import { pagerSlots } from "./pager";
import { parseStoredStringArray, safeStorageGet, safeStorageSet } from "./storage";

const game = (overrides: Partial<Game>): Game => ({
  id: "x",
  title: "タイトル",
  platform: "Switch",
  year: 2020,
  maker: null,
  genre: null,
  aliases: [],
  image_url: null,
  image_credit: null,
  quotes: [],
  links: {},
  ...overrides,
});

describe("abusive numeric / query input", () => {
  it("turns NaN and Infinity into null instead of poisoning filters", () => {
    const f = normalizeFilters({
      ...DEFAULT_FILTERS,
      yearFrom: Number.NaN,
      yearTo: Number.POSITIVE_INFINITY,
      priceMin: Number.NEGATIVE_INFINITY,
      priceMax: Number.NaN,
    });
    expect(f.yearFrom).toBeNull();
    expect(f.yearTo).toBeNull();
    expect(f.priceMin).toBeNull();
    expect(f.priceMax).toBeNull();
    expect(applyFilters([game({})], f, new Set())).toHaveLength(1);
  });

  it("clamps absurd magnitudes to the input digit caps", () => {
    const f = normalizeFilters({
      ...DEFAULT_FILTERS,
      yearFrom: 99999999,
      priceMax: 10 ** 30,
    });
    expect(f.yearFrom).toBe(9999);
    expect(f.priceMax).toBe(MAX_PRICE);
  });

  it("caps query length so share URLs stay sane", () => {
    const f = normalizeFilters({ ...DEFAULT_FILTERS, query: "あ".repeat(10000) });
    expect(f.query.length).toBe(MAX_QUERY_LENGTH);
  });

  it("treats XSS / SQL / regex strings as literal search text", () => {
    const games = [game({ id: "a", title: "ポケモン" })];
    for (const q of ["<script>alert(1)</script>", "' OR 1=1 --", ".*", "[a-", "🎮🎮", "　　"]) {
      expect(() => applyFilters(games, { ...DEFAULT_FILTERS, query: q }, new Set())).not.toThrow();
    }
    expect(applyFilters(games, { ...DEFAULT_FILTERS, query: "<script>" }, new Set())).toHaveLength(0);
  });

  it("ignores duplicate and page parameters deterministically", () => {
    const f = filtersFromSearchParams(
      new URLSearchParams("platform=PS5&platform=FC&page=99999&page=-1&page=abc"),
    );
    expect(f.platform).toBe("PS5");
    const g = filtersFromSearchParams(new URLSearchParams("y1=1e999&p1=99999999999999999999"));
    expect(g.yearFrom).toBeNull();
    expect(g.priceMin).toBe(MAX_PRICE);
  });
});

describe("pagerSlots abuse", () => {
  it("survives NaN, Infinity and negative inputs", () => {
    expect(pagerSlots(Number.NaN, Number.NaN)).toEqual([1]);
    expect(pagerSlots(1, Number.POSITIVE_INFINITY)).toEqual([1]);
    expect(pagerSlots(-5, -3)).toEqual([1]);
    expect(pagerSlots(2.9, 10.7)).toContain(2);
  });
});

describe("storage abuse", () => {
  it("parses corrupted, duplicated and oversized stored arrays safely", () => {
    expect(parseStoredStringArray("{broken")).toEqual([]);
    expect(parseStoredStringArray('{"a":1}')).toEqual([]);
    expect(parseStoredStringArray('["a","a","b",123,null,""]')).toEqual(["a", "b"]);
    expect(parseStoredStringArray(JSON.stringify(Array(10000).fill("x")))).toEqual(["x"]);
    const many = Array.from({ length: 5000 }, (_, i) => `id-${i}`);
    expect(parseStoredStringArray(JSON.stringify(many)).length).toBeLessThanOrEqual(2000);
  });

  it("never throws when storage itself throws", () => {
    const throwing = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("quota"); },
    };
    expect(safeStorageGet("k", throwing)).toBeNull();
    expect(safeStorageSet("k", "v", throwing)).toBe(false);
    expect(safeStorageGet("k", null)).toBeNull();
    expect(safeStorageSet("k", "v", null)).toBe(false);
  });
});

describe("dataset abuse", () => {
  it("rejects javascript: search templates and path-traversal shards", () => {
    const site = { id: "x", name: "x", kind: "link-only" as const, note: "" };
    expect(siteSchema.safeParse({ ...site, search_url_template: "javascript:alert(1)" }).success).toBe(false);
    expect(siteSchema.safeParse({ ...site, search_url_template: "https://evil.example/?q={kw}" }).success).toBe(false);
    expect(siteSchema.safeParse({ ...site, search_url_template: "https://www.amazon.co.jp/s?k={kw}" }).success).toBe(true);
    const index = { generated_at: "x", sites: [], shards: [{ platform: "PS5", file: "../secret.json", count: 1 }] };
    expect(shardIndexSchema.safeParse(index).success).toBe(false);
  });

  it("dedupes game ids and per-site quotes", () => {
    const quote = { site_id: "netoff", price_yen: 100, source_url: "https://www.netoff.co.jp/x" };
    const games = dedupeGames([
      game({ id: "a", quotes: [quote, quote] }),
      game({ id: "a", title: "重複" }),
      game({ id: "b" }),
    ]);
    expect(games.map((g) => g.id)).toEqual(["a", "b"]);
    expect(games[0]?.quotes).toHaveLength(1);
  });

  it("degrades malformed history to empty", () => {
    expect(parseHistory("{broken")).toEqual({});
    expect(parseHistory({ a: "notarray" })).toEqual({});
    expect(parseHistory({ a: [{ site_id: "netoff", price_yen: -5, fetched_at: "x" }] })).toEqual({});
    expect(
      parseHistory({ a: [{ site_id: "netoff", price_yen: 100, fetched_at: "2026-12-31" }] }).a,
    ).toHaveLength(1);
  });
});
