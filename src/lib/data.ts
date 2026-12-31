import { z } from "zod";
import bundledInitialJson from "../../public/data/initial.json";

/** Scraped data is untrusted input: validate shape and URL hosts with zod. */
const ALLOWED_HOSTS = new Set([
  "furu1.net",
    "www.furu1.net",
  "www.bookoff.co.jp",
  "content.bookoff.co.jp",
  "www.netoff.co.jp",
  "www.suruga-ya.jp",
  "www.amazon.co.jp",
  "buy.geo-online.co.jp",
  "e-trader.jp",
  "search.rakuten.co.jp",
]);

/** Host check without a URL parse per quote: 15k games carry ~50k URLs
 *  and `new URL` on each one measurably stalls shard parsing on phones.
 *  The fast path only accepts a plain https://<host> authority; anything
 *  with userinfo, ports, backslashes or controls falls through to the
 *  full URL parser, which applies the same allowlist. */
const PLAIN_HTTPS_AUTHORITY = /^https:\/\/([a-z0-9.-]+)(?:[/?#]|$)/;

export function isSafeUrl(value: string): boolean {
  const plain = PLAIN_HTTPS_AUTHORITY.exec(value);
  if (plain && !/[\s\\]/.test(value)) return ALLOWED_HOSTS.has(plain[1]!);
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ALLOWED_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

const safeUrl = z.string().refine(isSafeUrl, "unsafe URL");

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
  "content.bookoff.co.jp": "画像: ブックオフ",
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
function toInitialDataset(value: unknown): Dataset | null {
  const parsed = initialSchema.safeParse(value);
  if (!parsed.success) return null;
  const initial = parsed.data;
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
}

/**
 * The same initial payload, bundled into the JS at build time
 * (public/data/initial.json is the pipeline output; ~5KB gzipped).
 * Fetching it meant first paint still waited on a network round trip —
 * and on a slow link, or with a stale service-worker shell, users sat
 * on the full-screen loading screen while shards trickled in. Bundled,
 * the HUD / featured / first list page render synchronously with the
 * app shell and the full dataset swaps in behind the banner. The
 * shards themselves are still version-checked on every load, so prices
 * are never older than the deployed dataset.
 */
export function bundledInitial(): Dataset | null {
  return toInitialDataset(bundledInitialJson);
}

export async function loadInitial(): Promise<Dataset | null> {
  try {
    const response = await fetchIndex(`${import.meta.env.BASE_URL}data/initial.json`);
    if (!response.ok) return null;
    return toInitialDataset(await response.json());
  } catch {
    return null;
  }
}


/** Synchronous SHA-1 (hex). Bulk game ids are
 *  "g-" + sha1(platform + "|" + normalize(title))[:12] in the pipeline;
 *  recomputing them here means shards ship 0 instead of 47k random-looking
 *  ids (~30% of the gzipped dataset). crypto.subtle is async-only, hence
 *  this small implementation; tests pin it to known vectors. */
export function sha1Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 9 + 63) >> 6) << 6);
  const message = new Uint8Array(paddedLength);
  message.set(bytes);
  message[bytes.length] = 0x80;
  const view = new DataView(message.buffer);
  view.setUint32(paddedLength - 4, bitLength >>> 0);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 2 ** 32));
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  for (let chunk = 0; chunk < paddedLength; chunk += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(chunk + i * 4);
    for (let i = 16; i < 80; i++) {
      w[i] = rotl(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1);
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number, k: number;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const temp = (rotl(a, 5) + f + e + k + w[i]!) | 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = temp;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4]
    .map((h) => (h >>> 0).toString(16).padStart(8, "0"))
    .join("");
}

/** Mirrors pipeline normalize(): NFKC, lowercase, strip separators. */
export function normalizeTitleKey(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s　:：!！?？\-‐―ー~〜…\.。,、/／()（）[\]「」『』]/g, "");
}

export function derivedGameId(platform: string, title: string): string {
  return `g-${sha1Hex(`${platform}|${normalizeTitleKey(title)}`).slice(0, 12)}`;
}

/**
 * Compact shard decoding. The pipeline ships tuples instead of objects
 * (see compact_game in build.py) so the full 47k-title catalogue —
 * minor titles included — stays a fast download:
 *   game  = [id|0, title, year|0, maker|0, genre|0, aliases|0, image|0, quotes]
 *   quote = [siteIndex, priceYen, urlCode] (+ [1] for limited editions)
 * Scraped data is untrusted: every field is type/range checked and every
 * reconstructed URL must pass the same host allowlist as object data.
 * A malformed entry is skipped, never rendered.
 */
function decodeImageCode(code: unknown): string | null {
  if (code === 0 || code === null || code === undefined) return null;
  if (typeof code !== "string" || code.length > 500) return null;
  const prefix = code[0];
  const rest = code.slice(1);
  const url =
    prefix === "n" && /^\d+$/.test(rest)
      ? `https://www.netoff.co.jp/ebimage/cmdty/${rest}.jpg`
      : prefix === "b" && /^[\w./-]+$/.test(rest) && !rest.includes("..")
        ? `https://content.bookoff.co.jp/${rest}`
        : prefix === "w" && /^[\w./-]+$/.test(rest) && !rest.includes("..")
          ? `https://www.bookoff.co.jp/${rest}`
          : prefix === "!"
            ? rest
            : null;
  return url && isSafeUrl(url) ? url : null;
}

