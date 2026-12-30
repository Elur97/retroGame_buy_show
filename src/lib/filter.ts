import type { Game } from "./data";

export interface Filters {
  query: string;
  platform: string;
  maker: string;
  genre: string;
  site: string;
  yearFrom: number | null;
  yearTo: number | null;
  priceMin: number | null;
  priceMax: number | null;
  onlyPriced: boolean;
  onlyFavorites: boolean;
  sort: "price-desc" | "price-asc" | "year-desc" | "year-asc" | "title";
}

export const DEFAULT_FILTERS: Filters = {
  query: "",
  platform: "",
  maker: "",
  genre: "",
  site: "",
  yearFrom: null,
  yearTo: null,
  priceMin: null,
  priceMax: null,
  onlyPriced: false,
  onlyFavorites: false,
  sort: "price-desc",
};

/** Kana/width/case-insensitive normalization for search. */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[\s　・:：!！?？\-ー~〜…\.。,、/／()（）[\]「」『』]/g, "");
}

/**
 * Per-game caches: with thousands of records, re-normalizing every title and
 * re-scanning quotes on each keystroke is the main cost. WeakMap keeps the
 * index alive exactly as long as the dataset objects.
 */
const haystackCache = new WeakMap<Game, string>();
const bestPriceCache = new WeakMap<Game, number | null>();

/** ブックオフ宅配（参考）: reference prices, never mixed into best/sort. */
export const REFERENCE_SITE_ID = "bookoff-takuhai";

/** Highest store buyback price. Reference prices are excluded so the
 *  最高 highlight, HUD, featured ranking and price sort stay store-only. */
export function bestPrice(game: Game): number | null {
  const cached = bestPriceCache.get(game);
  if (cached !== undefined) return cached;
  const store = game.quotes.filter((q) => q.site_id !== REFERENCE_SITE_ID);
  const best = store.length === 0 ? null : Math.max(...store.map((q) => q.price_yen));
  bestPriceCache.set(game, best);
  return best;
}

/** Reference (takuhai) price, if any. */
export function referencePrice(game: Game): number | null {
  const quote = game.quotes.find((q) => q.site_id === REFERENCE_SITE_ID);
  return quote ? quote.price_yen : null;
}

/** Price shown for a title: store best, else the reference price. */
export function displayPrice(game: Game): number | null {
  return bestPrice(game) ?? referencePrice(game);
}

function haystack(game: Game): string {
  const cached = haystackCache.get(game);
  if (cached !== undefined) return cached;
  const value = normalizeSearch(
    // JAN code rides in the bookoff package-image filename for some titles.
    [game.title, game.platform, game.maker ?? "", game.genre ?? "", ...game.aliases,
     game.image_url?.match(/(\d{13})\./)?.[1] ?? ""].join(" "),
  );
  haystackCache.set(game, value);
  return value;
}

export const MAX_QUERY_LENGTH = 100;
export const MAX_YEAR = 9999;
export const MAX_PRICE = 99_999_999; // 8 digits

/** NaN / Infinity / absurd magnitudes from hand-typed input or a crafted
 *  URL become null or a clamped value, never a poisoned comparison. */
