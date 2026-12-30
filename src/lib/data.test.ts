import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDataset } from "./data";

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
      if (url.endsWith("games-fc.json")) return jsonResponse([game]);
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
      if (url.endsWith("games-fc.json")) return Promise.resolve(jsonResponse([game]));
      // Stalled connection: only settles when aborted.
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const promise = loadDataset();
    await vi.advanceTimersByTimeAsync(25_000);
    const dataset = await promise;
    expect(dataset.games).toHaveLength(1);
  });
});
