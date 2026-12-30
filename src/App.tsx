import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { bundledInitial, imageCredit, loadDataset, loadHistory, loadInitial, type Dataset, type Game } from "./lib/data";
import {
  applyFilters,
  bestPrice,
  displayPrice,
  REFERENCE_SITE_ID,
  DEFAULT_FILTERS,
  MAX_QUERY_LENGTH,
  filtersFromSearchParams,
  filtersToSearchParams,
  type Filters,
} from "./lib/filter";
import { parseStoredStringArray, safeStorageGet, safeStorageSet } from "./lib/storage";
import { normalizeSearch } from "./lib/filter";
import { hudInsights, isSoftware, relatedGames, sellSiteTotals, sortPlatforms } from "./lib/insights";
import { pagerSlots } from "./lib/pager";
import { digitsOnly, draftToFilters, toDraft, type DraftFilters } from "./lib/draft";

/** Bundled top titles + catalog counts: first paint needs no fetch. */
const INITIAL_DATASET = bundledInitial();

const yen = (value: number) => `¥${value.toLocaleString("ja-JP")}`;
const dateLabel = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "日時不明"
    : date.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
};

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

function useLocalStorageSet(key: string): [Set<string>, (id: string) => void, () => void] {
  const [set, setSet] = useState<Set<string>>(
    () => new Set(parseStoredStringArray(safeStorageGet(key))),
  );
  const toggle = (id: string) =>
    setSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      // Quota / private-mode failures degrade to in-memory only.
      safeStorageSet(key, JSON.stringify([...next]));
      return next;
    });
  const clear = () => { setSet(new Set()); safeStorageSet(key, "[]"); };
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

/** Original dusk battlefield backdrop for the header: a stormy twilight
 *  sky, jagged mountains, a ruined tower and monster silhouettes over a
 *  cracked wasteland, drawn from scratch as SVG (no sun, no official art). */
