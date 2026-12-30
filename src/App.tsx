import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { loadDataset, loadHistory, type Dataset, type Game } from "./lib/data";
import {
  applyFilters,
  bestPrice,
  displayPrice,
  REFERENCE_SITE_ID,
  DEFAULT_FILTERS,
  filtersFromSearchParams,
  filtersToSearchParams,
  type Filters,
} from "./lib/filter";
import { normalizeSearch } from "./lib/filter";
import { hudInsights, isSoftware, relatedGames, sellSiteTotals, sortPlatforms } from "./lib/insights";
import { pagerSlots } from "./lib/pager";

const yen = (value: number) => `¥${value.toLocaleString("ja-JP")}`;
const dateLabel = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });

/** Platform colours grounded in each console's own identity (FC red, GB pea-green
 *  screen, Dreamcast orange swirl, Xbox green, PlayStation blue...). Solid fills
 *  only — colour carries meaning (which machine), never decoration gradients. */
const PLATFORM_COLORS: Record<string, string> = {
  FC: "#d92323", SFC: "#6c4ab6", GB: "#7a9a01", GBA: "#5a4fcf", N64: "#009e60",
  GC: "#6351c9", Wii: "#0090c8", "Wii U": "#007a99", DS: "#5b7c99", "3DS": "#c62828",
  Switch: "#e60012", "Switch 2": "#1b1b1f", PS1: "#2e6db4", PS2: "#274690",
  PS3: "#23232a", PS4: "#0072ce", PS5: "#0070d1", PSP: "#3a3a44", "PS Vita": "#0090c8",
  MD: "#b01030", SS: "#003087", DC: "#e85d04", PCE: "#e07b00", "Xbox 360": "#4c9a2a",
  Xbox: "#107c10", "Xbox One": "#107c10", "Xbox Series": "#0e7a0d",
  "ネオジオ": "#c8102e", PC: "#3a3a44", "レトロ": "#8a5a2b",
};
const platformColor = (platform: string) => PLATFORM_COLORS[platform] ?? "#55504a";

/** Shop colours for the comparison bars (bookoff yellow, netoff blue...). */
const SITE_COLORS: Record<string, string> = {
  furuichi: "#e85d04", bookoff: "#d9a400", netoff: "#0072ce",
  // Reference prices get a muted grey so they never read as a store price.
  "bookoff-takuhai": "#8a8578",
};
const SITE_NAMES: Record<string, string> = {
  furuichi: "ふるいち（古本市場）", bookoff: "ブックオフ", netoff: "ネットオフ",
  "bookoff-takuhai": "ブックオフ宅配（参考）",
};

/** Corrupted localStorage must never crash the app: only string arrays count. */
export function parseStoredStringArray(raw: string | null): string[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function useLocalStorageSet(key: string): [Set<string>, (id: string) => void, () => void] {
  const [set, setSet] = useState<Set<string>>(
    () => new Set(parseStoredStringArray(localStorage.getItem(key))),
  );
  const toggle = (id: string) =>
    setSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      localStorage.setItem(key, JSON.stringify([...next]));
      return next;
    });
  const clear = () => { setSet(new Set()); localStorage.setItem(key, "[]"); };
  return [set, toggle, clear];
}

