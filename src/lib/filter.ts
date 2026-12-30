import type { Game} from "./data";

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

export function bestPrice(game: Game): number | null {
if (game.quotes.length === 0) return null;
return Math.max(...game.quotes.map((q) => q.price_yen));
}

export function applyFilters(games: Game[], filters: Filters, favorites: Set<string>): Game[] {
const query = normalizeSearch(filters.query);
const result = games.filter((game) => {
if (query) {
const haystack = normalizeSearch(
[game.title, game.platform, game.maker, game.genre,...game.aliases].join(" "),
);
if (!haystack.includes(query)) return false;
}
if (filters.platform && game.platform!== filters.platform) return false;
if (filters.maker && game.maker!== filters.maker) return false;
if (filters.genre && game.genre!== filters.genre) return false;
if (filters.site &&!game.quotes.some((q) => q.site_id === filters.site)) return false;
if (filters.yearFrom!== null && game.year < filters.yearFrom) return false;
if (filters.yearTo!== null && game.year > filters.yearTo) return false;
const best = bestPrice(game);
if (filters.onlyPriced && best === null) return false;
if (filters.priceMin!== null && (best === null || best < filters.priceMin)) return false;
if (filters.priceMax!== null && (best === null || best > filters.priceMax)) return false;
if (filters.onlyFavorites &&!favorites.has(game.id)) return false;
return true;
});
const byPrice = (a: Game, b: Game) => (bestPrice(b)?? -1) - (bestPrice(a)?? -1);
switch (filters.sort) {
case "price-desc":
result.sort(byPrice);
break;
case "price-asc":
result.sort((a, b) => (bestPrice(a)?? Infinity) - (bestPrice(b)?? Infinity));
break;
case "year-desc":
result.sort((a, b) => b.year - a.year);
break;
case "year-asc":
result.sort((a, b) => a.year - b.year);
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
if (filters.yearFrom!== null) params.set("y1", String(filters.yearFrom));
if (filters.yearTo!== null) params.set("y2", String(filters.yearTo));
if (filters.priceMin!== null) params.set("p1", String(filters.priceMin));
if (filters.priceMax!== null) params.set("p2", String(filters.priceMax));
if (filters.onlyPriced) params.set("priced", "1");
if (filters.sort!== DEFAULT_FILTERS.sort) params.set("sort", filters.sort);
return params;
}

export function filtersFromSearchParams(params: URLSearchParams): Filters {
const num = (key: string) => {
const value = params.get(key);
const parsed = value === null? NaN: Number(value);
return Number.isFinite(parsed)? parsed: null;
};
const sort = params.get("sort");
return {
...DEFAULT_FILTERS,
query: params.get("q")?? "",
platform: params.get("platform")?? "",
maker: params.get("maker")?? "",
genre: params.get("genre")?? "",
site: params.get("site")?? "",
yearFrom: num("y1"),
yearTo: num("y2"),
priceMin: num("p1"),
priceMax: num("p2"),
onlyPriced: params.get("priced") === "1",
sort: (["price-desc", "price-asc", "year-desc", "year-asc", "title"] as const).includes(
sort as Filters["sort"],
)
? (sort as Filters["sort"])
: DEFAULT_FILTERS.sort,
};
}

export function toCsv(games: Game[]): string {
const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
const rows = [
["タイトル", "機種", "発売年", "メーカー", "ジャンル", "最高買取価格", "サイト別価格"].join(","),
];
for (const game of games) {
rows.push(
[
escape(game.title),
escape(game.platform),
String(game.year),
escape(game.maker),
escape(game.genre),
bestPrice(game) === null? "": String(bestPrice(game)),
escape(game.quotes.map((q) => `${q.site_name}:${q.price_yen}`).join(" / ")),
].join(","),
);
}
return "﻿" + rows.join("\r\n");
}