function HeaderScene() {
  return (
    <svg className="header-scene" viewBox="0 0 1120 220" preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="header-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#141331" />
          <stop offset="42%" stopColor="#3d275e" />
          <stop offset="72%" stopColor="#8a3b5e" />
          <stop offset="100%" stopColor="#d96c3f" />
        </linearGradient>
        <linearGradient id="header-ground" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5a3428" />
          <stop offset="100%" stopColor="#2b1d20" />
        </linearGradient>
      </defs>
      <rect width="1120" height="220" fill="url(#header-sky)" />
      {/* early stars in the darkening sky */}
      <g fill="#fff7d6">
        <circle cx="90" cy="26" r="2" /><circle cx="210" cy="14" r="1.6" />
        <circle cx="360" cy="30" r="1.8" /><circle cx="520" cy="16" r="1.5" />
        <circle cx="660" cy="24" r="2" /><circle cx="820" cy="12" r="1.6" />
        <circle cx="980" cy="28" r="1.9" /><circle cx="1070" cy="16" r="1.5" />
      </g>
      {/* thunderclouds */}
      <g fill="#211d3d">
        <ellipse cx="150" cy="26" rx="150" ry="34" />
        <ellipse cx="250" cy="14" rx="105" ry="28" />
        <ellipse cx="620" cy="18" rx="170" ry="32" />
        <ellipse cx="730" cy="6" rx="110" ry="26" />
        <ellipse cx="1010" cy="30" rx="145" ry="36" />
        <ellipse cx="920" cy="14" rx="95" ry="26" />
      </g>
      <g fill="#2e2752" opacity="0.9">
        <ellipse cx="180" cy="42" rx="120" ry="24" />
        <ellipse cx="650" cy="36" rx="135" ry="22" />
        <ellipse cx="990" cy="48" rx="115" ry="24" />
      </g>
      {/* lightning (no sun in this sky) */}
      <g fill="#ffe45e" stroke="#1c1a17" strokeWidth="2" strokeLinejoin="round">
        <path d="M300 44 L272 92 L292 92 L258 140 L318 82 L296 82 L326 44 Z" />
        <path d="M884 50 L862 88 L878 88 L850 126 L900 80 L882 80 L906 50 Z" opacity="0.92" />
      </g>
      {/* bats fleeing the battlefield */}
      <g fill="#17142b">
        <path d="M430 58 q12 -12 24 0 q12 -12 24 0 q-12 3 -17 10 q-7 -6 -14 0 q-5 -7 -17 -10 Z" />
        <path d="M520 82 q9 -9 18 0 q9 -9 18 0 q-9 2 -13 8 q-5 -5 -10 0 q-4 -6 -13 -8 Z" />
        <path d="M760 64 q10 -10 20 0 q10 -10 20 0 q-10 2 -14 9 q-6 -5 -12 0 q-4 -7 -14 -9 Z" />
      </g>
      {/* jagged mountain ranges */}
      <path d="M0 158 L90 104 L150 140 L240 88 L330 146 L430 98 L520 150 L620 92 L720 148 L820 100 L920 150 L1010 108 L1120 154 L1120 220 L0 220 Z" fill="#3a2a52" />
      <path d="M0 176 L120 132 L230 168 L360 124 L500 170 L640 128 L780 172 L920 132 L1040 168 L1120 144 L1120 220 L0 220 Z" fill="#241d38" />
      {/* ruined watchtower silhouette */}
      <g fill="#17142b">
        <path d="M238 176 L244 104 L262 104 L262 92 L276 92 L276 104 L292 104 L298 176 Z" />
        <path d="M244 104 L292 104 L286 88 L268 96 L254 84 Z" />
        <rect x="261" y="122" width="13" height="20" fill="#ffb347" />
        <path d="M258 176 L258 152 Q268 142 278 152 L278 176 Z" fill="#0f0d20" />
      </g>
      {/* cracked wasteland */}
      <rect y="176" width="1120" height="44" fill="url(#header-ground)" />
      <g stroke="#1d1418" strokeWidth="3" strokeLinecap="round" fill="none">
        <path d="M40 202 l38 -6 l24 8 M300 210 l44 -8 l28 7 M560 204 l40 -6 l26 8 M830 211 l46 -8 l30 7" />
        <path d="M150 216 l30 -5 M690 218 l34 -5 M1010 204 l36 -6" />
      </g>
      <g fill="#17142b">
        <path d="M96 190 l22 -16 l18 16 Z" />
        <path d="M470 194 l26 -20 l20 20 Z" />
        <path d="M930 192 l24 -18 l19 18 Z" />
        <path d="M1046 198 l18 -13 l15 13 Z" />
      </g>
      {/* dead trees */}
      <g stroke="#120f22" strokeWidth="6" strokeLinecap="round" fill="none">
        <path d="M392 188 L398 142 M398 154 L374 134 M398 146 L424 128 M398 162 L376 152" />
        <path d="M1002 190 L996 148 M996 160 L972 142 M996 152 L1020 136" />
      </g>
      {/* horned shadow monster */}
      <g transform="translate(708 124)">
        <path d="M12 18 Q-4 2 4 -14 Q18 0 28 8 M76 18 Q92 2 84 -14 Q70 0 60 8" fill="none" stroke="#120f22" strokeWidth="8" strokeLinecap="round" />
        <ellipse cx="44" cy="42" rx="40" ry="34" fill="#241d38" stroke="#0f0d20" strokeWidth="4" />
        <circle cx="30" cy="38" r="4" fill="#ffcf4d" />
        <circle cx="58" cy="38" r="4" fill="#ffcf4d" />
        <path d="M28 56 Q44 66 60 56 L54 64 L48 57 L42 65 L36 57 Z" fill="#fff7d6" />
      </g>
      {/* blue droplet monster, battle-ready */}
      <g transform="translate(810 104)">
        <path d="M44 0 C52 17 80 31 80 54 C80 72 64 79 44 79 C24 79 8 72 8 54 C8 31 36 17 44 0 Z"
          fill="#2f8fd0" stroke="#10101f" strokeWidth="4" strokeLinejoin="round" />
        <ellipse cx="29" cy="34" rx="8" ry="13" fill="#bfe6fb" opacity="0.8" transform="rotate(-18 29 34)" />
        <path d="M24 44 L38 50 M64 44 L50 50" stroke="#10101f" strokeWidth="4" strokeLinecap="round" />
        <circle cx="33" cy="55" r="4" fill="#10101f" />
        <circle cx="55" cy="55" r="4" fill="#10101f" />
        <path d="M35 67 Q44 62 53 67" fill="none" stroke="#10101f" strokeWidth="3.5" strokeLinecap="round" />
      </g>
      {/* metal droplet monster */}
      <g transform="translate(912 126)">
        <path d="M34 0 C40 13 62 24 62 42 C62 56 49 62 34 62 C19 62 6 56 6 42 C6 24 28 13 34 0 Z"
          fill="#9aa7b4" stroke="#10101f" strokeWidth="3.5" strokeLinejoin="round" />
        <ellipse cx="22" cy="25" rx="6" ry="9" fill="#eef3f7" opacity="0.9" transform="rotate(-18 22 25)" />
        <path d="M17 34 L29 39 M51 34 L39 39" stroke="#10101f" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="25" cy="43" r="3.2" fill="#10101f" />
        <circle cx="43" cy="43" r="3.2" fill="#10101f" />
        <path d="M27 52 Q34 48 41 52" fill="none" stroke="#10101f" strokeWidth="3" strokeLinecap="round" />
      </g>
      {/* small red droplet monster joining the fray */}
      <g transform="translate(998 146)">
        <path d="M24 0 C28 9 44 17 44 30 C44 40 35 45 24 45 C13 45 4 40 4 30 C4 17 20 9 24 0 Z"
          fill="#d94f3d" stroke="#10101f" strokeWidth="3" strokeLinejoin="round" />
        <circle cx="17" cy="29" r="2.6" fill="#10101f" />
        <circle cx="31" cy="29" r="2.6" fill="#10101f" />
        <path d="M18 37 Q24 33 30 37" fill="none" stroke="#10101f" strokeWidth="2.6" strokeLinecap="round" />
      </g>
      {/* dry grass tufts */}
      <g stroke="#120f22" strokeWidth="3" strokeLinecap="round">
        <path d="M180 208 l4 -12 M196 210 l-3 -10 M520 212 l4 -11 M720 210 l-3 -10 M900 212 l4 -11" />
      </g>
    </svg>
  );
}
/**
 * Loading screen: an original blue hedgehog curled into a spinning ball,
 * drawn from scratch as inline SVG (no official artwork or sprites).
 * The caption sits above the illustration, as requested.
 */