function decodeQuoteUrl(siteId: string, code: unknown): string | null {
  let url: string | null = null;
  if (typeof code === "string" && code.startsWith("!")) {
    url = code.slice(1);
  } else if (siteId === "furuichi" && Number.isInteger(code) && (code as number) > 0) {
    url =
      "https://www.furu1.net/kaitori/sell_game.html?keyword=" +
      `&category_l=%E3%82%B2%E3%83%BC%E3%83%A0&page=${code}`;
  } else if (siteId === "netoff" && typeof code === "string" && /^\d+$/.test(code)) {
    url = `https://www.netoff.co.jp/sellcont/nid/postconf/iid/${code}`;
  } else if (
    siteId === "bookoff" &&
    typeof code === "string" &&
    /^[a-z0-9/_.-]+$/.test(code) &&
    !code.includes("..")
  ) {
    url = `https://www.bookoff.co.jp/selllist/${code}`;
  }
  return url && isSafeUrl(url) ? url : null;
}

const isShortString = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= 500;

export function decodeCompactShard(value: unknown, allowedSiteIds: Set<string>): Game[] {
  if (!value || typeof value !== "object") throw new Error("invalid shard");
  const shard = value as { p?: unknown; s?: unknown; g?: unknown };
  if (!isShortString(shard.p) || !Array.isArray(shard.s) || !Array.isArray(shard.g)) {
    throw new Error("invalid shard");
  }
  const platform = shard.p;
  const siteIds = shard.s.map((id) =>
    typeof id === "string" && allowedSiteIds.has(id) ? id : null,
  );
  const games: Game[] = [];
  for (const entry of shard.g) {
    if (!Array.isArray(entry) || entry.length !== 8) continue;
    const [rawId, title, year, maker, genre, aliases, image, rawQuotes] = entry as unknown[];
    if (!isShortString(title) || !Array.isArray(rawQuotes) || rawQuotes.length > 16) continue;
    const id =
      rawId === 0
        ? derivedGameId(platform, title)
        : typeof rawId === "string" && /^[a-z0-9-]+$/.test(rawId)
          ? rawId
          : null;
    if (!id) continue;
    const quotes: Quote[] = [];
    for (const rawQuote of rawQuotes) {
      if (!Array.isArray(rawQuote) || rawQuote.length < 3 || rawQuote.length > 4) continue;
      const [siteIndex, price, urlCode, limited] = rawQuote as unknown[];
      const siteId =
        Number.isInteger(siteIndex) ? siteIds[siteIndex as number] : null;
      if (!siteId) continue;
      if (!Number.isInteger(price) || (price as number) < 0 || (price as number) > 99_999_999) continue;
      const sourceUrl = decodeQuoteUrl(siteId, urlCode);
      if (!sourceUrl) continue;
      quotes.push({
        site_id: siteId,
        price_yen: price as number,
        condition: limited === 1 ? "限定版・セット等" : undefined,
        source_url: sourceUrl,
      });
    }
    games.push({
      id,
      title,
      platform,
      year:
        Number.isInteger(year) && (year as number) >= 1970 && (year as number) <= 2100
          ? (year as number)
          : null,
      maker: isShortString(maker) ? maker : null,
      genre: isShortString(genre) ? genre : null,
      aliases: Array.isArray(aliases)
        ? aliases.filter(isShortString).slice(0, 16)
        : [],
      // image 1 = derive from the netoff quote's item id (same id).
      image_url:
        image === 1
          ? (() => {
              const netoff = quotes.find((q) => q.site_id === "netoff");
              const iid = netoff?.source_url.match(/\/iid\/(\d+)$/)?.[1];
              return iid
                ? `https://www.netoff.co.jp/ebimage/cmdty/${iid}.jpg`
                : null;
            })()
          : decodeImageCode(image),
      image_credit: null,
      quotes,
      links: {},
    });
  }
  return games;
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
    // Bounded concurrency: firing all 30 shards at once saturates a
    // weak mobile link (and the main thread, once responses land and
    // zod parses them back to back), so progress appears frozen.
    // Six at a time plus a yield after each parse keeps the banner
    // counting and the initial paint interactive. One broken shard
    // must not blank the whole site: keep what loaded.
    const shardGames: z.infer<typeof gameSchema>[][] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < index.shards.length) {
        const shard = index.shards[cursor]!;
        cursor += 1;
        try {
          const response = await fetchWithTimeout(
            versioned(`${base}${shard.file}`, index.generated_at),
            25_000,
            "force-cache",
          );
          if (!response.ok) throw new Error(`${shard.file}: HTTP ${response.status}`);
          const body: unknown = await response.json();
          // Compact tuple shards (current) and object shards (older
          // deploys) both decode to Game[].
          shardGames.push(
            Array.isArray(body)
              ? z.array(gameSchema).parse(body)
              : decodeCompactShard(
                  body,
                  new Set(
                    index.sites.filter((s) => s.kind === "scraped").map((s) => s.id),
                  ),
                ),
          );
        } catch {
          // Settled without games; the rest still render.
        } finally {
          settledCount += 1;
          onProgress?.(settledCount, index.shards.length);
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(6, index.shards.length) }, () => worker()),
    );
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
