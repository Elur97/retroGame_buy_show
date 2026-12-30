import { z } from "zod";

/** Scraped data is untrusted input: validate shape and URL hosts with zod. */
const ALLOWED_HOSTS = new Set([
  "furu1.net",
    "www.furu1.net",
  "www.bookoff.co.jp",
  "sell.bookoff.co.jp",
  "content.bookoff.co.jp",
  "www.netoff.co.jp",
  "www.suruga-ya.jp",
  "www.amazon.co.jp",
  "buy.geo-online.co.jp",
  "e-trader.jp",
  "search.rakuten.co.jp",
]);

const safeUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}, "unsafe URL");

export const quoteSchema = z.object({
  site_id: z.string(),
  site_name: z.string().nullable().optional(),
  price_yen: z.number().int().nonnegative(),
  condition: z.string().optional(),
  source_title: z.string().nullable().optional(),
  source_url: safeUrl,
  fetched_at: z.string().nullable().optional(),
});

export const gameSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  platform: z.string(),
  year: z.number().int().min(1970).max(2100).nullable().default(null),
  maker: z.string().nullable().default(null),
  genre: z.string().nullable().default(null),
  aliases: z.array(z.string()).default([]),
  image_url: safeUrl.nullable().default(null),
  image_credit: z.string().nullable().default(null),
  quotes: z.array(quoteSchema).default([]),
  links: z.record(z.string(), safeUrl).default({}),
});

/** Search templates become hrefs, so they get the same host allowlist as
 *  every other URL: a javascript: template must never reach the DOM. */
const safeSearchTemplate = z.string().refine((value) => {
  try {
    const url = new URL(value.replace("{kw}", "test"));
    return url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}, "unsafe search URL template");

export const siteSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["scraped", "link-only"]),
  note: z.string(),
  search_url_template: safeSearchTemplate,
});

export const datasetSchema = z.object({
  generated_at: z.string(),
  sites: z.array(siteSchema),
  games: z.array(gameSchema),
});

export type Game = z.infer<typeof gameSchema>;
export type Quote = z.infer<typeof quoteSchema>;
export type Site = z.infer<typeof siteSchema>;

/**
 * A dataset may be partial: the lightweight initial.json (top titles +
 * whole-catalog metadata) renders first while the full shards stream in
 * behind it. `complete: false` means search results are not final yet.
 */
export interface Dataset {
  generated_at: string;
  sites: Site[];
  games: Game[];
  complete?: boolean;
  /** Whole-catalog facts, present on the partial initial dataset so the
   *  HUD / platform shelf / filter options are correct from first paint. */
  total?: number;
  platformCounts?: Record<string, number>;
  makers?: string[];
  genres?: string[];
  yearRange?: [number, number] | null;
}

/** Package-image credit is derivable from the image host, so the shipped
 *  JSON omits the repeated credit string (11k copies) and we rebuild it. */
const IMAGE_CREDITS: Record<string, string> = {
  "www.netoff.co.jp": "画像: ネットオフ",
  "content.bookoff.co.jp": "画像: ブックオフ宅配買取",
  "www.bookoff.co.jp": "画像: ブックオフ公式リスト",
};

export function imageCredit(game: Game): string | null {
  if (game.image_credit) return game.image_credit;
  if (!game.image_url) return null;
  try {
    return IMAGE_CREDITS[new URL(game.image_url).hostname] ?? null;
  } catch {
    return null;
  }
}

export const shardIndexSchema = z.object({
  generated_at: z.string(),
  sites: datasetSchema.shape.sites,
  shards: z.array(
    z.object({
      platform: z.string(),
      // Shard names are plain filenames; path traversal never loads.
      file: z.string().regex(/^games-[a-z0-9-]+\.json$/),
      count: z.number(),
    }),
  ),
});

/** Duplicate ids / duplicate per-site quotes would break React keys and
 *  make favorites ambiguous; first occurrence wins. */
export function dedupeGames(games: Game[]): Game[] {
  const seen = new Set<string>();
  const result: Game[] = [];
  for (const game of games) {
    if (seen.has(game.id)) continue;
    seen.add(game.id);
    const quoteSites = new Set<string>();
    const quotes = game.quotes.filter((q) => {
      if (quoteSites.has(q.site_id)) return false;
      quoteSites.add(q.site_id);
      return true;
    });
    result.push(quotes.length === game.quotes.length ? game : { ...game, quotes });
  }
  return result;
}

/** A stalled connection must not leave the loading screen up forever:
 *  every request gets an abort timeout, and the index is retried once.
 *  Freshness vs speed: the tiny index/initial files are always fetched
 *  with no-store so a reload sees the newest dataset, while the big
 *  shards carry ?v=<generated_at> and may come from the HTTP cache —
 *  a regenerated dataset has a new version, so cached shards can never
 *  be stale prices, they are simply the same immutable bytes. */