function LoadingScreen({
  progress,
  slow,
  onRetry,
}: {
  progress: { loaded: number; total: number } | null;
  slow: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="loading-screen" role="status" aria-live="polite" aria-label="ページを読み込んでいます">
      <p className="loading-caption">ページを読み込んでいます</p>
      {progress && progress.total > 0 && (
        <p className="loading-progress">
          データ {progress.loaded} / {progress.total}
        </p>
      )}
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
      {slow && (
        <>
          <p className="loading-slow">通信に時間がかかっています…</p>
          <button type="button" className="chip loading-retry" onClick={onRetry}>
            もう一度読み込む
          </button>
        </>
      )}
    </div>
  );
}

export default function App() {
  // Bundled initial data renders with the shell — no full-screen
  // loading wait. The full shards swap in behind the banner.
  const [dataset, setDataset] = useState<Dataset | null>(INITIAL_DATASET);
  const [history, setHistory] = useState<Record<string, { site_id: string; price_yen: number; fetched_at: string }[]>>({});
  const [error, setError] = useState<string | null>(null);
  // Full-load failure after the initial paint: keep the page, show a banner.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadProgress, setLoadProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [slowLoad, setSlowLoad] = useState(false);
  // `filters` is what the list shows; `draft` is what the form edits.
  // Nothing re-filters until 検索 (or Enter) applies the draft.
  const [filters, setFilters] = useState<Filters>(() =>
    filtersFromSearchParams(new URLSearchParams(window.location.search)),
  );
  const [draft, setDraft] = useState<DraftFilters>(() => toDraft(filters));
  const [formError, setFormError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Game | null>(null);
  const [favorites, toggleFavorite, clearFavorites] = useLocalStorageSet("kaitori-favorites");
  const [sellList, toggleSell, clearSellList] = useLocalStorageSet("kaitori-sell-list");
  const [recent, setRecent] = useState<string[]>(() =>
    parseStoredStringArray(safeStorageGet("kaitori-recent")).slice(0, 8),
  );
  const [page, setPage] = useState(1);
  const [copied, setCopied] = useState<"top" | "filtered" | "failed" | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const PAGE_SIZE = 50;

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setLoadError(null);
    setLoadProgress(null);
    setSlowLoad(false);
    const slowTimer = setTimeout(() => { if (!cancelled) setSlowLoad(true); }, 8_000);
    // Progressive first paint: the bundled initial dataset (top titles
    // + whole-catalog counts) is already on screen; the full 30 shards
    // stream in behind it and swap in when ready. Search stays disabled
    // until then so nobody filters a partial catalog unknowingly. Only
    // if the bundle somehow lacks initial data do we fetch it.
    if (!INITIAL_DATASET) {
      loadInitial().then((initial) => {
        if (cancelled || !initial) return;
        setDataset((prev) => (prev?.complete ? prev : initial));
      });
    }
    loadDataset((loaded, total) => { if (!cancelled) setLoadProgress({ loaded, total }); })
      .then((data) => {
        if (cancelled) return;
        setDataset(data);
        setLoadError(null);
        // History is only needed inside the detail dialog; fetching its
        // ~1MB up front would compete with the dataset on slow links.
        loadHistory(data.generated_at).then((historyData) => { if (!cancelled) setHistory(historyData); });
      })
      .catch((e: Error) => {
        if (cancelled) return;
        // Already painted from initial data: keep it and offer a retry
        // in the banner instead of blanking the page.
        setDataset((prev) => {
          if (prev) setLoadError(e.message);
          else setError(e.message);
          return prev;
        });
      })
      .finally(() => clearTimeout(slowTimer));
    return () => { cancelled = true; clearTimeout(slowTimer); };
  }, [loadAttempt]);

  const applyDraft = () => {
    const result = draftToFilters(draft);
    if ("error" in result) {
      setFormError(result.error);
      return;
    }
    setFormError(null);
    setFilters(result.filters);
    setDraft(toDraft(result.filters)); // reflect swapped/clamped ranges
    setPage(1);
    // Bring the result list into view: on mobile the form is tall, so
    // without this a successful search looks like nothing happened.
    requestAnimationFrame(() => {
      document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const resetFilters = () => {
    setFilters(DEFAULT_FILTERS);
    setDraft(toDraft(DEFAULT_FILTERS));
    setFormError(null);
    setPage(1);
  };

  /** Platform tiles apply immediately (they are navigation, not form
   *  input), keeping any other unapplied draft edits pending. */
  const applyPlatform = (platform: string) => {
    setFilters((prev) => ({ ...prev, platform }));
    setDraft((prev) => ({ ...prev, platform }));
    setPage(1);
  };

  const hasPendingChanges = useMemo(() => {
    const result = draftToFilters(draft);
    if ("error" in result) return true;
    return filtersToSearchParams(result.filters).toString() !==
      filtersToSearchParams(filters).toString();
  }, [draft, filters]);

  useEffect(() => {
    // Switching titles via 近いタイトル starts the dialog from the top.
    if (selected) dialogRef.current?.scrollTo({ top: 0 });
  }, [selected]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
    window.addEventListener("keydown", onKey);
    // Lock background scroll and move focus into the dialog.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.querySelector<HTMLElement>(".dialog-close")?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [selected]);

  useEffect(() => {
    const params = filtersToSearchParams(filters);
    const query = params.toString();
    try {
      window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
    } catch {
      // A rejected replaceState must never break filtering.
    }
  }, [filters]);

  // Back/forward: re-apply whatever the URL now says.
  useEffect(() => {
    const onPopState = () => {
      const next = filtersFromSearchParams(new URLSearchParams(window.location.search));
      setFilters((prev) => {
        if (filtersToSearchParams(prev).toString() === filtersToSearchParams(next).toString()) {
          return prev;
        }
        setDraft(toDraft(next));
        setFormError(null);
        setPage(1);
        return next;
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const games = dataset?.games ?? [];
  const isComplete = dataset?.complete !== false;
  const totalCount = dataset?.total ?? games.length;
  const filtered = useMemo(() => applyFilters(games, filters, favorites), [games, filters, favorites]);

  // If the list shrinks under the current page (e.g. un-favoriting while
  // お気に入りのみ), settle on the last real page instead of a phantom one.
  useEffect(() => {
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (page > pageCount) setPage(pageCount);
  }, [filtered.length, page]);
  const platforms = useMemo(
    () =>
      sortPlatforms(
        dataset?.platformCounts
          ? Object.keys(dataset.platformCounts)
          : [...new Set(games.map((g) => g.platform))],
      ),
    [dataset, games],
  );
  const hud = useMemo(() => hudInsights(games), [games]);
  const sellGames = useMemo(() => games.filter((g) => sellList.has(g.id)), [games, sellList]);
  const sellTotals = useMemo(
    () => sellSiteTotals(sellGames, dataset?.sites.filter((s) => s.kind === "scraped").map((s) => s.id) ?? []),
    [sellGames, dataset],
  );
  // Pre-normalized titles so suggestion typing never re-normalizes 15k rows.
  const normalizedTitles = useMemo(
    () => new Map(games.map((g) => [g.id, normalizeSearch(g.title)])),
    [games],
  );
  const suggestions = useMemo(() => {
    const q = normalizeSearch(draft.query.trim());
    if (q.length < 1) return [];
    return games
      .filter((g) => (normalizedTitles.get(g.id) ?? "").includes(q))
      .sort((a, b) => (bestPrice(b) ?? 0) - (bestPrice(a) ?? 0))
      .slice(0, 8);
  }, [games, draft.query, normalizedTitles]);
  const makers = useMemo(
    () =>
      dataset?.makers ??
      [...new Set(games.map((g) => g.maker).filter((m): m is string => Boolean(m)))].sort(),
    [dataset, games],
  );
  const genres = useMemo(
    () =>
      dataset?.genres ??
      [...new Set(games.map((g) => g.genre).filter((g): g is string => Boolean(g)))].sort(),
    [dataset, games],
  );
  const platformCounts = useMemo(() => {
    if (dataset?.platformCounts) return new Map(Object.entries(dataset.platformCounts));
    const counts = new Map<string, number>();
    for (const game of games) counts.set(game.platform, (counts.get(game.platform) ?? 0) + 1);
    return counts;
  }, [dataset, games]);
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
  const yearRange =
    dataset?.yearRange ?? (years.length ? [Math.min(...years), Math.max(...years)] : null);

  // A crafted/shared URL naming a platform/maker/genre/site that does not
  // exist would show "すべて" in the select while filtering to zero.
  // Drop unknown values once the real options are known.
  useEffect(() => {
    if (!dataset) return;
    const siteIds = new Set(dataset.sites.filter((site) => site.kind === "scraped").map((site) => site.id));
    setFilters((prev) => {
      const next = {
        ...prev,
        platform: prev.platform && !platforms.includes(prev.platform) ? "" : prev.platform,
        maker: prev.maker && !makers.includes(prev.maker) ? "" : prev.maker,
        genre: prev.genre && !genres.includes(prev.genre) ? "" : prev.genre,
        site: prev.site && !siteIds.has(prev.site) ? "" : prev.site,
      };
      if (JSON.stringify(next) !== JSON.stringify(prev)) {
        setDraft((d) => ({
          ...d,
          platform: next.platform, maker: next.maker, genre: next.genre, site: next.site,
        }));
        return next;
      }
      return prev;
    });
  }, [dataset, platforms, makers, genres]);

  const copyUrl = async (kind: "top" | "filtered", url: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        // Older / insecure contexts: legacy textarea copy, verified.
        const textarea = document.createElement("textarea");
        textarea.value = url;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand("copy");
        textarea.remove();
        if (!ok) throw new Error("copy failed");
      }
      // Stay solid orange until another button is pressed.
      setCopied(kind);
    } catch {
      setCopied("failed");
    }
  };
  const copyShareUrl = () =>
    copyUrl("top", `${window.location.origin}${window.location.pathname}`);
  const copyFilteredUrl = () => copyUrl("filtered", window.location.href);

  const openDetail = (game: Game) => {
    setSelected(game);
    setRecent((prev) => {
      const next = [game.id, ...prev.filter((id) => id !== game.id)].slice(0, 8);
      safeStorageSet("kaitori-recent", JSON.stringify(next));
      return next;
    });
  };

  if (error) {
    return (
      <main className="wrap">
        <p>データの読み込みに失敗しました: {error}</p>
        <button type="button" className="chip" onClick={() => setLoadAttempt((n) => n + 1)}>
          もう一度読み込む
        </button>
      </main>
    );
  }
  if (!dataset) {
    // Keep the page shell in place and lay a translucent overlay on top,
    // instead of swapping to a separate loading screen.
    return (
      <main className="wrap" aria-busy="true">
        <header className="site-header">
          <HeaderScene />
          <div className="header-text">
            <h1>買取価格比較<span className="h1-accent">したったー</span></h1>
            <p className="created-by">created by Ryo</p>
          </div>
        </header>
        <LoadingScreen
          progress={loadProgress}
          slow={slowLoad}
          onRetry={() => setLoadAttempt((n) => n + 1)}
        />
      </main>
    );
  }


  return (
    <main
      className="wrap"
      onClickCapture={(e) => {
        const target = e.target as HTMLElement;
        if (copied && target.closest("button, a") && !target.closest(".copy-button")) {
          setCopied(null);
        }
      }}
    >
      <header className="site-header">
        <HeaderScene />
        <div className="header-text">
          <h1>買取価格比較<span className="h1-accent">したったー</span></h1>
            <p className="created-by">created by Ryo</p>
        </div>
      </header>

      {!isComplete && (
        <p className="loading-banner" role="status" aria-live="polite">
          {loadError ? (
            <>
              残りのデータを読み込めませんでした: {loadError}{" "}
              <button type="button" className="chip small" onClick={() => setLoadAttempt((n) => n + 1)}>
                もう一度読み込む
              </button>
            </>
          ) : (
            <>
              残りのデータを読み込んでいます
              {loadProgress && loadProgress.total > 0
                ? `（${loadProgress.loaded} / ${loadProgress.total}）`
                : ""}
              …検索は読み込み完了後に使えます
            </>
          )}
        </p>
      )}

      <section className="stats" aria-label="今の買取情報">
        <button type="button" className="stat stat-button" disabled={!hud.top}
          onClick={() => hud.top && openDetail(hud.top)}>
          {hud.top ? <PackageArt game={hud.top} /> : <SlimeMascot />}
          <span className="stat-text">
            <span className="stat-label">本日の最高買取額作品</span>
            <strong>{hud.top ? yen(bestPrice(hud.top) ?? 0) : "—"}</strong>
            <span className="stat-sub stat-title">{hud.top ? `${hud.top.title}（${hud.top.platform}）` : "取得中"}</span>
          </span>
        </button>
        <div className="stat">
          <span className="stat-text">
            <span className="stat-label">扱っている件数</span>
            <strong className="stat-count">{totalCount.toLocaleString("ja-JP")}<small>件</small></strong>
            <span className="stat-sub">レトロ作品から最新作品まで</span>
          </span>
        </div>
      </section>


      <section className="platforms" id="platforms" aria-label="取り扱い機種">
        <h2 className="band-heading">取り扱い機種</h2>
        <div className="platform-grid">
          <button type="button" className="platform-tile" aria-pressed={filters.platform === ""}
            disabled={!isComplete} onClick={() => applyPlatform("")}>
            <span className="cart-grip" aria-hidden="true" />
            <span className="cart-label">
              <span className="platform-tile-name">すべて</span>
              <span className="platform-tile-count">{totalCount.toLocaleString("ja-JP")}件</span>
            </span>
          </button>
          {platforms.map((platform) => (
            <button key={platform} type="button" className="platform-tile"
              style={{ "--platform": platformColor(platform) } as CSSProperties}
              aria-pressed={filters.platform === platform} disabled={!isComplete}
              onClick={() => applyPlatform(filters.platform === platform ? "" : platform)}>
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
        <h2 className="band-heading">売りたいリスト</h2>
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
        <h2 className="band-heading">特選タイトル</h2>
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
      <form
        className="filters"
        aria-label="絞り込み"
        onSubmit={(e) => { e.preventDefault(); applyDraft(); }}
      >
        <label className="search">
          <span>名前で検索（かな・英字ゆらぎ対応）</span>
          <input
            type="search"
            value={draft.query}
            maxLength={MAX_QUERY_LENGTH}
            placeholder="ポケモン / モンスターハンター / スマブラ"
            onChange={(e) => setDraft({ ...draft, query: e.target.value.slice(0, MAX_QUERY_LENGTH) })}
          />
          {suggestions.length > 0 && normalizeSearch(draft.query.trim()) !== normalizeSearch(suggestions[0]?.title ?? "") && (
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
          <select value={draft.platform} onChange={(e) => setDraft({ ...draft, platform: e.target.value })}>
            <option value="">すべて</option>
            {platforms.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>
          <span>メーカー</span>
          <select value={draft.maker} onChange={(e) => setDraft({ ...draft, maker: e.target.value })}>
            <option value="">すべて</option>
            {makers.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label>
          <span>ジャンル</span>
          <select value={draft.genre} onChange={(e) => setDraft({ ...draft, genre: e.target.value })}>
            <option value="">すべて</option>
            {genres.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <label>
          <span>買取サイト</span>
          <select value={draft.site} onChange={(e) => setDraft({ ...draft, site: e.target.value })}>
            <option value="">すべて</option>
            {dataset.sites.filter((s) => s.kind === "scraped").map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>発売年{yearRange ? `（${yearRange[0]}–${yearRange[1]}）` : ""}</span>
          <span className="range">
            <input type="text" inputMode="numeric" pattern="[0-9]*"
              placeholder="1995年から" aria-label="発売年（から）" value={draft.yearFrom}
              onChange={(e) => setDraft({ ...draft, yearFrom: digitsOnly(e.target.value, 4) })} />
            <input type="text" inputMode="numeric" pattern="[0-9]*"
              placeholder="2005年まで" aria-label="発売年（まで）" value={draft.yearTo}
              onChange={(e) => setDraft({ ...draft, yearTo: digitsOnly(e.target.value, 4) })} />
          </span>
        </label>
        <label>
          <span>最高買取価格（円）</span>
          <span className="range">
            <input type="text" inputMode="numeric" pattern="[0-9]*"
              placeholder="1,000円から" aria-label="最高買取価格（下限）" value={draft.priceMin}
              onChange={(e) => setDraft({ ...draft, priceMin: digitsOnly(e.target.value, 8) })} />
            <input type="text" inputMode="numeric" pattern="[0-9]*"
              placeholder="10,000円まで" aria-label="最高買取価格（上限）" value={draft.priceMax}
              onChange={(e) => setDraft({ ...draft, priceMax: digitsOnly(e.target.value, 8) })} />
          </span>
        </label>
        <label>
          <span>並び替え</span>
          <select value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value as Filters["sort"] })}>
            <option value="price-desc">価格が高い順</option>
            <option value="price-asc">価格が安い順</option>
            <option value="year-desc">発売年が新しい順</option>
            <option value="year-asc">発売年が古い順</option>
            <option value="title">名前順</option>
          </select>
        </label>
        <div className="filter-actions price-quick" aria-label="価格帯クイックフィルタ">
          {([
            ["価格帯すべて", "", ""],
            ["〜500円", "", "500"],
            ["500〜2,000円", "500", "2000"],
            ["2,000〜10,000円", "2000", "10000"],
            ["10,000円〜", "10000", ""],
          ] as [string, string, string][]).map(([label, min, max]) => (
            <button key={label} type="button" className="chip"
              aria-pressed={draft.priceMin === min && draft.priceMax === max}
              onClick={() => setDraft({ ...draft, priceMin: min, priceMax: max })}>
              {label}
            </button>
          ))}
        </div>
        <div className="filter-actions">
          <button type="button" className="chip" aria-pressed={draft.onlyPriced}
            onClick={() => setDraft({ ...draft, onlyPriced: !draft.onlyPriced })}>価格ありのみ</button>
          <button type="button" className="chip" aria-pressed={draft.onlyFavorites}
            onClick={() => setDraft({ ...draft, onlyFavorites: !draft.onlyFavorites })}>お気に入りのみ</button>
          <button type="button" className="chip" onClick={resetFilters}>リセット</button>
          {favorites.size > 0 && (
            <button type="button" className="chip" onClick={clearFavorites}>お気に入りを消す</button>
          )}
        </div>
        <div className="filter-search-row">
          <button type="submit" className="chip search-submit" aria-pressed={hasPendingChanges} disabled={!isComplete}>
            検索する
          </button>
          {hasPendingChanges && (
            <span className="pending-note" role="status">未適用の変更があります。「検索する」かEnterで絞り込みます。</span>
          )}
          {formError && <span className="form-error" role="alert">{formError}</span>}
        </div>
      </form>

      {recent.length > 0 && (
        <p className="recent">
          最近見た:{" "}
          <button type="button" className="chip small" onClick={() => { setRecent([]); safeStorageSet("kaitori-recent", "[]"); }}>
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
        // While shards stream in, the initial top titles are only the
        // unfiltered first page: show them as such, and never present a
        // partial filtered result (or a phantom 0件) as final.
        const partialDefault = !isComplete && filtersToSearchParams(filters).toString() === "";
        const partialFiltered = !isComplete && !partialDefault;
        return (
          <>
            <p className="count" id="results">
              {partialFiltered ? (
                <>データを読み込んでいます…完了後に絞り込み結果を表示します</>
              ) : partialDefault ? (
                <>
                  {totalCount.toLocaleString("ja-JP")}件中 上位{Math.min(PAGE_SIZE, filtered.length)}件を表示
                  （残りを読み込み中・価格が高い順）
                </>
              ) : (
                <>
                  {filtered.length.toLocaleString("ja-JP")}件中 {from.toLocaleString("ja-JP")}–{to.toLocaleString("ja-JP")}件を表示
                  （{current} / {pageCount}ページ・{{
                    "price-desc": "価格が高い順", "price-asc": "価格が安い順",
                    "year-desc": "発売年が新しい順", "year-asc": "発売年が古い順", title: "名前順",
                  }[filters.sort]}）
                </>
              )}
            </p>
            {isComplete && pageCount > 1 && pager}
            {!partialFiltered && (
            <ul className="game-list">
              {(partialDefault ? filtered.slice(0, PAGE_SIZE) : filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)).map((game) => (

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
            </div>
            <div className="game-actions">
              <button
                type="button"
                className="chip small"
                aria-pressed={favorites.has(game.id)}
                aria-label={`${game.title}をお気に入り${favorites.has(game.id) ? "から外す" : "に追加"}`}
                onClick={() => toggleFavorite(game.id)}
              >
                {favorites.has(game.id) ? "お気に入り中" : "お気に入り"}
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
            )}
            {isComplete && pageCount > 1 && pager}
          </>
        );
      })()}
      {isComplete && filtered.length === 0 && (
        <div className="empty-results" role="status">
          <p>条件に合うタイトルがありませんでした。</p>
          <p className="empty-results-note">条件をゆるめるか、リセットして最初から探してみてください。</p>
          <button type="button" className="chip" onClick={resetFilters}>条件をリセットする</button>
        </div>
      )}

      {!selected && (
      <button type="button" className="back-to-top" aria-label="トップへ戻る"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>▲</button>
      )}
      <nav className="bottom-nav" aria-label="ショートカット">
        <a href="#search">検索</a>
        <a href="#platforms">機種</a>
        <a href="#featured">特選</a>
        <button type="button" disabled={!isComplete} onClick={() => {
          setFilters((prev) => ({ ...prev, onlyFavorites: true }));
          setDraft((prev) => ({ ...prev, onlyFavorites: true }));
          setPage(1);
          document.getElementById("results")?.scrollIntoView({ behavior: "smooth" });
        }}>お気に入り</button>
        <a href="#sell-list">売りたい{sellGames.length > 0 ? `(${sellGames.length})` : ""}</a>
      </nav>

      <section className="share-panel" aria-label="みんなにおすすめ">
        <h2 className="band-heading">みんなにおすすめしてね！</h2>
        <div className="share-box">
          <p>買取価格比較したったーを友だちにも教えてあげよう。</p>
          <div className="share-actions">
            <button type="button" className="chip copy-button" aria-pressed={copied === "top"} onClick={copyShareUrl}>
              {copied === "top" ? "コピーしたよ！" : "トップページのURLをコピー"}
            </button>
            <button type="button" className="chip copy-button" aria-pressed={copied === "filtered"} onClick={copyFilteredUrl}>
              {copied === "filtered" ? "コピーしたよ！" : "今の絞り込み条件のURLをコピー"}
            </button>
            {copied === "failed" && (
              <p className="form-error" role="alert">コピーできませんでした。URLを長押ししてコピーしてください。</p>
            )}
          </div>
        </div>
      </section>

      <section className="share-panel" aria-label="お問い合わせ">
        <h2 className="band-heading">お問い合わせ</h2>
        <div className="share-box">
          <p>不具合や価格の間違いなど、気づいたことがあればメールで教えてね。</p>
          <div className="share-actions">
            <a className="chip contact-link"
              href="mailto:urase0907@gmail.com?subject=%E8%B2%B7%E5%8F%96%E4%BE%A1%E6%A0%BC%E6%AF%94%E8%BC%83%E3%81%97%E3%81%9F%E3%81%A3%E3%81%9F%E3%83%BC%E3%81%AB%E3%81%A4%E3%81%84%E3%81%A6&body=%E3%81%8A%E5%95%8F%E3%81%84%E5%90%88%E3%82%8F%E3%81%9B%E5%86%85%E5%AE%B9%3A%0A">
              管理者にメールする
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
            onKeyDown={(e) => {
              if (e.key === "Escape") setSelected(null);
              if (e.key === "Tab") {
                // Keep focus inside the modal instead of tabbing behind it.
                const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
                  "button, a[href], input, select, [tabindex]:not([tabindex='-1'])",
                );
                if (!focusables || focusables.length === 0) return;
                const first = focusables[0]!;
                const last = focusables[focusables.length - 1]!;
                if (e.shiftKey && document.activeElement === first) {
                  e.preventDefault();
                  last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                  e.preventDefault();
                  first.focus();
                }
              }
            }}
          >
            <button type="button" className="chip dialog-close" onClick={() => setSelected(null)}>閉じる</button>
            <div className="dialog-head">
              <PackageArt game={selected} />
              <div>
                <h2>{selected.title}</h2>
                <p>{[selected.platform, selected.year ? `${selected.year}年` : null, selected.maker, selected.genre].filter(Boolean).join(" / ")}</p>
                {imageCredit(selected) && <p className="credit">{imageCredit(selected)}</p>}
                {selected.image_url?.match(/(\d{13})\./)?.[1] && (
                  <p className="credit">JANコード: {selected.image_url.match(/(\d{13})\./)?.[1]}</p>
                )}
              </div>
            </div>
            <h3>サイト別買取価格</h3>
            <PriceBars game={selected} />
            {selected.quotes.map((quote) => (
              <p key={quote.site_id} className="quote-note">
                {quote.site_name ?? SITE_NAMES[quote.site_id] ?? quote.site_id}
                {quote.source_title ? `: 「${quote.source_title}」` : ""}{" "}
                {quote.condition ?? (quote.site_id === REFERENCE_SITE_ID ? "参考価格（宅配買取・店舗価格とは別）" : "通常版・完品想定")}、取得 {dateLabel(quote.fetched_at ?? dataset.generated_at)}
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
                {favorites.has(selected.id) ? "お気に入り中" : "お気に入り"}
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
