import type { Game } from "./data";
import { bestPrice, REFERENCE_SITE_ID } from "./filter";

/** Hardware/bundles never headline the HUD or featured ranking.
 *  Capacity figures (1TB/500GB/256MB) mark console listings that drop
 *  the word 本体; the lookahead keeps "2 GBA" software titles in. */
export const HARDWARE_RE =
  /本体|コントローラ|周辺機器|ハードセット|同梱|セット|CFIJ?\d|CUH\d|\d+\s*(?:TB|GB|MB)(?![A-Za-z])|^Pro(?=[\s　0-9ァ-ヶー])/;
export const isSoftware = (game: Game) => !HARDWARE_RE.test(game.title);

export interface HudInsights {
  top: Game | null;
}

/** Facts a seller actually acts on, computed only from real quotes. */
export function hudInsights(games: Game[]): HudInsights {
  let top: Game | null = null;
  for (const game of games) {
    if (!isSoftware(game)) continue;
    const best = bestPrice(game);
    if (best === null) continue;
    if (!top || best > (bestPrice(top) ?? 0)) top = game;
  }
  return { top };
}

export interface SellSiteTotal {
  siteId: string;
  isReference: boolean;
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
      return {
        siteId,
        isReference: siteId === REFERENCE_SITE_ID,
        total,
        pricedCount,
        missingCount: games.length - pricedCount,
      };
    })
    // Store sites ranked by total; the reference row always goes last so
    // it can never read as "一番得".
    .sort((a, b) => Number(a.isReference) - Number(b.isReference) || b.total - a.total);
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

/** Cartridge shelf order: newest consoles first (Switch 2 on the left). */
export const PLATFORM_ORDER = [
  "Switch 2", "Xbox Series", "PS5", "Switch", "Xbox One", "PS4", "Wii U",
  "PS Vita", "3DS", "Wii", "PS3", "Xbox 360", "PSP", "DS", "Xbox", "PS2",
  "GC", "GBA", "DC", "N64", "ネオジオ", "PS1", "SS", "SFC", "GB", "MD",
  "PCE", "FC", "PC", "レトロ",
];
export const sortPlatforms = (platforms: string[]) =>
  [...platforms].sort(
    (a, b) =>
      (PLATFORM_ORDER.indexOf(a) === -1 ? 99 : PLATFORM_ORDER.indexOf(a)) -
      (PLATFORM_ORDER.indexOf(b) === -1 ? 99 : PLATFORM_ORDER.indexOf(b)),
  );