async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  cache: RequestCache = "no-store",
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { cache, signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("通信がタイムアウトしました。電波の良い場所でもう一度お試しください");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchIndex(url: string): Promise<Response> {
  try {
    return await fetchWithTimeout(url, 15_000);
  } catch {
    // One retry: a single dropped connection should not blank the site.
    return fetchWithTimeout(url, 15_000);
  }
}

const versioned = (url: string, version: string) =>
  `${url}?v=${encodeURIComponent(version)}`;

export const initialSchema = z.object({
  generated_at: z.string(),
  sites: z.array(siteSchema),
  total: z.number().int().nonnegative().max(1_000_000),
  platform_counts: z.record(z.string(), z.number().int().nonnegative()),
  makers: z.array(z.string()).max(10_000),
  genres: z.array(z.string()).max(10_000),
  year_range: z.tuple([z.number().int(), z.number().int()]).nullable(),
  // Top titles only; a bloated "initial" would defeat its purpose.
  games: z.array(gameSchema).max(200),
});

/**
 * First paint data: HUD top title, featured titles and the first list
 * page (price-desc) plus whole-catalog counts/options, in ~25KB instead
 * of waiting for all 30 shards (~7.4MB). Returns null when unavailable
 * (older deploy) so the caller falls back to the full load alone.
 */
export async function loadInitial(): Promise<Dataset | null> {
  try {
    const response = await fetchIndex(`${import.meta.env.BASE_URL}data/initial.json`);
    if (!response.ok) return null;
    const initial = initialSchema.parse(await response.json());
    return {
      generated_at: initial.generated_at,
      sites: initial.sites,
      games: dedupeGames(initial.games),
      complete: false,
      total: initial.total,
      platformCounts: initial.platform_counts,
      makers: initial.makers,
      genres: initial.genres,
      yearRange: initial.year_range,
    };
  } catch {
    return null;
  }
}

/**
 * The dataset is sharded by platform (data/index.json + data/games-*.json)
 * so no single file is huge and shards download/cache in parallel.
 * Falls back to a monolithic games.json for older builds.
 * The index is no-store (always the newest dataset); shards are
 * version-keyed and cacheable, so repeat visits skip the ~7.4MB
 * download while a regenerated dataset still appears on reload.
 * onProgress reports settled shards so the UI can show that loading
 * is actually advancing on slow connections.
 */
export async function loadDataset(
  onProgress?: (loaded: number, total: number) => void,
): Promise<Dataset> {
  const base = `${import.meta.env.BASE_URL}data/`;
  const indexResponse = await fetchIndex(`${base}index.json`);
  if (indexResponse.ok) {
    const index = shardIndexSchema.parse(await indexResponse.json());
    let settledCount = 0;
    onProgress?.(0, index.shards.length);
    // One broken shard must not blank the whole site: keep what loaded.
    const settled = await Promise.allSettled(
      index.shards.map(async (shard) => {
        try {
          const response = await fetchWithTimeout(
            versioned(`${base}${shard.file}`, index.generated_at),
            25_000,
            "force-cache",
          );
          if (!response.ok) throw new Error(`${shard.file}: HTTP ${response.status}`);
          return z.array(gameSchema).parse(await response.json());
        } finally {
          settledCount += 1;
          onProgress?.(settledCount, index.shards.length);
        }
      }),
    );
    const shardGames = settled
      .filter((r): r is PromiseFulfilledResult<z.infer<typeof gameSchema>[]> => r.status === "fulfilled")
      .map((r) => r.value);
    if (shardGames.length === 0) throw new Error("データシャードを読み込めませんでした");
    return {
      generated_at: index.generated_at,
      sites: index.sites,
      games: dedupeGames(shardGames.flat()),
      complete: true,
    };
  }
  const response = await fetchWithTimeout(`${base}games.json`, 25_000);
  if (!response.ok) throw new Error(`games.json: HTTP ${response.status}`);
  const dataset = datasetSchema.parse(await response.json());
  return { ...dataset, games: dedupeGames(dataset.games), complete: true };
}

export type PriceHistory = Record<
  string,
  { site_id: string; price_yen: number; fetched_at: string }[]
>;

const historySchema = z.record(
  z.string(),
  z.array(
    z.object({
      site_id: z.string(),
      price_yen: z.number().int().nonnegative(),
      fetched_at: z.string(),
    }),
  ),
);

/** Malformed history degrades to "no history", never a render crash. */
export function parseHistory(value: unknown): PriceHistory {
  const parsed = historySchema.safeParse(value);
  if (!parsed.success) return {};
  const result: PriceHistory = {};
  for (const [id, points] of Object.entries(parsed.data)) {
    result[id] = points.slice(-100);
  }
  return result;
}

export async function loadHistory(version?: string): Promise<PriceHistory> {
  try {
    const url = `${import.meta.env.BASE_URL}data/history.json`;
    const response = version
      ? await fetchWithTimeout(versioned(url, version), 15_000, "force-cache")
      : await fetchWithTimeout(url, 15_000);
    if (!response.ok) return {};
    return parseHistory(await response.json());
  } catch {
    return {};
  }
}
