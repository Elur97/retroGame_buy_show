"""Build public/data/games.json (+ history.json) from scraped listings.

Usage:
    python -m kaitori_pipeline.build [--limit N] [--skip-netoff]

Prices are only ever copied from fetched listings. A title with no
matching listing keeps an empty quotes list (UI shows 価格未取得).
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import jsonschema

from .catalog import CATALOG
from .models import CatalogEntry, Dataset, GameRecord, PriceQuote
from .normalize import has_foreign_platform_prefix, is_limited_edition, match_score
from .scrapers import Listing, PoliteClient, scrape_bookoff, scrape_furu1, scrape_netoff
from .sites import SITES, SITE_BY_ID, build_links
from .store import HistoryStore

ROOT = Path(__file__).resolve().parents[3]
NETOFF_PLATFORM = {
    "ニンテンドーDS": "DS",
    "ニンテンドー3DS": "3DS",
    "プレイステーション": "PS1",
    "プレイステーション2": "PS2",
    "プレイステーション3": "PS3",
    "プレイステーション4": "PS4",
    "プレイステーション5": "PS5",
    "プレイステーションポータブル": "PSP",
    "プレイステーションヴィータ": "PS Vita",
    "NintendoSwitch": "Switch",
    "NintendoSwitch2": "Switch 2",
    "Wii": "Wii",
    "WiiU": "Wii U",
    "ゲームキューブ": "GC",
    "ゲームボーイアドバンス": "GBA",
    "レトロゲーム": None,  # ambiguous: rely on title match only
}


def pick_best(entry: CatalogEntry, listings: list[Listing]) -> Listing | None:
    best: Listing | None = None
    best_score = 0
    for listing in listings:
        if has_foreign_platform_prefix(listing.title, entry.platform):
            continue
        hint = listing.platform_hint
        if listing.site_id == "netoff":
            import unicodedata

            raw = unicodedata.normalize("NFKC", hint or "").replace(" ", "").replace("　", "")
            hint = NETOFF_PLATFORM.get(raw, raw or None)
            if hint is None and raw not in ("", "レトロゲーム"):
                continue
        if hint and hint != entry.platform:
            continue
        score = match_score(entry.title, entry.platform, listing.title)
        if score == 0:
            score = match_score(entry.search_keyword, entry.platform, listing.title)
        if is_limited_edition(listing.title):
            score -= 30  # prefer the standard edition
        if score > best_score:
            best, best_score = listing, score
    return best if best_score >= 40 else None


def to_quote(listing: Listing, fetched_at: datetime) -> PriceQuote:
    return PriceQuote(
        site_id=listing.site_id,
        site_name=SITE_BY_ID[listing.site_id].name,
        price_yen=listing.price_yen,
        condition="限定版・セット等" if is_limited_edition(listing.title) else "通常版・完品想定",
        source_title=listing.title,
        source_url=listing.url,
        fetched_at=fetched_at,
    )


def build(limit: int | None = None, skip_netoff: bool = False) -> Dataset:
    fetched_at = datetime.now(timezone.utc)
    client = PoliteClient(ROOT / "pipeline" / ".cache")
    store = HistoryStore(ROOT / "pipeline" / "price_history.sqlite3")
    bookoff_listings = scrape_bookoff(client)
    print(f"bookoff listings: {len(bookoff_listings)}")

    games: list[GameRecord] = []
    entries = CATALOG[:limit] if limit else CATALOG
    for entry in entries:
        quotes: list[PriceQuote] = []
        image_url: str | None = None
        image_credit: str | None = None

        furu1_best = pick_best(entry, scrape_furu1(client, entry.search_keyword))
        if furu1_best:
            quotes.append(to_quote(furu1_best, fetched_at))

        bookoff_best = pick_best(entry, bookoff_listings)
        if bookoff_best:
            quotes.append(to_quote(bookoff_best, fetched_at))
            if bookoff_best.image_url:
                image_url, image_credit = bookoff_best.image_url, "画像: ブックオフ公式リスト"

        if not skip_netoff:
            netoff_best = pick_best(entry, scrape_netoff(client, entry.search_keyword))
            if netoff_best:
                quotes.append(to_quote(netoff_best, fetched_at))
                if not image_url and netoff_best.image_url:
                    image_url, image_credit = netoff_best.image_url, "画像: ネットオフ"

        for quote in quotes:
            store.record(entry.id, quote)
        games.append(
            GameRecord(
                id=entry.id,
                title=entry.title,
                platform=entry.platform,
                year=entry.year,
                maker=entry.maker,
                genre=entry.genre,
                aliases=entry.aliases,
                image_url=image_url,
                image_credit=image_credit,
                quotes=sorted(quotes, key=lambda q: -q.price_yen),
                links=build_links(entry.title, entry.platform),
            )
        )
        print(f"{entry.id}: {len(quotes)} quotes")

    dataset = Dataset(generated_at=fetched_at, sites=SITES, games=games)

    out_dir = ROOT / "public" / "data"
    out_dir.mkdir(parents=True, exist_ok=True)
    payload = json.loads(dataset.model_dump_json())
    schema = json.loads((ROOT / "pipeline" / "schema" / "games.schema.json").read_text())
    jsonschema.validate(payload, schema)
    (out_dir / "games.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    history = {game.id: store.history(game.id) for game in games}
    (out_dir / "history.json").write_text(
        json.dumps(history, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    store.close()
    priced = sum(1 for g in games if g.quotes)
    print(f"games={len(games)} priced={priced} quotes={sum(len(g.quotes) for g in games)}")
    return dataset


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--skip-netoff", action="store_true")
    args = parser.parse_args()
    build(limit=args.limit, skip_netoff=args.skip_netoff)


if __name__ == "__main__":
    main()
