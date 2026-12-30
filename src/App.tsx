import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { loadDataset, loadHistory, type Dataset, type Game } from "./lib/data";
import {
  applyFilters,
  bestPrice,
  DEFAULT_FILTERS,
  filtersFromSearchParams,
  filtersToSearchParams,
  type Filters,
} from "./lib/filter";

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
  Xbox: "#107c10", "Xbox One": "#107c10", PC: "#3a3a44", "レトロ": "#8a5a2b",
};
const platformColor = (platform: string) => PLATFORM_COLORS[platform] ?? "#55504a";

/** Shop colours for the comparison bars (bookoff yellow, netoff blue...). */
const SITE_COLORS: Record<string, string> = {
  furuichi: "#e85d04", bookoff: "#d9a400", netoff: "#0072ce",
};
const SITE_NAMES: Record<string, string> = {
  furuichi: "ふるいち（古本市場）", bookoff: "ブックオフ", netoff: "ネットオフ",
};

function useLocalStorageSet(key: string): [Set<string>, (id: string) => void] {
  const [set, setSet] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) =>
    setSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      localStorage.setItem(key, JSON.stringify([...next]));
      return next;
    });
  return [set, toggle];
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
  if (best === null) return <p className="unpriced">価格未取得（各サイトのリンクから確認）</p>;
  return (
    <ul className="price-bars">
      {game.quotes.map((quote) => (
        <li key={quote.site_id} className={quote.price_yen === best ? "best" : ""}>
          <span className="site-name">{quote.site_name ?? SITE_NAMES[quote.site_id] ?? quote.site_id}</span>
          <span className="bar-track">
            <span className="bar" style={{ width: `${Math.max(4, (quote.price_yen / best) * 100)}%`, background: SITE_COLORS[quote.site_id] ?? "var(--muted)" }} />
          </span>
          <a href={quote.source_url} target="_blank" rel="noopener noreferrer">
            {yen(quote.price_yen)}
          </a>
          {quote.price_yen === best && game.quotes.length > 1 && <span className="best-badge">最高</span>}
          {game.quotes.length > 1 && quote.price_yen < best && (
            <span className="diff">-{yen(best - quote.price_yen)}</span>
          )}
        </li>
      ))}
    </ul>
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
  const [favorites, toggleFavorite] = useLocalStorageSet("kaitori-favorites");
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("kaitori-recent") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const [dark, setDark] = useState(() => localStorage.getItem("kaitori-theme") === "dark");
  const [visibleCount, setVisibleCount] = useState(100);
  const [queryInput, setQueryInput] = useState(filters.query);

  useEffect(() => {
    loadDataset().then(setDataset).catch((e: Error) => setError(e.message));
    loadHistory().then(setHistory);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("kaitori-theme", dark ? "dark" : "light");
  }, [dark]);

  // Debounce the search box so filtering thousands of records does not run
  // on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.query === queryInput ? prev : { ...prev, query: queryInput }));
    }, 200);
    return () => clearTimeout(timer);
  }, [queryInput]);

  useEffect(() => {
    setVisibleCount(100);
  }, [filters]);

  useEffect(() => {
    const params = filtersToSearchParams(filters);
    const query = params.toString();
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }, [filters]);

  const games = dataset?.games ?? [];
  const filtered = useMemo(() => applyFilters(games, filters, favorites), [games, filters, favorites]);
  const platforms = useMemo(() => [...new Set(games.map((g) => g.platform))], [games]);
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
        .filter((g) => bestPrice(g) !== null)
        .sort((a, b) => (bestPrice(b) ?? 0) - (bestPrice(a) ?? 0))
        .slice(0, 4),
    [games],
  );
  const years = games.map((g) => g.year).filter((y): y is number => y !== null);
  const stats = useMemo(() => {
    const byPlatform = new Map<string, number[]>();
    for (const game of games) {
      const best = bestPrice(game);
      if (best !== null) byPlatform.set(game.platform, [...(byPlatform.get(game.platform) ?? []), best]);
    }
    return [...byPlatform.entries()]
      .map(([platform, prices]) => ({
        platform,
        count: prices.length,
        avg: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
        max: Math.max(...prices),
      }))
      .sort((a, b) => b.avg - a.avg);
  }, [games]);

  const openDetail = (game: Game) => {
    setSelected(game);
    setRecent((prev) => {
      const next = [game.id, ...prev.filter((id) => id !== game.id)].slice(0, 8);
      localStorage.setItem("kaitori-recent", JSON.stringify(next));
      return next;
    });
  };

  if (error) return <main className="wrap"><p>データの読み込みに失敗しました: {error}</p></main>;
  if (!dataset) return <main className="wrap"><p>読み込み中…</p></main>;

  const pricedCount = games.filter((g) => g.quotes.length > 0).length;

  return (
    <main className="wrap">
      <header className="site-header">
        <div>
          <p className="eyebrow">RETRO → NOW / BUYBACK PRICE INDEX</p>
          <h1>買取価格比較<span className="h1-accent">したったー</span></h1>
          <div className="platform-stripe" aria-hidden="true">
            {Object.entries(PLATFORM_COLORS).map(([name, color]) => (
              <span key={name} style={{ background: color }} title={name} />
            ))}
          </div>
        </div>
        <button type="button" className="chip" onClick={() => setDark(!dark)} aria-pressed={dark}>
          {dark ? "ライト" : "ダーク"}
        </button>
      </header>

      <section className="stats" aria-label="統計">
        <div className="stat"><span className="stat-label">TITLE</span><strong>{games.length}</strong><span className="stat-sub">収録タイトル</span></div>
        <div className="stat stat-hp">
          <span className="stat-label">PRICED</span><strong>{pricedCount}<small>/{games.length}</small></strong>
          <span className="hp-track" aria-hidden="true">
            <span className="hp-fill" style={{ width: `${games.length ? (pricedCount / games.length) * 100 : 0}%` }} />
          </span>
          <span className="stat-sub">価格取得済み</span>
        </div>
        <div className="stat"><span className="stat-label">DATA</span><strong>{games.reduce((n, g) => n + g.quotes.length, 0)}</strong><span className="stat-sub">価格データ件数</span></div>
        <div className="stat"><span className="stat-label">HARD</span><strong>{platforms.length}</strong><span className="stat-sub">機種</span></div>
      </section>


      <section className="platforms" aria-label="取り扱い機種">
        <h2 className="band-heading">取り扱い機種</h2>
        <div className="platform-grid">
          <button type="button" className="platform-tile" aria-pressed={filters.platform === ""}
            onClick={() => setFilters({ ...filters, platform: "" })}>
            <span className="cart-grip" aria-hidden="true" />
            <span className="cart-label">
              <span className="platform-tile-name">すべて</span>
              <span className="platform-tile-count">{games.length}件</span>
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

      <section className="featured" aria-label="特選タイトル">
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

      <h2 className="band-heading">買取価格を調べる</h2>
      <section className="filters" aria-label="絞り込み">
        <label className="search">
          <span>名前で検索（かな・英字ゆらぎ対応）</span>
          <input
            type="search"
            value={queryInput}
            placeholder="例: クロノ / pokemon / ぽけもん"
            onChange={(e) => setQueryInput(e.target.value)}
          />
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
        <div className="filter-actions">
          <button type="button" className="chip" aria-pressed={filters.onlyPriced}
            onClick={() => setFilters({ ...filters, onlyPriced: !filters.onlyPriced })}>価格ありのみ</button>
          <button type="button" className="chip" aria-pressed={filters.onlyFavorites}
            onClick={() => setFilters({ ...filters, onlyFavorites: !filters.onlyFavorites })}>お気に入りのみ</button>
          <button type="button" className="chip" onClick={() => { setFilters(DEFAULT_FILTERS); setQueryInput(""); }}>リセット</button>
          <button type="button" className="chip"
            onClick={() => navigator.clipboard?.writeText(window.location.href)}>共有URLをコピー</button>
        </div>
      </section>

      {recent.length > 0 && (
        <p className="recent">
          最近見た:{" "}
          {recent.map((id) => games.find((g) => g.id === id)).filter(Boolean).map((game) => (
            <button key={game!.id} type="button" className="chip small" onClick={() => openDetail(game!)}>
              {game!.title}
            </button>
          ))}
        </p>
      )}

      <p className="count">{filtered.length}件中 {Math.min(visibleCount, filtered.length)}件を表示中</p>
      <ul className="game-list">
        {filtered.slice(0, visibleCount).map((game) => (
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
            </div>
          </li>
        ))}
      </ul>
      {filtered.length > visibleCount && (
        <p className="show-more">
          <button type="button" className="chip" onClick={() => setVisibleCount((n) => n + 200)}>
            ▶ もっと見る（残り{filtered.length - visibleCount}件）
          </button>
        </p>
      )}
      {filtered.length === 0 && <p>条件に合うタイトルがありません。</p>}

      <section className="dashboard" aria-label="機種別統計">
        <h2>機種別の買取価格（最高価格ベース）</h2>
        <table>
          <thead><tr><th>機種</th><th>価格取得タイトル数</th><th>平均</th><th>最高</th></tr></thead>
          <tbody>
            {stats.map((row) => (
              <tr key={row.platform}>
                <td>{row.platform}</td><td>{row.count}</td><td>{yen(row.avg)}</td><td>{yen(row.max)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <footer className="site-footer">
        価格出典: ふるいち / ブックオフ / ネットオフ（取得 {dateLabel(dataset.generated_at)}）・詳細はREADME参照
      </footer>

      {selected && (
        <div className="dialog-backdrop" role="presentation" onClick={() => setSelected(null)}>
          <div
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
                      {dateLabel(point.fetched_at)} / {point.site_id} / {yen(point.price_yen)}
                    </li>
                  ))}
                </ul>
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
