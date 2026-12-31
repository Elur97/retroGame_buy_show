import { afterEach, describe, expect, it, vi } from "vitest";
import { bundledInitial, decodeCompactShard, derivedGameId, imageCredit, isSafeUrl, loadDataset, loadInitial, sha1Hex, type Game } from "./data";

const indexBody = {
  generated_at: "2026-12-31T00:00:00Z",
  sites: [
    {
      id: "furuichi",
      name: "ふるいち（古本市場）",
      kind: "scraped",
      note: "",
      search_url_template: "https://furu1.net/kaitori/sell_game.html?keyword={kw}",
    },
  ],
  shards: [
    { platform: "FC", file: "games-fc.json", count: 1 },
    { platform: "SFC", file: "games-sfc.json", count: 0 },
  ],
};

const game = {
  id: "fc-test",
  title: "テスト",
  platform: "FC",
  year: 1990,
  maker: null,
  genre: null,
  aliases: [],
  image_url: null,
  image_credit: null,
  quotes: [],
  links: {},
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("loadDataset loading robustness", () => {
  it("reports shard progress and keeps loading when one shard fails", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("index.json")) return jsonResponse(indexBody);
      if (url.includes("games-fc.json")) return jsonResponse([game]);
      return new Response("ng", { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const progress: [number, number][] = [];
    const dataset = await loadDataset((loaded, total) => progress.push([loaded, total]));
    expect(dataset.games).toHaveLength(1);
    expect(progress[0]).toEqual([0, 2]);
    expect(progress[progress.length - 1]).toEqual([2, 2]);
  });

  it("retries the index once after a dropped connection", async () => {
    let indexCalls = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("index.json")) {
        indexCalls += 1;
        if (indexCalls === 1) throw new TypeError("Failed to fetch");
        return jsonResponse(indexBody);
      }
      return jsonResponse([game]);
    });
    vi.stubGlobal("fetch", fetchMock);
    const dataset = await loadDataset();
    expect(indexCalls).toBe(2);
    expect(dataset.games).toHaveLength(1);
  });

  it("times out a stalled shard instead of loading forever", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith("index.json")) return Promise.resolve(jsonResponse(indexBody));
      if (url.includes("games-fc.json")) return Promise.resolve(jsonResponse([game]));
      // Stalled connection: only settles when aborted.
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const promise = loadDataset();
    await vi.advanceTimersByTimeAsync(25_100);
    const dataset = await promise;
    expect(dataset.games).toHaveLength(1);
  });
});

describe("progressive first paint + versioned shard cache", () => {
  it("loads initial.json as a partial dataset with catalog metadata", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain("data/initial.json");
      expect(init?.cache).toBe("no-store");
      return jsonResponse({
        generated_at: "2026-12-31T00:00:00Z",
        sites: indexBody.sites,
        total: 15000,
        platform_counts: { FC: 659, SFC: 661 },
        makers: ["任天堂"],
        genres: ["RPG"],
        year_range: [1980, 2027],
        games: [game],
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const initial = await loadInitial();
    expect(initial?.complete).toBe(false);
    expect(initial?.total).toBe(15000);
    expect(initial?.platformCounts).toEqual({ FC: 659, SFC: 661 });
    expect(initial?.games).toHaveLength(1);
  });

  it("returns null when initial.json is missing (older deploy)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ng", { status: 404 })));
    expect(await loadInitial()).toBeNull();
  });

  it("fetches shards version-keyed and cacheable, index no-store", async () => {
    const calls: [string, RequestCache | undefined][] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init?.cache]);
      if (url.endsWith("index.json")) return jsonResponse(indexBody);
      return jsonResponse([game]);
    });
    vi.stubGlobal("fetch", fetchMock);
    const dataset = await loadDataset();
    expect(dataset.complete).toBe(true);
    const shardCalls = calls.filter(([url]) => url.includes("games-"));
    expect(shardCalls.length).toBeGreaterThan(0);
    for (const [url, cache] of shardCalls) {
      expect(url).toContain("?v=2026-12-31T00%3A00%3A00Z");
      expect(cache).toBe("force-cache");
    }
    expect(calls.find(([url]) => url.endsWith("index.json"))?.[1]).toBe("no-store");
  });

  it("bundles initial data so first paint needs no fetch", () => {
    const initial = bundledInitial();
    expect(initial).not.toBeNull();
    expect(initial?.complete).toBe(false);
    expect(initial?.total).toBeGreaterThan(0);
    expect(initial?.games.length).toBeGreaterThan(0);
    expect(initial?.games.length).toBeLessThanOrEqual(200);
  });

  it("caps shard concurrency so a weak link is not saturated", async () => {
    const manyShards = {
      ...indexBody,
      shards: Array.from({ length: 12 }, (_, i) => ({
        platform: `P${i}`,
        file: `games-p${i}.json`,
        count: 1,
      })),
    };
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("index.json")) return jsonResponse(manyShards);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return jsonResponse([game]);
    });
    vi.stubGlobal("fetch", fetchMock);
    const dataset = await loadDataset();
    expect(dataset.games).toHaveLength(1); // deduped by id
    expect(maxInFlight).toBeLessThanOrEqual(6);
    expect(maxInFlight).toBeGreaterThan(1);
  });

  it("fast-path URL check keeps the host allowlist exact", () => {
    expect(isSafeUrl("https://furu1.net/kaitori/sell_game.html?keyword=x")).toBe(true);
    expect(isSafeUrl("https://www.netoff.co.jp/img.jpg")).toBe(true);
    expect(isSafeUrl("https://furu1.net.evil.example/")).toBe(false);
    expect(isSafeUrl("https://furu1.net@evil.example/")).toBe(false);
    expect(isSafeUrl("https://evil.example/?next=furu1.net")).toBe(false);
    expect(isSafeUrl("http://furu1.net/")).toBe(false);
    expect(isSafeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeUrl("https://furu1.net:443/x")).toBe(true);
    expect(isSafeUrl("not a url")).toBe(false);
  });

  it("derives image credit from the image host", () => {
    const base = { ...game, quotes: [], links: {} } as unknown as Game;
    expect(imageCredit({ ...base, image_url: "https://www.netoff.co.jp/x.jpg", image_credit: null }))
      .toBe("画像: ネットオフ");
    expect(imageCredit({ ...base, image_url: "https://content.bookoff.co.jp/x.jpg", image_credit: null }))
      .toBe("画像: ブックオフ");
    expect(imageCredit({ ...base, image_url: null, image_credit: null })).toBeNull();
  });
});

