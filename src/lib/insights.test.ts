import { describe, expect, it } from "vitest";
import type { Game } from "./data";
import { bestPriceTotal, hudInsights, relatedGames, sellSiteTotals, sortPlatforms } from "./insights";

const game = (partial: Partial<Game>): Game => ({
  id: "x", title: "タイトル", platform: "Switch", year: null, maker: null,
  genre: null, aliases: [], image_url: null, image_credit: null, quotes: [], links: {},
  ...partial,
});
const quote = (site_id: string, price_yen: number) => ({
  site_id, price_yen, source_url: "https://www.netoff.co.jp/x",
});

describe("hudInsights", () => {
  it("picks top software", () => {
    const games = [
      game({ id: "a", title: "レアソフト", quotes: [quote("netoff", 5000), quote("furuichi", 1000)] }),
      game({ id: "b", title: "PS5 本体", quotes: [quote("furuichi", 90000)] }),
      game({ id: "c", title: "普通", quotes: [quote("netoff", 300)] }),
    ];
    const hud = hudInsights(games);
    expect(hud.top?.id).toBe("a");
  });
});

describe("sellSiteTotals", () => {
  it("totals per site and counts missing quotes", () => {
    const games = [
      game({ id: "a", quotes: [quote("netoff", 1000), quote("furuichi", 800)] }),
      game({ id: "b", quotes: [quote("netoff", 500)] }),
    ];
    expect(sellSiteTotals(games, ["netoff", "furuichi"])).toEqual([
      { siteId: "netoff", isReference: false, total: 1500, pricedCount: 2, missingCount: 0 },
      { siteId: "furuichi", isReference: false, total: 800, pricedCount: 1, missingCount: 1 },
    ]);
    expect(bestPriceTotal(games)).toBe(1500);
  });

  it("keeps the reference row last and out of best-price totals", () => {
    const games = [
      game({ id: "a", quotes: [quote("netoff", 1000), quote("bookoff-takuhai", 9000)] }),
    ];
    const rows = sellSiteTotals(games, ["bookoff-takuhai", "netoff"]);
    expect(rows.map((r) => r.siteId)).toEqual(["netoff", "bookoff-takuhai"]);
    expect(rows[1]?.isReference).toBe(true);
    expect(bestPriceTotal(games)).toBe(1000);
    expect(hudInsights(games).top?.id).toBe("a");
  });
});

describe("relatedGames / sortPlatforms", () => {
  it("prefers same series head-word", () => {
    const target = game({ id: "t", title: "ゼルダの伝説 ブレス", maker: "任天堂" });
    const games = [
      target,
      game({ id: "s", title: "ゼルダの伝説 ティアーズ", maker: "任天堂", quotes: [quote("netoff", 100)] }),
      game({ id: "o", title: "別ゲー", maker: "任天堂", quotes: [quote("netoff", 9999)] }),
    ];
    expect(relatedGames(games, target)[0]?.id).toBe("s");
  });
  it("orders platforms newest first", () => {
    expect(sortPlatforms(["Switch", "FC", "PS5", "SFC", "Switch 2"])).toEqual([
      "Switch 2", "PS5", "Switch", "SFC", "FC",
    ]);
  });
});