function sanitizeNumber(value: number | null, max: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

/** Swap inverted ranges and clamp negatives so a typo never yields a
 *  mysteriously empty list. */
export function normalizeFilters(filters: Filters): Filters {
  const range = (
    a: number | null,
    b: number | null,
    max: number,
  ): [number | null, number | null] => {
    const lo = sanitizeNumber(a, max);
    const hi = sanitizeNumber(b, max);
    return lo !== null && hi !== null && lo > hi ? [hi, lo] : [lo, hi];
  };
  const [yearFrom, yearTo] = range(filters.yearFrom, filters.yearTo, MAX_YEAR);
  const [priceMin, priceMax] = range(filters.priceMin, filters.priceMax, MAX_PRICE);
  return {
    ...filters,
    // Cap the query so a pasted novel cannot bloat the share URL.
    query: filters.query.trim().slice(0, MAX_QUERY_LENGTH),
    yearFrom,
    yearTo,
    priceMin,
    priceMax,
  };
}

export function applyFilters(games: Game[], rawFilters: Filters, favorites: Set<string>): Game[] {
  const filters = normalizeFilters(rawFilters);
  const query = normalizeSearch(filters.query);
  const result = games.filter((game) => {
    if (query && !haystack(game).includes(query)) return false;
    if (filters.platform && game.platform !== filters.platform) return false;
    if (filters.maker && game.maker !== filters.maker) return false;
    if (filters.genre && game.genre !== filters.genre) return false;
    if (filters.site && !game.quotes.some((q) => q.site_id === filters.site)) return false;
    // Unknown year never matches a specific year filter, but the record
    // still shows up when that filter is unset.
    if (filters.yearFrom !== null && (game.year === null || game.year < filters.yearFrom)) return false;
    if (filters.yearTo !== null && (game.year === null || game.year > filters.yearTo)) return false;
    const best = displayPrice(game);
    if (filters.onlyPriced && game.quotes.length === 0) return false;
    if (filters.priceMin !== null && (best === null || best < filters.priceMin)) return false;
    if (filters.priceMax !== null && (best === null || best > filters.priceMax)) return false;
    if (filters.onlyFavorites && !favorites.has(game.id)) return false;
    return true;
  });
  switch (filters.sort) {
    case "price-desc":
      result.sort((a, b) => (bestPrice(b) ?? -1) - (bestPrice(a) ?? -1));
      break;
    case "price-asc":
      result.sort((a, b) => (bestPrice(a) ?? Infinity) - (bestPrice(b) ?? Infinity));
      break;
    case "year-desc":
      result.sort((a, b) => (b.year ?? -1) - (a.year ?? -1));
      break;
    case "year-asc":
      result.sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity));
      break;
    case "title":
      result.sort((a, b) => a.title.localeCompare(b.title, "ja"));
      break;
  }
  return result;
}

export function filtersToSearchParams(filters: Filters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.query) params.set("q", filters.query);
  if (filters.platform) params.set("platform", filters.platform);
  if (filters.maker) params.set("maker", filters.maker);
  if (filters.genre) params.set("genre", filters.genre);
  if (filters.site) params.set("site", filters.site);
  if (filters.yearFrom !== null) params.set("y1", String(filters.yearFrom));
  if (filters.yearTo !== null) params.set("y2", String(filters.yearTo));
  if (filters.priceMin !== null) params.set("p1", String(filters.priceMin));
  if (filters.priceMax !== null) params.set("p2", String(filters.priceMax));
  if (filters.onlyPriced) params.set("priced", "1");
  if (filters.onlyFavorites) params.set("fav", "1");
  if (filters.sort !== DEFAULT_FILTERS.sort) params.set("sort", filters.sort);
  return params;
}

export function filtersFromSearchParams(params: URLSearchParams): Filters {
  const num = (key: string) => {
    const value = params.get(key);
    if (value === null || value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.floor(parsed) : null;
  };
  const sort = params.get("sort");
  return normalizeFilters({
    ...DEFAULT_FILTERS,
    query: params.get("q") ?? "",
    platform: params.get("platform") ?? "",
    maker: params.get("maker") ?? "",
    genre: params.get("genre") ?? "",
    site: params.get("site") ?? "",
    yearFrom: num("y1"),
    yearTo: num("y2"),
    priceMin: num("p1"),
    priceMax: num("p2"),
    onlyPriced: params.get("priced") === "1",
    onlyFavorites: params.get("fav") === "1",
    sort: (["price-desc", "price-asc", "year-desc", "year-asc", "title"] as const).includes(
      sort as Filters["sort"],
    )
      ? (sort as Filters["sort"])
      : DEFAULT_FILTERS.sort,
  });
}