/** Package-art placeholder drawn with CSS when no licensed image is available. */
function PackageArt({ game }: { game: Game }) {
  const [failed, setFailed] = useState(false);
  if (game.image_url && !failed) {
    return (
      <img
        className="package-img"
        src={game.image_url}
        alt={`${game.title} パッケージ`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <div className="package-placeholder" style={{ "--platform": platformColor(game.platform) } as CSSProperties} aria-label={`${game.title} パッケージ画像なし`}>
      <span className="package-platform">{game.platform}</span>
      <span className="package-title">{game.title}</span>
      <span className="package-year">{game.year ?? ""}</span>
    </div>
  );
}

function PriceBars({ game }: { game: Game }) {
  const best = bestPrice(game);
  if (game.quotes.length === 0) return <p className="unpriced">価格未取得（各サイトのリンクから確認）</p>;
  const storeQuotes = game.quotes.filter((q) => q.site_id !== REFERENCE_SITE_ID);
  const referenceQuotes = game.quotes.filter((q) => q.site_id === REFERENCE_SITE_ID);
  const scale = Math.max(best ?? 0, ...referenceQuotes.map((q) => q.price_yen), 1);
  return (
    <ul className="price-bars">
      {storeQuotes.map((quote) => (
        <li key={quote.site_id} className={quote.price_yen === best ? "best" : ""}>
          <span className="site-name">{quote.site_name ?? SITE_NAMES[quote.site_id] ?? quote.site_id}</span>
          <span className="bar-track">
            <span className="bar" style={{ width: `${Math.max(4, (quote.price_yen / scale) * 100)}%`, background: SITE_COLORS[quote.site_id] ?? "var(--muted)" }} />
          </span>
          <a href={quote.source_url} target="_blank" rel="noopener noreferrer">
            {yen(quote.price_yen)}
          </a>
          {quote.price_yen === best && storeQuotes.length > 1 && <span className="best-badge">最高</span>}
          {best !== null && storeQuotes.length > 1 && quote.price_yen < best && (
            <span className="diff">-{yen(best - quote.price_yen)}</span>
          )}
        </li>
      ))}
      {referenceQuotes.map((quote) => (
        <li key={quote.site_id} className="reference">
          <span className="site-name">{quote.site_name ?? SITE_NAMES[quote.site_id] ?? quote.site_id}</span>
          <span className="bar-track">
            <span className="bar reference-bar" style={{ width: `${Math.max(4, (quote.price_yen / scale) * 100)}%` }} />
          </span>
          <a href={quote.source_url} target="_blank" rel="noopener noreferrer">
            {yen(quote.price_yen)}
          </a>
          <span className="reference-badge">参考</span>
        </li>
      ))}
    </ul>
  );
}


/** Original mascot illustrations drawn from scratch as inline SVG:
 *  a blue droplet monster and a small hero (no official artwork). */
function SlimeMascot() {
  return (
    <svg className="mascot mascot-slime" viewBox="0 0 100 92" aria-hidden="true" focusable="false">
      <path d="M50 4 C58 22 88 38 88 62 C88 80 72 88 50 88 C28 88 12 80 12 62 C12 38 42 22 50 4 Z"
        fill="#3aa7e8" stroke="#1c1a17" strokeWidth="4" strokeLinejoin="round" />
      <ellipse cx="34" cy="42" rx="9" ry="14" fill="#bfe6fb" opacity="0.85" transform="rotate(-18 34 42)" />
      <circle cx="38" cy="60" r="4.5" fill="#1c1a17" />
      <circle cx="62" cy="60" r="4.5" fill="#1c1a17" />
      <path d="M42 70 Q50 77 58 70" fill="none" stroke="#1c1a17" strokeWidth="3.5" strokeLinecap="round" />
      <ellipse cx="27" cy="69" rx="6" ry="3.5" fill="#f6a8c1" opacity="0.9" />
      <ellipse cx="73" cy="69" rx="6" ry="3.5" fill="#f6a8c1" opacity="0.9" />
    </svg>
  );
}

function HeroMascot() {
  return (
    <svg className="mascot mascot-hero" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      {/* cape */}
      <path d="M28 52 L14 92 L40 92 L38 58 Z" fill="#d64541" stroke="#1c1a17" strokeWidth="3.5" strokeLinejoin="round" />
      {/* tunic */}
      <path d="M36 54 L64 54 L70 92 L30 92 Z" fill="#2e6db4" stroke="#1c1a17" strokeWidth="3.5" strokeLinejoin="round" />
      <rect x="34" y="72" width="32" height="7" fill="#8a5a2b" stroke="#1c1a17" strokeWidth="3" />
      <rect x="46" y="72" width="9" height="7" fill="#f5c542" stroke="#1c1a17" strokeWidth="2.5" />
      {/* sword */}
      <path d="M74 44 L90 14 L95 18 L82 50 Z" fill="#dfe6ee" stroke="#1c1a17" strokeWidth="3" strokeLinejoin="round" />
      <rect x="68" y="46" width="16" height="5" rx="2" fill="#f5c542" stroke="#1c1a17" strokeWidth="2.5" transform="rotate(38 76 48)" />
      {/* face */}
      <circle cx="50" cy="38" r="19" fill="#ffd9b3" stroke="#1c1a17" strokeWidth="3.5" />
      {/* spiky hair */}
      <path d="M31 36 L28 18 L40 27 L44 12 L52 24 L60 11 L64 25 L73 18 L69 37 Q50 26 31 36 Z"
        fill="#6b4226" stroke="#1c1a17" strokeWidth="3.5" strokeLinejoin="round" />
      {/* circlet */}
      <path d="M33 33 Q50 25 67 33" fill="none" stroke="#f5c542" strokeWidth="5" strokeLinecap="round" />
      <circle cx="50" cy="29" r="4" fill="#e63946" stroke="#1c1a17" strokeWidth="2" />
      <circle cx="43" cy="41" r="2.6" fill="#1c1a17" />
      <circle cx="57" cy="41" r="2.6" fill="#1c1a17" />
      <path d="M45 48 Q50 52 55 48" fill="none" stroke="#1c1a17" strokeWidth="2.8" strokeLinecap="round" />
      <ellipse cx="36" cy="47" rx="4.5" ry="2.6" fill="#f6a8c1" opacity="0.9" />
      <ellipse cx="64" cy="47" rx="4.5" ry="2.6" fill="#f6a8c1" opacity="0.9" />
    </svg>
  );
}


/** Original battle-field backdrop for the header: sky, distant hills and
 *  a grass plain with two droplet monsters, drawn from scratch as SVG. */
function HeaderScene() {
  return (
    <svg className="header-scene" viewBox="0 0 1120 220" preserveAspectRatio="xMidYMax slice"
      aria-hidden="true" focusable="false">
      <rect width="1120" height="220" fill="#8fd3f4" />
      <rect width="1120" height="90" fill="#a8dff2" />
      <circle cx="820" cy="42" r="26" fill="#fff3b0" stroke="#f5c542" strokeWidth="4" />
      <g fill="#ffffff" opacity="0.95">
        <ellipse cx="180" cy="42" rx="58" ry="17" />
        <ellipse cx="215" cy="30" rx="36" ry="15" />
        <ellipse cx="700" cy="34" rx="66" ry="16" />
        <ellipse cx="742" cy="23" rx="38" ry="14" />
        <ellipse cx="930" cy="70" rx="48" ry="13" />
      </g>
      {/* distant hills */}
      <path d="M0 150 Q140 92 300 138 Q430 172 560 128 Q700 84 850 132 Q990 172 1120 130 L1120 220 L0 220 Z" fill="#7fc98a" />
      <path d="M0 168 Q200 128 420 158 Q640 188 860 152 Q1000 132 1120 158 L1120 220 L0 220 Z" fill="#58b368" />
      {/* grass plain */}
      <rect y="182" width="1120" height="38" fill="#3f9e4d" />
      <g stroke="#2e7d3b" strokeWidth="3" strokeLinecap="round">
        <path d="M60 206 l4 -10 M76 208 l-3 -9 M240 210 l4 -10 M430 206 l4 -10 M620 210 l-3 -9 M800 206 l4 -10 M980 210 l4 -10" />
      </g>
      <g fill="#ffffff">
        <circle cx="120" cy="200" r="3" /><circle cx="340" cy="208" r="3" />
        <circle cx="540" cy="198" r="3" /><circle cx="760" cy="208" r="3" />
        <circle cx="1040" cy="200" r="3" />
      </g>
      {/* blue droplet monster */}
      <g transform="translate(648 118)">
        <path d="M40 0 C47 15 72 28 72 48 C72 64 58 70 40 70 C22 70 8 64 8 48 C8 28 33 15 40 0 Z"
          fill="#3aa7e8" stroke="#1c1a17" strokeWidth="4" strokeLinejoin="round" />
        <ellipse cx="27" cy="30" rx="7" ry="11" fill="#bfe6fb" opacity="0.85" transform="rotate(-18 27 30)" />
        <circle cx="31" cy="46" r="3.6" fill="#1c1a17" />
        <circle cx="49" cy="46" r="3.6" fill="#1c1a17" />
        <path d="M34 54 Q40 59 46 54" fill="none" stroke="#1c1a17" strokeWidth="3" strokeLinecap="round" />
        <ellipse cx="22" cy="53" rx="5" ry="3" fill="#f6a8c1" />
        <ellipse cx="58" cy="53" rx="5" ry="3" fill="#f6a8c1" />
      </g>
      {/* metal droplet monster */}
      <g transform="translate(736 138)">
        <path d="M30 0 C35 11 54 21 54 36 C54 48 43 53 30 53 C17 53 6 48 6 36 C6 21 25 11 30 0 Z"
          fill="#b9c2cc" stroke="#1c1a17" strokeWidth="3.5" strokeLinejoin="round" />
        <ellipse cx="20" cy="22" rx="5" ry="8" fill="#eef3f7" opacity="0.9" transform="rotate(-18 20 22)" />
        <circle cx="23" cy="35" r="2.8" fill="#1c1a17" />
        <circle cx="37" cy="35" r="2.8" fill="#1c1a17" />
        <path d="M25 41 Q30 45 35 41" fill="none" stroke="#1c1a17" strokeWidth="2.6" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/**
 * Loading screen: an original blue hedgehog curled into a spinning ball,
 * drawn from scratch as inline SVG (no official artwork or sprites).
 * The caption sits above the illustration, as requested.
 */
function LoadingScreen() {
  return (
    <div className="loading-screen" role="status" aria-live="polite" aria-label="ページを読み込んでいます">
      <p className="loading-caption">ページを読み込んでいます</p>
      <svg className="loading-hedgehog" viewBox="0 0 260 190" aria-hidden="true" focusable="false">
        {/* speed lines trailing behind the spin */}
        <g className="loading-speed-lines" stroke="#12808a" strokeWidth="6" strokeLinecap="round">
          <line x1="8" y1="62" x2="52" y2="62" />
          <line x1="2" y1="92" x2="58" y2="92" />
          <line x1="14" y1="122" x2="54" y2="122" />
        </g>
        <ellipse className="loading-shadow" cx="140" cy="164" rx="58" ry="10" fill="rgba(28,26,23,0.22)" />
        <g className="loading-spin">
          {/* quills sweeping around the curled-up body */}
          <g fill="#1464d8" stroke="#1c1a17" strokeWidth="4" strokeLinejoin="round">
            <path d="M140 26 L162 66 L120 60 Z" />
            <path d="M140 26 L162 66 L120 60 Z" transform="rotate(45 140 92)" />
            <path d="M140 26 L162 66 L120 60 Z" transform="rotate(90 140 92)" />
            <path d="M140 26 L162 66 L120 60 Z" transform="rotate(135 140 92)" />
            <path d="M140 26 L162 66 L120 60 Z" transform="rotate(180 140 92)" />
            <path d="M140 26 L162 66 L120 60 Z" transform="rotate(225 140 92)" />
            <path d="M140 26 L162 66 L120 60 Z" transform="rotate(270 140 92)" />
            <path d="M140 26 L162 66 L120 60 Z" transform="rotate(315 140 92)" />
          </g>
          <circle cx="140" cy="92" r="47" fill="#1b7fe0" stroke="#1c1a17" strokeWidth="4" />
          {/* swirl arcs that make the rotation readable */}
          <path d="M108 66 A38 38 0 0 1 160 58" fill="none" stroke="#bfe3ff" strokeWidth="7" strokeLinecap="round" />
          <path d="M172 118 A38 38 0 0 1 120 126" fill="none" stroke="#0d4fa8" strokeWidth="7" strokeLinecap="round" />
          {/* cream muzzle, closed eye and nose peeking out of the curl */}
          <ellipse cx="162" cy="104" rx="24" ry="17" fill="#f6d7a8" stroke="#1c1a17" strokeWidth="3.5" />
          <path d="M146 88 Q154 94 162 88" fill="none" stroke="#1c1a17" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="182" cy="100" rx="6" ry="4.5" fill="#1c1a17" />
          <path d="M158 112 Q166 117 174 112" fill="none" stroke="#1c1a17" strokeWidth="3.5" strokeLinecap="round" />
          {/* one red shoe kicking out of the spin */}
          <path d="M112 132 L88 148 Q82 152 88 157 L118 157 Q126 157 124 148 L120 136 Z"
            fill="#d4000f" stroke="#1c1a17" strokeWidth="4" strokeLinejoin="round" />
          <path d="M88 157 L124 157" stroke="#fffaf0" strokeWidth="5" strokeLinecap="round" />
        </g>
        {/* motion arcs around the ball */}
        <g fill="none" stroke="#fd8a24" strokeWidth="6" strokeLinecap="round" className="loading-arcs">
          <path d="M84 40 A72 72 0 0 1 150 22" />
          <path d="M206 128 A72 72 0 0 1 140 162" />
        </g>
      </svg>
    </div>
  );
}

export default function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [history, setHistory] = useState<Record<string, { site_id: string; price_yen: number; fetched_at: string }[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(() =>
    filtersFromSearchParams(new URLSearchParams(window.location.search)),
  );
  const [selected, setSelected] = useState<Game | null>(null);
  const [favorites, toggleFavorite, clearFavorites] = useLocalStorageSet("kaitori-favorites");
  const [sellList, toggleSell, clearSellList] = useLocalStorageSet("kaitori-sell-list");
  const [recent, setRecent] = useState<string[]>(() =>
    parseStoredStringArray(localStorage.getItem("kaitori-recent")),
  );
  const [page, setPage] = useState(1);
  const [copied, setCopied] = useState<"top" | "filtered" | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const PAGE_SIZE = 50;
  const [queryInput, setQueryInput] = useState(filters.query);

  useEffect(() => {
    loadDataset().then(setDataset).catch((e: Error) => setError(e.message));
    loadHistory().then(setHistory);
  }, []);


  // Debounce the search box so filtering thousands of records does not run
  // on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.query === queryInput ? prev : { ...prev, query: queryInput }));
    }, 200);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    setPage(1);
  }, [filters]);

  useEffect(() => {
    // Switching titles via 近いタイトル starts the dialog from the top.
    if (selected) dialogRef.current?.scrollTo({ top: 0 });
  }, [selected]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  useEffect(() => {
    const params = filtersToSearchParams(filters);
    const query = params.toString();
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }, [filters]);

  const games = dataset?.games ?? [];
  const filtered = useMemo(() => applyFilters(games, filters, favorites), [games, filters, favorites]);
  const platforms = useMemo(() => sortPlatforms([...new Set(games.map((g) => g.platform))]), [games]);
  const hud = useMemo(() => hudInsights(games), [games]);
  const sellGames = useMemo(() => games.filter((g) => sellList.has(g.id)), [games, sellList]);
  const sellTotals = useMemo(
    () => sellSiteTotals(sellGames, dataset?.sites.filter((s) => s.kind === "scraped").map((s) => s.id) ?? []),
    [sellGames, dataset],
  );
  const suggestions = useMemo(() => {
    const q = normalizeSearch(queryInput.trim());
    if (q.length < 1) return [];
    return games
      .filter((g) => normalizeSearch(g.title).includes(q))
      .sort((a, b) => (bestPrice(b) ?? 0) - (bestPrice(a) ?? 0))
      .slice(0, 8);
  }, [games, queryInput]);
  const makers = useMemo(
    () => [...new Set(games.map((g) => g.maker).filter((m): m is string => Boolean(m)))].sort(),
    [games],
  );
  const genres = useMemo(
    () => [...new Set(games.map((g) => g.genre).filter((g): g is string => Boolean(g)))].sort(),
    [games],
  );
  const platformCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const game of games) counts.set(game.platform, (counts.get(game.platform) ?? 0) + 1);
    return counts;
  }, [games]);
  const featured = useMemo(
    () =>
      games
        // Featured is software only: consoles, controllers, bundles and
        // other hardware never take a slot, even if a listing slipped in.
        .filter((g) => bestPrice(g) !== null && isSoftware(g))
        .sort((a, b) => (bestPrice(b) ?? 0) - (bestPrice(a) ?? 0))
        .slice(0, 4),
    [games],
  );
  const years = games.map((g) => g.year).filter((y): y is number => y !== null);

  const copyUrl = async (kind: "top" | "filtered", url: string) => {
    try {
      await navigator.clipboard?.writeText(url);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  };
  const copyShareUrl = () =>
    copyUrl("top", `${window.location.origin}${window.location.pathname}`);
  const copyFilteredUrl = () => copyUrl("filtered", window.location.href);

  const openDetail = (game: Game) => {
    setSelected(game);
    setRecent((prev) => {
      const next = [game.id, ...prev.filter((id) => id !== game.id)].slice(0, 8);
      localStorage.setItem("kaitori-recent", JSON.stringify(next));
      return next;
    });
  };

  if (error) return <main className="wrap"><p>データの読み込みに失敗しました: {error}</p></main>;
  if (!dataset) {
    // Keep the page shell in place and lay a translucent overlay on top,
    // instead of swapping to a separate loading screen.
    return (
      <main className="wrap" aria-busy="true">
        <header className="site-header">
          <HeaderScene />
          <div className="header-text">
            <h1>買取価格比較<span className="h1-accent">したったー</span></h1>
          </div>
        </header>
        <LoadingScreen />
      </main>
    );
  }


  return (
    <main className="wrap">
      <header className="site-header">
        <HeaderScene />
        <div className="header-text">
          <h1>買取価格比較<span className="h1-accent">したったー</span></h1>
        </div>
      </header>

      <section className="stats" aria-label="今の買取情報">
        <button type="button" className="stat stat-button" disabled={!hud.top}
          onClick={() => hud.top && openDetail(hud.top)}>
          <SlimeMascot />
          <span className="stat-text">
            <span className="stat-label">最高買取</span>
            <strong>{hud.top ? yen(bestPrice(hud.top) ?? 0) : "—"}</strong>
            <span className="stat-sub stat-title">{hud.top ? `${hud.top.title}（${hud.top.platform}）` : "取得中"}</span>
          </span>
        </button>
        <div className="stat">
          <HeroMascot />
          <span className="stat-text">
            <span className="stat-label">扱っている件数</span>
            <strong>{games.length.toLocaleString("ja-JP")}<small>件</small></strong>
            <span className="stat-sub">レトロ作品から最新作品まで</span>
          </span>
        </div>
      </section>


      <section className="platforms" id="platforms" aria-label="取り扱い機種">
        <h2 className="band-heading">取り扱い機種</h2>
        <div className="platform-grid">
          <button type="button" className="platform-tile" aria-pressed={filters.platform === ""}
            onClick={() => setFilters({ ...filters, platform: "" })}>
            <span className="cart-grip" aria-hidden="true" />
            <span className="cart-label">
              <span className="platform-tile-name">すべて</span>
              <span className="platform-tile-count">{games.length.toLocaleString("ja-JP")}件</span>
            </span>
          </button>
          {platforms.map((platform) => (
            <button key={platform} type="button" className="platform-tile"
              style={{ "--platform": platformColor(platform) } as CSSProperties}
              aria-pressed={filters.platform === platform}
              onClick={() => setFilters({ ...filters, platform: filters.platform === platform ? "" : platform })}>
              <span className="cart-grip" aria-hidden="true" />
              <span className="cart-label">
                <span className="platform-tile-name">{platform}</span>
                <span className="platform-tile-count">{platformCounts.get(platform) ?? 0}件</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="sell-panel" id="sell-list" aria-label="売りたいリスト">
        <h2 className="band-heading">売りたいリスト<span>合計比較</span></h2>
        {sellGames.length === 0 ? (
          <p className="sell-empty">リスト行の「売りたい」ボタンで追加すると、サイト別の合計買取額を比べられます。</p>
        ) : (
          <>
            <ul className="sell-totals">
              {sellTotals.map((row, index) => (
                <li key={row.siteId} className={!row.isReference && index === 0 ? "best" : row.isReference ? "reference" : ""}>
                  <span className="site-name">{SITE_NAMES[row.siteId] ?? row.siteId}</span>
                  <strong>{yen(row.total)}</strong>
                  {!row.isReference && index === 0 && <span className="best-badge">一番得</span>}
                  {row.isReference && <span className="reference-badge">参考</span>}
                  <span className="diff">{row.pricedCount}本分{row.missingCount > 0 ? `・価格なし${row.missingCount}本` : ""}</span>
                </li>
              ))}
            </ul>
            <p className="recent">
              {sellGames.map((game) => (
                <button key={game.id} type="button" className="chip small" onClick={() => toggleSell(game.id)}
                  aria-label={`${game.title}を売りたいリストから外す`}>
                  {game.title} ×
                </button>
              ))}
              <button type="button" className="chip small" onClick={clearSellList}>リストを空にする</button>
            </p>
          </>
        )}
      </section>

      <section className="featured" id="featured" aria-label="特選タイトル">
        <h2 className="band-heading">特選タイトル<span>高価買取</span></h2>
        <div className="featured-grid">
          {featured.map((game, index) => (
            <button key={game.id} type="button" className="featured-card" onClick={() => openDetail(game)}>
              <span className="featured-rank" aria-label={`${index + 1}位`}>{index + 1}</span>
              <PackageArt game={game} />
              <span className="featured-body">
                <span className="featured-badge">超高価買取</span>
                <span className="featured-title">{game.title}</span>
                <span className="featured-platform">{game.platform}{game.year ? ` / ${game.year}年` : ""}</span>
                <span className="featured-price">買取価格 <strong>{yen(bestPrice(game) ?? 0)}</strong></span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <h2 className="band-heading" id="search">買取価格を調べる</h2>
      <section className="filters" aria-label="絞り込み">
        <label className="search">
          <span>名前で検索（かな・英字ゆらぎ対応）</span>
          <input
            type="search"
            value={queryInput}
            placeholder="例: ポケモン / モンスターハンター / スマブラ"
            onChange={(e) => setQueryInput(e.target.value)}
          />
          {suggestions.length > 0 && normalizeSearch(queryInput.trim()) !== normalizeSearch(suggestions[0]?.title ?? "") && (
            <ul className="suggestions" aria-label="検索候補">
              {suggestions.map((game) => (
                <li key={game.id}>
                  <button type="button" onClick={() => openDetail(game)}>
                    <span>{game.title}</span>
                    <span className="suggest-sub">{game.platform}{displayPrice(game) !== null ? ` / ${yen(displayPrice(game) ?? 0)}` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </label>
        <label>
          <span>機種</span>
          <select value={filters.platform} onChange={(e) => setFilters({ ...filters, platform: e.target.value })}>
            <option value="">すべて</option>
            {platforms.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>
          <span>メーカー</span>
          <select value={filters.maker} onChange={(e) => setFilters({ ...filters, maker: e.target.value })}>
            <option value="">すべて</option>
            {makers.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label>
          <span>ジャンル</span>
          <select value={filters.genre} onChange={(e) => setFilters({ ...filters, genre: e.target.value })}>
            <option value="">すべて</option>
            {genres.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <label>
          <span>買取サイト</span>
          <select value={filters.site} onChange={(e) => setFilters({ ...filters, site: e.target.value })}>
            <option value="">すべて</option>
            {dataset.sites.filter((s) => s.kind === "scraped").map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>発売年{years.length ? `（${Math.min(...years)}–${Math.max(...years)}）` : ""}</span>
          <span className="range">
            <input type="number" placeholder="から" value={filters.yearFrom ?? ""}
              onChange={(e) => setFilters({ ...filters, yearFrom: e.target.value ? Number(e.target.value) : null })} />
            <input type="number" placeholder="まで" value={filters.yearTo ?? ""}
              onChange={(e) => setFilters({ ...filters, yearTo: e.target.value ? Number(e.target.value) : null })} />
          </span>
        </label>
        <label>
          <span>最高買取価格（円）</span>
          <span className="range">
            <input type="number" placeholder="下限" value={filters.priceMin ?? ""}
              onChange={(e) => setFilters({ ...filters, priceMin: e.target.value ? Number(e.target.value) : null })} />
            <input type="number" placeholder="上限" value={filters.priceMax ?? ""}
              onChange={(e) => setFilters({ ...filters, priceMax: e.target.value ? Number(e.target.value) : null })} />
          </span>
        </label>
        <label>
          <span>並び替え</span>
          <select value={filters.sort} onChange={(e) => setFilters({ ...filters, sort: e.target.value as Filters["sort"] })}>
            <option value="price-desc">価格が高い順</option>
            <option value="price-asc">価格が安い順</option>
            <option value="year-desc">発売年が新しい順</option>
            <option value="year-asc">発売年が古い順</option>
            <option value="title">名前順</option>
          </select>
        </label>
        <div className="filter-actions price-quick" aria-label="価格帯クイックフィルタ">
          {([
            ["価格帯すべて", null, null],
            ["〜500円", null, 500],
            ["500〜2,000円", 500, 2000],
            ["2,000〜10,000円", 2000, 10000],
            ["10,000円〜", 10000, null],
          ] as [string, number | null, number | null][]).map(([label, min, max]) => (
            <button key={label} type="button" className="chip"
              aria-pressed={filters.priceMin === min && filters.priceMax === max}
              onClick={() => setFilters({ ...filters, priceMin: min, priceMax: max })}>
              {label}
            </button>
          ))}
        </div>
        <div className="filter-actions">
          <button type="button" className="chip" aria-pressed={filters.onlyPriced}
            onClick={() => setFilters({ ...filters, onlyPriced: !filters.onlyPriced })}>価格ありのみ</button>
          <button type="button" className="chip" aria-pressed={filters.onlyFavorites}
            onClick={() => setFilters({ ...filters, onlyFavorites: !filters.onlyFavorites })}>お気に入りのみ</button>
          <button type="button" className="chip" onClick={() => { setFilters(DEFAULT_FILTERS); setQueryInput(""); }}>リセット</button>
          {favorites.size > 0 && (
            <button type="button" className="chip" onClick={clearFavorites}>お気に入りを消す</button>
          )}
        </div>
      </section>

      {recent.length > 0 && (
        <p className="recent">
          最近見た:{" "}
          <button type="button" className="chip small" onClick={() => { setRecent([]); localStorage.setItem("kaitori-recent", "[]"); }}>
            消す
          </button>
          {recent.map((id) => games.find((g) => g.id === id)).filter(Boolean).map((game) => (
            <button key={game!.id} type="button" className="chip small" onClick={() => openDetail(game!)}>
              {game!.title}
            </button>
          ))}
        </p>
      )}

      {(() => {
        const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        const current = Math.min(page, pageCount);
        const from = filtered.length === 0 ? 0 : (current - 1) * PAGE_SIZE + 1;
        const to = Math.min(filtered.length, current * PAGE_SIZE);
        const slots = pagerSlots(current, pageCount);
        const pager = (
          <nav className="pager" aria-label="ページ送り">
            <button type="button" className="chip small pager-nav" disabled={current <= 1}
              aria-label="前のページ" onClick={() => setPage(current - 1)}>
              ◀<span className="pager-nav-label"> 前へ</span>
            </button>
            {slots.map((slot, i) =>
              slot === "…" ? (
                <span key={`ellipsis-${i}`} className="pager-ellipsis" aria-hidden="true">…</span>
              ) : (
                <button key={slot} type="button" className="chip small pager-page"
                  aria-current={slot === current ? "page" : undefined}
                  aria-label={`${slot}ページ目`} onClick={() => setPage(slot)}>{slot}</button>
              ),
            )}
            <button type="button" className="chip small pager-nav" disabled={current >= pageCount}
              aria-label="次のページ" onClick={() => setPage(current + 1)}>
              <span className="pager-nav-label">次へ </span>▶
            </button>
          </nav>
        );
        return (
          <>
            <p className="count" id="results">
              {filtered.length.toLocaleString("ja-JP")}件中 {from.toLocaleString("ja-JP")}–{to.toLocaleString("ja-JP")}件を表示
              （{current} / {pageCount}ページ・{{
                "price-desc": "価格が高い順", "price-asc": "価格が安い順",
                "year-desc": "発売年が新しい順", "year-asc": "発売年が古い順", title: "名前順",
              }[filters.sort]}）
            </p>
            {pageCount > 1 && pager}
            <ul className="game-list">
              {filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map((game) => (

          <li key={game.id} className="game-row" style={{ "--platform": platformColor(game.platform) } as CSSProperties}>
            <button type="button" className="game-main" onClick={() => openDetail(game)}>
              <PackageArt game={game} />
              <span className="game-meta">
                <span className="game-title">{game.title}</span>
                <span className="game-sub">
                  <span className="platform-badge">{game.platform}</span>
                  {[game.year ? `${game.year}年` : null, game.maker, game.genre].filter(Boolean).join(" / ")}
                </span>
              </span>
            </button>
            <div className="game-prices">
              <PriceBars game={game} />
              <button
                type="button"
                className="chip small"
                aria-pressed={favorites.has(game.id)}
                aria-label={`${game.title}をお気に入り${favorites.has(game.id) ? "から外す" : "に追加"}`}
                onClick={() => toggleFavorite(game.id)}
              >
                {favorites.has(game.id) ? "★ お気に入り" : "☆ お気に入り"}
              </button>
              <button
                type="button"
                className="chip small"
                aria-pressed={sellList.has(game.id)}
                aria-label={`${game.title}を売りたいリスト${sellList.has(game.id) ? "から外す" : "に追加"}`}
                onClick={() => toggleSell(game.id)}
              >
                {sellList.has(game.id) ? "売りたい ✓" : "売りたい"}
              </button>
            </div>
          </li>
              ))}
            </ul>
            {pageCount > 1 && pager}
          </>
        );
      })()}
      {filtered.length === 0 && <p>条件に合うタイトルがありません。</p>}

      {!selected && (
      <button type="button" className="back-to-top" aria-label="トップへ戻る"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>▲</button>
      )}
      <nav className="bottom-nav" aria-label="ショートカット">
        <a href="#search">検索</a>
        <a href="#platforms">機種</a>
        <a href="#featured">特選</a>
        <button type="button" onClick={() => {
          setFilters({ ...filters, onlyFavorites: true });
          document.getElementById("results")?.scrollIntoView({ behavior: "smooth" });
        }}>お気に入り</button>
        <a href="#sell-list">売りたい{sellGames.length > 0 ? `(${sellGames.length})` : ""}</a>
      </nav>

      <section className="share-panel" aria-label="みんなにおすすめ">
        <h2 className="band-heading">みんなにおすすめしてね！<span>共有</span></h2>
        <div className="share-box">
          <p>買取価格比較したったーを友だちにも教えてあげよう。</p>
          <div className="share-actions">
            <button type="button" className="chip" onClick={copyShareUrl}>
              {copied === "top" ? "コピーしたよ！" : "トップページのURLをコピー"}
            </button>
            <button type="button" className="chip" onClick={copyFilteredUrl}>
              {copied === "filtered" ? "コピーしたよ！" : "今の絞り込み条件のURLをコピー"}
            </button>
          </div>
        </div>
      </section>

      <section className="share-panel" aria-label="お問い合わせ">
        <h2 className="band-heading">お問い合わせ<span>メール</span></h2>
        <div className="share-box">
          <p>不具合や価格の間違いなど、気づいたことがあればメールで教えてね。</p>
          <div className="share-actions">
            <a className="chip contact-link"
              href="mailto:urase0907@gmail.com?subject=%E8%B2%B7%E5%8F%96%E4%BE%A1%E6%A0%BC%E6%AF%94%E8%BC%83%E3%81%97%E3%81%9F%E3%81%A3%E3%81%9F%E3%83%BC%E3%81%AB%E3%81%A4%E3%81%84%E3%81%A6&body=%E3%81%8A%E5%95%8F%E3%81%84%E5%90%88%E3%82%8F%E3%81%9B%E5%86%85%E5%AE%B9%3A%0A">
              urase0907@gmail.com 宛にメールする
            </a>
          </div>
          <p className="contact-note">時間帯によっては対応が遅れる場合がございます。</p>
        </div>
      </section>

      <footer className="site-footer">
        価格出典: ふるいち / ブックオフ / ネットオフ / ブックオフ宅配（参考） ・ 最終更新 {dateLabel(dataset.generated_at)}（読み込み毎に最新データを取得）
      </footer>

      {selected && (
        <div className="dialog-backdrop" role="presentation" onClick={() => setSelected(null)}>
          <div
            ref={dialogRef}
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-label={selected.title}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && setSelected(null)}
          >
            <button type="button" className="chip dialog-close" onClick={() => setSelected(null)}>閉じる</button>
            <div className="dialog-head">
              <PackageArt game={selected} />
              <div>
                <h2>{selected.title}</h2>
                <p>{[selected.platform, selected.year ? `${selected.year}年` : null, selected.maker, selected.genre].filter(Boolean).join(" / ")}</p>
                {selected.image_credit && <p className="credit">{selected.image_credit}</p>}
                {selected.image_url?.match(/(\d{13})\./)?.[1] && (
                  <p className="credit">JANコード: {selected.image_url.match(/(\d{13})\./)?.[1]}</p>
                )}
              </div>
            </div>
            <h3>サイト別買取価格</h3>
            <PriceBars game={selected} />
            {selected.quotes.map((quote) => (
              <p key={quote.site_id} className="quote-note">
                {quote.site_name ?? SITE_NAMES[quote.site_id] ?? quote.site_id}: 「{quote.source_title ?? selected.title}」{quote.condition ?? "通常版・完品想定"}、取得 {dateLabel(quote.fetched_at ?? dataset.generated_at)}
              </p>
            ))}
            {(history[selected.id]?.length ?? 0) > 1 && (
              <>
                <h3>価格推移（蓄積データ）</h3>
                <ul className="history">
                  {history[selected.id]!.map((point, index) => (
                    <li key={index}>
                      {dateLabel(point.fetched_at)} / {SITE_NAMES[point.site_id] ?? point.site_id} / {yen(point.price_yen)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="dialog-actions">
              <button type="button" className="chip" aria-pressed={sellList.has(selected.id)}
                onClick={() => toggleSell(selected.id)}>
                {sellList.has(selected.id) ? "売りたい ✓" : "売りたいリストに追加"}
              </button>
              <button type="button" className="chip" aria-pressed={favorites.has(selected.id)}
                onClick={() => toggleFavorite(selected.id)}>
                {favorites.has(selected.id) ? "★ お気に入り" : "☆ お気に入り"}
              </button>
            </p>
            {relatedGames(games, selected).length > 0 && (
              <>
                <h3>近いタイトル</h3>
                <p className="recent">
                  {relatedGames(games, selected).map((game) => (
                    <button key={game.id} type="button" className="chip small" onClick={() => openDetail(game)}>
                      {game.title}（{game.platform}）{displayPrice(game) !== null ? ` ${yen(displayPrice(game) ?? 0)}` : ""}
                    </button>
                  ))}
                </p>
              </>
            )}
            <h3>各サイトで確認</h3>
            <ul className="link-list">
              {dataset.sites.map((site) => (
                <li key={site.id}>
                  <a
                    href={
                      selected.links[site.id] ??
                      site.search_url_template.replace(
                        "{kw}",
                        encodeURIComponent(`${selected.title} ${selected.platform}`),
                      )
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {site.name}で探す
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </main>
  );
}
