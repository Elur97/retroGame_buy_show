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
export type Dataset = z.infer<typeof datasetSchema>;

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

/**
 * The dataset is sharded by platform (data/index.json + data/games-*.json)
 * so no single file is huge and shards download/cache in parallel.
 * Falls back to a monolithic games.json for older builds.
 * Every fetch uses cache:"no-store" so a reload always shows the
 * newest published dataset instead of a browser-cached copy.
 */
export async function loadDataset(): Promise<Dataset> {
  const base = `${import.meta.env.BASE_URL}data/`;
  const indexResponse = await fetch(`${base}index.json`, { cache: "no-store" });
  if (indexResponse.ok) {
    const index = shardIndexSchema.parse(await indexResponse.json());
    // One broken shard must not blank the whole site: keep what loaded.
    const settled = await Promise.allSettled(
      index.shards.map(async (shard) => {
        const response = await fetch(`${base}${shard.file}`, { cache: "no-store" });
        if (!response.ok) throw new Error(`${shard.file}: HTTP ${response.status}`);
        return z.array(gameSchema).parse(await response.json());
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
    };
  }
  const response = await fetch(`${base}games.json`, { cache: "no-store" });
  if (!response.ok) throw new Error(`games.json: HTTP ${response.status}`);
  const dataset = datasetSchema.parse(await response.json());
  return { ...dataset, games: dedupeGames(dataset.games) };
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

export async function loadHistory(): Promise<PriceHistory> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}data/history.json`, { cache: "no-store" });
    if (!response.ok) return {};
    return parseHistory(await response.json());
  } catch {
    return {};
  }
}
