import { afterEach, describe, expect, it, vi } from "vitest";
import { bundledInitial, imageCredit, isSafeUrl, loadDataset, loadInitial, type Game } from "./data";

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
      .toBe("画像: ブックオフ宅配買取");
    expect(imageCredit({ ...base, image_url: null, image_credit: null })).toBeNull();
  });
});