describe("compact shard decoding", () => {
  it("sha1 matches known vectors and pipeline game ids", () => {
    expect(sha1Hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(sha1Hex("")).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
    // Real records: minor titles that the old 15,000 cap dropped.
    expect(derivedGameId("SFC", "キャプテン翼3")).toBe("g-38368de5a80b");
    expect(derivedGameId("レトロ", "キャプテン翼3 皇帝の挑戦")).toBe("g-3fb354b4d838");
  });

  it("decodes tuples, recomputes ids and rebuilds allowlisted URLs", () => {
    const games = decodeCompactShard(
      {
        p: "SFC",
        s: ["furuichi", "bookoff", "netoff"],
        g: [
          [0, "キャプテン翼3", 0, 0, 0, 0, 1, [[0, 1000, 113], [2, 1260, "0013978063"]]],
          ["sfc-test", "限定タイトル", 1995, "メーカー", "RPG", ["別名"],
           "bgoodsimages/LL/000098/0000986167LL.jpg",
           [[2, 1260, "0013978063", 1], [1, 800, "game/index_2.html"]]],
          // Malformed / hostile entries are skipped, never rendered.
          [0, "悪意あるタイトル", 0, 0, 0, 0, "!javascript:alert(1)",
           [[2, 100, "!https://evil.example/x"], [9, 100, "1"], [0, -5, 1]]],
          "not-a-tuple",
        ],
      },
      new Set(["furuichi", "bookoff", "netoff"]),
    );
    expect(games).toHaveLength(3);
    expect(games[0]).toMatchObject({
      id: "g-38368de5a80b", title: "キャプテン翼3", platform: "SFC", year: null,
    });
    expect(games[0]?.quotes[0]).toMatchObject({ site_id: "furuichi", price_yen: 1000 });
    expect(games[0]?.quotes[0]?.source_url).toContain("page=113");
    expect(games[0]?.image_url).toBe(
      "https://www.netoff.co.jp/ebimage/cmdty/0013978063.jpg",
    );
    expect(games[1]?.image_url).toBe(
      "https://content.bookoff.co.jp/goodsimages/LL/000098/0000986167LL.jpg",
    );
    expect(games[1]?.quotes[0]).toMatchObject({
      site_id: "netoff", condition: "限定版・セット等",
      source_url: "https://www.netoff.co.jp/sellcont/nid/postconf/iid/0013978063",
    });
    expect(games[1]?.quotes[1]?.source_url).toBe(
      "https://www.bookoff.co.jp/selllist/game/index_2.html",
    );
    expect(games[2]?.image_url).toBeNull();
    expect(games[2]?.quotes).toHaveLength(0);
  });

  it("rejects a shard that is not compact-shaped", () => {
    expect(() => decodeCompactShard({ nope: true }, new Set())).toThrow();
    expect(() => decodeCompactShard(null, new Set())).toThrow();
  });
});
