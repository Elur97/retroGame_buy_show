import type { Game } from "./data";
import { bestPrice } from "./filter";

/** Hardware/bundles never headline the HUD or featured ranking. */
export const HARDWARE_RE = /本体|コントローラ|周辺機器|ハードセット|同梱|セット|CFIJ?\d/;
export const isSoftware = (game: Game) => !HARDWARE_RE.test(game.title);

export interface HudInsights {
  top: Game | null;
  biggestGap: { game: Game; gap: number } | null;
  comparableCount: number;
}

/** Facts a seller actually acts on, computed only from real quotes. */
export function hudInsights(games: Game[]): HudInsights {
  let top: Game | null = null;
  let biggestGap: HudInsights["biggestGap"] = null;
  let comparableCount = 0;
  for (const game of games) {
    if (game.quotes.length > 1) comparableCount += 1;
    if (!isSoftware(game)) continue;
    const best = bestPrice(game);
    if (best === null) continue;
    if (!top || best > (bestPrice(top) ?? 0)) top = game;
    if (game.quotes.length > 1) {
      const gap = best - Math.min(...game.quotes.map((q) => q.price_yen));
      if (!biggestGap || gap > biggestGap.gap) biggestGap = { game, gap };
    }
  }
  return { top, biggestGap, comparableCount };
}

export interface SellSiteTotal {
  siteId: string;
  total: number;
  pricedCount: number;
  missingCount: number;
}

/** Per-site totals for a sell list: where does the whole pile pay most?
 *  Titles a site has no quote for count as missing, never as ¥0 silently
 *  (the UI shows the missing count next to the total). */
export function sellSiteTotals(games: Game[], siteIds: string[]): SellSiteTotal[] {
  return siteIds
    .map((siteId) => {
      let total = 0;
      let pricedCount = 0;
      for (const game of games) {
        const quote = game.quotes.find((q) => q.site_id === siteId);
        if (quote) {
          total += quote.price_yen;
          pricedCount += 1;
        }
      }
      return { siteId, total, pricedCount, missingCount: games.length - pricedCount };
    })
    .sort((a, b) => b.total - a.total);
}

/** Sum of each title's best quote (the optimistic ceiling for a list). */
export function bestPriceTotal(games: Game[]): number {
  return games.reduce((sum, game) => sum + (bestPrice(game) ?? 0), 0);
}

/** Related titles for the detail dialog: same series head-word first,
 *  then same maker on the same platform, best price first. */
export function relatedGames(games: Game[], target: Game, limit = 6): Game[] {
  const head = target.title.split(/[\s　:：\-]/)[0] ?? "";
  const scored: { game: Game; score: number }[] = [];
  for (const game of games) {
    if (game.id === target.id) continue;
    let score = 0;
    if (head.length >= 2 && game.title.startsWith(head)) score += 3;
    if (target.maker && game.maker === target.maker && game.platform === target.platform) score += 2;
    else if (game.platform === target.platform && target.genre && game.genre === target.genre) score += 1;
    if (score > 0) scored.push({ game, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || (bestPrice(b.game) ?? 0) - (bestPrice(a.game) ?? 0))
    .slice(0, limit)
    .map((entry) => entry.game);
}

/** Console release-era order for the cartridge shelf (oldest first). */
export const PLATFORM_ORDER = [
  "FC", "PCE", "MD", "GB", "SFC", "SS", "PS1", "N64", "DC", "GBA", "GC",
  "PS2", "Xbox", "DS", "PSP", "Xbox 360", "PS3", "Wii", "3DS", "PS Vita",
  "Wii U", "PS4", "Xbox One", "Switch", "PS5", "Switch 2", "PC", "レトロ",
];
export const sortPlatforms = (platforms: string[]) =>
  [...platforms].sort(
    (a, b) =>
      (PLATFORM_ORDER.indexOf(a) === -1 ? 99 : PLATFORM_ORDER.indexOf(a)) -
      (PLATFORM_ORDER.indexOf(b) === -1 ? 99 : PLATFORM_ORDER.indexOf(b)),
  );
