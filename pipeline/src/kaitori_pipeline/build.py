"""Build the sharded dataset under public/data/ from scraped listings.

Usage:
    python -m kaitori_pipeline.build [--max-records N]
        [--furu1-pages N] [--netoff-requests N] [--skip-furu1] [--skip-netoff]

Strategy (bulk, not per-title keyword search):
- netoff: enumerate the whole game buyback list (~35k listings, ~180 GETs)
- furuichi: enumerate the whole game buyback list (~16k listings, ~412 GETs)
- bookoff: high-price list pages (main list + pickup, deduped by JAN)
Hosts are fetched in parallel threads; each host still gets >=1.2s between
requests and 12h HTTP caching via PoliteClient.

Records: the curated catalog (112 titles with year/maker/genre) is always
kept. Bulk listings become records keyed by platform + normalized title;
listings from other sites merge into a record only on an exact normalized
title+platform match (no fuzzy merging, so sequels/editions never mix).
Every record is shipped by default (--max-records 0 = no cap): capping at
15,000 silently dropped minor titles (e.g. キャプテン翼3) that users search
for. Shards use a compact tuple encoding (see compact_game) so the full
catalogue stays fast to download; a positive --max-records still caps by
round-robin over platforms for experiments.

Prices are only ever copied from fetched listings. Metadata that is not
known (year/maker/genre for bulk titles) stays unset.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import jsonschema

from .catalog import CATALOG
from .models import CatalogEntry, Dataset, GameRecord, PriceQuote
from .normalize import (
    PLATFORM_PREFIXES,
    has_foreign_platform_prefix,
    is_limited_edition,
    match_score,
    normalize,
    strip_platform_prefix,
)
from .scrapers import (
    Listing,
    PoliteClient,
    scrape_bookoff,
    scrape_furu1_all,
    scrape_netoff_all,
)
from .sites import SITES
from .store import HistoryStore

ROOT = Path(__file__).resolve().parents[3]

# netoff author column (NFKC, spaces removed) -> our platform name.
# None = not a game software record (hardware / accessories): skipped.
NETOFF_PLATFORM: dict[str, str | None] = {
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
    "XboxOne": "Xbox One",
    "Xbox360": "Xbox 360",
    "Xbox": "Xbox",
    "PCゲーム": "PC",
    "レトロゲーム": "レトロ",  # refined from the title prefix when possible
    "本体/周辺機器": None,
    "本体／周辺機器": None,
}

BOOKOFF_PLATFORM_NFKC = {
    "NintendoSwitch2": "Switch 2",
    "NintendoSwitch": "Switch",
    "プレイステーション5": "PS5",
    "PS5": "PS5",
    "プレイステーション4": "PS4",
    "PS4": "PS4",
    "ニンテンドー3DS": "3DS",
    "ニンテンドーDS": "DS",
    "ゲームボーイアドバンス": "GBA",
    "スーパーファミコン": "SFC",
    "ファミリーコンピュータ": "FC",
    "Nintendo64": "N64",
    "ゲームキューブ": "GC",
    "ゲーム機本体": None,
    "Switch2": "Switch 2",
    "Switch": "Switch",
    "ゲームボーイ": "GB",
    "ファミコン": "FC",
    "GBA": "GBA",
    "SFC": "SFC",
    "レトロゲーム機本体": None,
    "ミニ・復刻版レトロゲーム機": None,
    "レトロフリーク": None,
}

_PREFIX_TO_PLATFORM = {
    variant.lower(): platform
    for platform, prefixes in PLATFORM_PREFIXES.items()
    for prefix in prefixes
    for variant in (prefix, f"Z{prefix}")
}
# Longest-first so Switch2 wins over Switch, PS5 over PS, etc.
_PREFIXES_SORTED = sorted(_PREFIX_TO_PLATFORM, key=len, reverse=True)


def infer_platform_from_title(title: str) -> str | None:
    text = unicodedata.normalize("NFKC", title).strip().lower()
    for prefix in _PREFIXES_SORTED:
        if text.startswith(prefix):
            return _PREFIX_TO_PLATFORM[prefix]
    return None


# Hardware / accessory listings that leak in under a software platform
# heading (e.g. furuichi lists PS5 consoles under the "PS5" heading).
# Narrow on purpose: software bundles like "ダブルパック", controller
# bundles ("太鼓の達人 同梱版") or "【ゲート本体・シール付】…"
# (a toy bundled with the game) stay.
# Console listings often drop the word 本体 entirely and lead with the
# storage capacity or model instead: "Pro 1TB黒 モンハンWIBスターター",
# "500GB黒 …", "黒250GB+Kinect同梱…", "白256MB内蔵 アーケード".
# A capacity figure (TB/GB/MB, not followed by a letter so "2 GBA"
# stays software) only appears on consoles in these lists.
_HARDWARE_TITLE = re.compile(
    r"本体付|本体同梱|ハードセット|本体セット|周辺機器"
    r"|本体(?=[\s　0-9(（白黒]|$|CFI|同梱|付|セット|パック|\+)"
    r"|^本体|(?<![ァ-ヶー])本体(?=[ァ-ヶー])"
    r"|本体スケルトン|セガサターン本体|ミニ 本体|レトロフリーク"
    r"|(?:SP|Dreamcast|ドリームキャスト|ゲームボーイ[^\s　]*|ニンテンドー[^\s　]*|プレイステーション[^\s　]*)本体"
    r"|\bCFIJ?\d{4,}\b|\bCUH\d{4,}\b|CUH\d"
    r"|\d+\s*(?:TB|GB|MB)(?![A-Za-z])"
    r"|^Pro(?=[\s　0-9ァ-ヶー])"  # PS4 Pro console bundles ("Pro 1TB…", "Proレッド…同梱版")
    r"|(?:ゲームボーイミクロ|ゲームボーイアドバンスSP|GBASP|SP)同梱"
    r"|シャア専用カラー"
    r"|Move\s*スターター"
    r"|コントローラー?$"
)


def is_hardware_title(title: str) -> bool:
    return bool(_HARDWARE_TITLE.search(unicodedata.normalize("NFKC", title)))


def listing_platform(listing: Listing) -> str | None:
    """Resolve a listing's platform; None means skip (hardware etc.)."""
    if is_hardware_title(listing.title):
        return None
    hint = unicodedata.normalize("NFKC", listing.platform_hint or "")
    hint = hint.replace(" ", "").replace("　", "")
    if listing.site_id == "netoff":
        if hint in NETOFF_PLATFORM:
            platform = NETOFF_PLATFORM[hint]
            if platform == "レトロ":
                return infer_platform_from_title(listing.title) or "レトロ"
            return platform
        return infer_platform_from_title(listing.title)
    if listing.site_id == "bookoff":
        if hint in BOOKOFF_PLATFORM_NFKC:
            return BOOKOFF_PLATFORM_NFKC[hint]
        return infer_platform_from_title(listing.title) or (hint or None)
    # furuichi: h5 heading (software) or title prefix (retro).
    furu1_map = {
        "PS": "PS1", "PS2": "PS2", "PS3": "PS3", "PS4": "PS4", "PS5": "PS5",
        "Switch": "Switch", "Switch2": "Switch 2", "3DS": "3DS", "DS": "DS",
        "PSVita": "PS Vita", "PSP": "PSP",
        "ファミコン": "FC", "スーパーファミコン": "SFC", "ニンテンドー64": "N64",
        "ゲームボーイ": "GB", "ゲームボーイアドバンス": "GBA",
        "ゲームキューブ": "GC", "Wii": "Wii", "WiiU": "Wii U",
        "セガサターン": "SS", "ドリームキャスト": "DC", "メガドライブ": "MD",
        "PCエンジン": "PCE", "XBOX": "Xbox", "XBOX360": "Xbox 360",
        "XBOXONE": "Xbox One",
    }
    if hint in furu1_map:
        return furu1_map[hint]
    return infer_platform_from_title(listing.title)


def core_title(listing: Listing, platform: str) -> str:
    return strip_platform_prefix(listing.title, platform).strip()


def record_key(platform: str, title: str) -> str:
    return f"{platform}|{normalize(title)}"


def make_id(key: str) -> str:
    return "g-" + hashlib.sha1(key.encode()).hexdigest()[:12]


def to_quote(listing: Listing, record_title: str) -> PriceQuote:
    return PriceQuote(
        site_id=listing.site_id,
        price_yen=listing.price_yen,
        condition=(
            "限定版・セット等"
            if is_limited_edition(listing.title)
            else "通常版・完品想定"
        ),
        source_title=listing.title if listing.title != record_title else None,
        source_url=listing.url,
    )


def pick_best(entry: CatalogEntry, listings: list[Listing]) -> Listing | None:
    best: Listing | None = None
    best_score = 0
    for listing in listings:
        if has_foreign_platform_prefix(listing.title, entry.platform):
            continue
        platform = listing_platform(listing)
        if platform is not None and platform != entry.platform and platform != "レトロ":
            continue
        score = match_score(entry.title, entry.platform, listing.title)
        if score == 0:
            score = match_score(entry.search_keyword, entry.platform, listing.title)
        if is_limited_edition(listing.title):
            score -= 30  # prefer the standard edition
        if score > best_score:
            best, best_score = listing, score
    return best if best_score >= 40 else None


def fetch_all(
    furu1_pages: int | None,
    netoff_requests: int | None,
    skip_furu1: bool,
    skip_netoff: bool,
) -> dict[str, list[Listing]]:
    cache_dir = ROOT / "pipeline" / ".cache"

    def run(name: str, fn) -> tuple[str, list[Listing]]:
        listings = fn(PoliteClient(cache_dir))
        print(f"{name} listings: {len(listings)}", flush=True)
        return name, listings

    jobs = [("bookoff", lambda c: scrape_bookoff(c))]
    if not skip_furu1:
        jobs.append(("furuichi", lambda c: scrape_furu1_all(c, max_pages=furu1_pages)))
    if not skip_netoff:
        jobs.append(("netoff", lambda c: scrape_netoff_all(c, max_requests=netoff_requests)))
    with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        return dict(pool.map(lambda job: run(*job), jobs))


def build_records(
    by_site: dict[str, list[Listing]],
) -> tuple[list[GameRecord], dict[str, int]]:
    records: dict[str, GameRecord] = {}
    catalog_keys: set[str] = set()

    # Group listings by resolved platform once; catalog matching then only
    # scans same-platform (plus ambiguous レトロ) listings.
    grouped: dict[str, dict[str, list[Listing]]] = {}
    for site_id, listings in by_site.items():
        by_platform: dict[str, list[Listing]] = defaultdict(list)
        for listing in listings:
            platform = listing_platform(listing)
            if platform is not None:
                by_platform[platform].append(listing)
        grouped[site_id] = by_platform

    # 1. Curated catalog first (metadata + fuzzy best-match per site).
    for entry in CATALOG:
        quotes: list[PriceQuote] = []
        image_url: str | None = None
        image_credit: str | None = None
        for site_id in ("furuichi", "bookoff", "netoff"):
            candidates = grouped.get(site_id, {}).get(entry.platform, []) + grouped.get(
                site_id, {}
            ).get("レトロ", [])
            best = pick_best(entry, candidates)
            if best:
                quotes.append(to_quote(best, entry.title))
                if best.image_url and not image_url:
                    image_url = best.image_url
                    image_credit = (
                        "画像: ブックオフ公式リスト"
                        if site_id == "bookoff"
                        else "画像: ネットオフ"
                    )
        record = GameRecord(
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
        )
        key = record_key(entry.platform, entry.title)
        records[key] = record
        catalog_keys.add(key)

    # 2. Bulk listings: netoff first (has year + image), then furuichi,
    #    then bookoff. Exact normalized title+platform merges only.
    merged = 0
    skipped = 0
    for site_id in ("netoff", "furuichi", "bookoff"):
        for listing in by_site.get(site_id, []):
            platform = listing_platform(listing)
            if platform is None:
                skipped += 1
                continue
            title = core_title(listing, platform)
            if not title:
                skipped += 1
                continue
            key = record_key(platform, title)
            record = records.get(key)
            if record is not None and any(q.site_id == site_id for q in record.quotes):
                # Same site already has a quote here (another edition):
                # keep it as its own record instead of overwriting.
                key = f"{key}|{site_id}|{listing.jan or listing.url}"
                record = records.get(key)
            if record is None:
                year = listing.release_year
                record = GameRecord(
                    id=make_id(key),
                    title=title,
                    platform=platform,
                    year=year if year and 1970 <= year <= 2100 else None,
                    image_url=listing.image_url,
                    image_credit=(
                        "画像: ネットオフ"
                        if site_id == "netoff" and listing.image_url
                        else "画像: ブックオフ公式リスト"
                        if site_id == "bookoff" and listing.image_url
                        else None
                    ),
                    quotes=[],
                )
                records[key] = record
            else:
                merged += 1
                if record.year is None and listing.release_year:
                    record.year = listing.release_year
                if not record.image_url and listing.image_url:
                    record.image_url = listing.image_url
                    record.image_credit = (
                        "画像: ネットオフ"
                        if site_id == "netoff"
                        else "画像: ブックオフ公式リスト"
                    )
            record.quotes.append(to_quote(listing, record.title))
            record.quotes.sort(key=lambda q: -q.price_yen)

    stats = {"merged": merged, "skipped_hardware_etc": skipped}
    return list(records.values()), stats


def select_records(records: list[GameRecord], max_records: int) -> list[GameRecord]:
    catalog_ids = {entry.id for entry in CATALOG}
    catalog = [r for r in records if r.id in catalog_ids]
    bulk = [r for r in records if r.id not in catalog_ids]
    if max_records <= 0 or len(catalog) + len(bulk) <= max_records:
        return catalog + bulk
    by_platform: dict[str, list[GameRecord]] = defaultdict(list)
    for record in bulk:
        by_platform[record.platform].append(record)
    for platform_records in by_platform.values():
        def rank(r: GameRecord) -> tuple[int, int]:
            # Multi-site records first, then higher prices.
            return (len(r.quotes), max((q.price_yen for q in r.quotes), default=0))

        platform_records.sort(key=rank, reverse=True)
    selected = list(catalog)
    # Round-robin across platforms so small platforms are not crowded out.
    queues = [records_ for records_ in by_platform.values() if records_]
    while len(selected) < max_records and queues:
        next_queues = []
        for queue in queues:
            if len(selected) >= max_records:
                break
            selected.append(queue.pop(0))
            if queue:
                next_queues.append(queue)
        queues = next_queues
    return selected


def shard_slug(platform: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", platform.lower()).strip("-")
    if slug:
        return slug
    # Non-ASCII platform names would all collapse to "other" and overwrite
    # each other's shard; disambiguate with a short hash.
    return "other-" + hashlib.sha1(platform.encode()).hexdigest()[:6]


# Mirrors the frontend isSoftware check: hardware/bundles never headline
# the HUD or featured ranking, so they never enter the initial payload.
_INITIAL_HARDWARE = re.compile(
    r"本体|コントローラ|周辺機器|ハードセット|同梱|セット|CFIJ?\d|CUH\d"
    r"|\d+\s*(?:TB|GB|MB)(?![A-Za-z])|^Pro(?=[\s　0-9ァ-ヶー])"
)
INITIAL_GAMES = 60


def _best_price(game: dict) -> int:
    prices = [q["price_yen"] for q in game.get("quotes", [])]
    return max(prices, default=-1)


def slim_game(game: dict) -> dict:
    """Drop fields the frontend can rebuild or does not need shipped.

    - image_credit: derivable from the image URL host (11k copies).
    - quote source_title: near-duplicate of the record title; shipping
      16k copies cost ~25% of the gzipped dataset. The dialog shows the
      condition and fetch date instead of quoting the listing title.
    """
    game = {k: v for k, v in game.items() if k != "image_credit"}
    if "quotes" in game:
        quotes = [
            {k: v for k, v in quote.items() if k != "source_title"}
            for quote in game["quotes"]
        ]
        game["quotes"] = quotes
    return game


def build_initial(payload: dict) -> dict:
    """Lightweight first-paint payload (~25KB vs ~7.4MB of shards).

    Top titles by best store price cover the HUD, featured cards and
    the unfiltered first list page; whole-catalog counts and filter
    options ride along so every number on screen is correct at once.
    """
    games = payload["games"]
    platform_counts: dict[str, int] = defaultdict(int)
    for game in games:
        platform_counts[game["platform"]] += 1
    years = [g["year"] for g in games if g.get("year")]
    top = sorted(
        (g for g in games if not _INITIAL_HARDWARE.search(g["title"])),
        key=_best_price,
        reverse=True,
    )[:INITIAL_GAMES]
    return {
        "generated_at": payload["generated_at"],
        "sites": payload["sites"],
        "total": len(games),
        "platform_counts": dict(platform_counts),
        "makers": sorted({g["maker"] for g in games if g.get("maker")}),
        "genres": sorted({g["genre"] for g in games if g.get("genre")}),
        "year_range": [min(years), max(years)] if years else None,
        "games": top,
    }


# ------------------------------------------------------------ compact shards
# Shipping the full catalogue (40k+ titles, minor ones included) in the old
# object format would triple the download. Shards therefore use tuples:
#   game  = [id|0, title, year|0, maker|0, genre|0, aliases|0, image|0, quotes]
# Random-looking ids were ~30% of the gzipped shards, so id is 0 whenever
# the frontend can recompute it (make_id(record_key(platform, title)));
# only catalog slugs and same-site duplicate editions ship an explicit id.
#   quote = [site_index, price_yen, url_code] (+ [1] for limited editions)
# The platform is the shard's own "p"; site_index refers to the shard's "s".
# URL codes keep only the varying part (furuichi page number, netoff item
# id, bookoff list path, image id/path); anything unexpected falls back to
# "!" + the full URL, which the frontend re-validates against its host
# allowlist. src/lib/data.ts decodes this back into Game objects.
SCRAPED_SITE_IDS = [site.id for site in SITES if site.kind == "scraped"]


def encode_image_url(url: str | None) -> str | int:
    if not url:
        return 0
    match = re.fullmatch(r"https://www\.netoff\.co\.jp/ebimage/cmdty/(\d+)\.jpg", url)
    if match:
        return "n" + match.group(1)
    match = re.fullmatch(r"https://content\.bookoff\.co\.jp/(.+)", url)
    if match:
        return "b" + match.group(1)
    match = re.fullmatch(r"https://www\.bookoff\.co\.jp/(.+)", url)
    if match:
        return "w" + match.group(1)
    return "!" + url


def decode_image_code(code: str | int) -> str | None:
    """Inverse of encode_image_url (used to carry images across rebuilds)."""
    if not code or not isinstance(code, str):
        return None
    prefix, rest = code[0], code[1:]
    if prefix == "n":
        return f"https://www.netoff.co.jp/ebimage/cmdty/{rest}.jpg"
    if prefix == "b":
        return f"https://content.bookoff.co.jp/{rest}"
    if prefix == "w":
        return f"https://www.bookoff.co.jp/{rest}"
    return rest if prefix == "!" else None


def encode_quote_url(site_id: str, url: str) -> str | int:
    if site_id == "furuichi":
        match = re.search(r"[?&]page=(\d+)", url)
        if match:
            return int(match.group(1))
    if site_id == "netoff":
        match = re.search(r"/iid/(\d+)$", url)
        if match:
            return match.group(1)
    if site_id == "bookoff":
        match = re.fullmatch(r"https://www\.bookoff\.co\.jp/selllist/(.+)", url)
        if match:
            return match.group(1)
    return "!" + url


def compact_game(game: dict, platform: str, site_index: dict[str, int]) -> list:
    quotes = []
    for quote in game.get("quotes", []):
        entry: list = [
            site_index[quote["site_id"]],
            quote["price_yen"],
            encode_quote_url(quote["site_id"], quote["source_url"]),
        ]
        if str(quote.get("condition", "")).startswith("限定版"):
            entry.append(1)
        quotes.append(entry)
    derivable_id = make_id(record_key(platform, game["title"]))
    image = encode_image_url(game.get("image_url"))
    # Netoff package images share the item id with the netoff quote URL
    # (34k titles): ship 1 and let the frontend derive the image from
    # the quote instead of repeating the id.
    if isinstance(image, str) and image.startswith("n"):
        netoff_index = site_index.get("netoff")
        if any(q[0] == netoff_index and str(q[2]) == image[1:] for q in quotes):
            image = 1
    return [
        0 if game["id"] == derivable_id else game["id"],
        game["title"],
        game.get("year") or 0,
        game.get("maker") or 0,
        game.get("genre") or 0,
        game.get("aliases") or 0,
        image,
        quotes,
    ]


def previous_images(out_dir: Path) -> dict[str, str]:
    """Package images from the previous dataset, by game id.

    Some images were obtained from listings we no longer fetch; dropping
    them would blank thousands of package pictures for no user benefit.
    Only the image URL carries over, never a price.
    """
    images: dict[str, str] = {}
    for path in out_dir.glob("games-*.json"):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if isinstance(data, list):  # old object format
            for game in data:
                if isinstance(game, dict) and game.get("image_url"):
                    images[game["id"]] = game["image_url"]
        elif isinstance(data, dict):  # compact tuple format
            site_ids = data.get("s", [])
            for entry in data.get("g", []):
                if len(entry) <= 6:
                    continue
                url = decode_image_code(entry[6])
                if entry[6] == 1 and len(entry) > 7:
                    # Image derived from the netoff quote's item id.
                    for quote in entry[7]:
                        if quote and site_ids[quote[0]] == "netoff":
                            url = (
                                "https://www.netoff.co.jp/ebimage/cmdty/"
                                f"{quote[2]}.jpg"
                            )
                if url:
                    game_id = entry[0] or make_id(record_key(data["p"], entry[1]))
                    images[game_id] = url
    return images


def write_dataset(dataset: Dataset, store: HistoryStore) -> None:
    out_dir = ROOT / "public" / "data"
    out_dir.mkdir(parents=True, exist_ok=True)
    schema = json.loads((ROOT / "pipeline" / "schema" / "games.schema.json").read_text())
    payload = json.loads(
        dataset.model_dump_json(exclude_defaults=True, exclude_none=True)
    )
    jsonschema.validate(payload, schema)
    carried_images = previous_images(out_dir)
    for game in payload["games"]:
        if not game.get("image_url") and game["id"] in carried_images:
            game["image_url"] = carried_images[game["id"]]
    payload["games"] = [slim_game(game) for game in payload["games"]]

    (out_dir / "initial.json").write_text(
        json.dumps(build_initial(payload), ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    by_platform: dict[str, list[dict]] = defaultdict(list)
    for game in payload["games"]:
        by_platform[game["platform"]].append(game)
    site_index = {site_id: i for i, site_id in enumerate(SCRAPED_SITE_IDS)}
    shards = []
    for platform in sorted(by_platform):
        games = by_platform[platform]
        filename = f"games-{shard_slug(platform)}.json"
        compact = {
            "p": platform,
            "s": SCRAPED_SITE_IDS,
            # Title order puts repeated series prefixes next to each
            # other, which gzip exploits; display order is computed
            # by the frontend filters anyway.
            "g": [
                compact_game(game, platform, site_index)
                for game in sorted(games, key=lambda g: g["title"])
            ],
        }
        (out_dir / filename).write_text(
            json.dumps(compact, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        shards.append({"platform": platform, "file": filename, "count": len(games)})
    index = {
        "generated_at": payload["generated_at"],
        "sites": payload["sites"],
        "shards": shards,
    }
    (out_dir / "index.json").write_text(
        json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    # Platforms that lost their last record (or old shard names) must not
    # linger as stale files the next build would read images from.
    live_files = {shard["file"] for shard in shards}
    for path in out_dir.glob("games-*.json"):
        if path.name not in live_files:
            path.unlink()
    # History only for records with an actual trend (>=2 points); writing a
    # one-point history for tens of thousands of records helps nobody.
    history = {}
    histories = store.history_many([game.id for game in dataset.games])
    for game in dataset.games:
        # Collapse consecutive repeats (same site + price) so re-running the
        # build does not bloat history.json with identical points.
        points = []
        last_price_by_site: dict[str, int] = {}
        for point in histories.get(game.id, []):
            if point["site_id"] not in SCRAPED_SITE_IDS:
                continue  # sites we no longer ship (e.g. removed reference prices)
            if last_price_by_site.get(point["site_id"]) == point["price_yen"]:
                continue
            last_price_by_site[point["site_id"]] = point["price_yen"]
            points.append(point)
        if len(points) >= 2:
            history[game.id] = points
    (out_dir / "history.json").write_text(
        json.dumps(history, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )


def build(
    max_records: int = 0,
    furu1_pages: int | None = None,
    netoff_requests: int | None = None,
    skip_furu1: bool = False,
    skip_netoff: bool = False,
) -> Dataset:
    fetched_at = datetime.now(timezone.utc)
    by_site = fetch_all(furu1_pages, netoff_requests, skip_furu1, skip_netoff)
    records, stats = build_records(by_site)
    print(f"records before cap: {len(records)} {stats}", flush=True)
    selected = select_records(records, max_records)

    store = HistoryStore(ROOT / "pipeline" / "price_history.sqlite3")
    store.record_many(
        [
            (record.id, quote, fetched_at)
            for record in selected
            for quote in record.quotes
        ]
    )
    store.commit()
    dataset = Dataset(generated_at=fetched_at, sites=SITES, games=selected)
    write_dataset(dataset, store)
    store.close()

    priced = sum(1 for g in selected if g.quotes)
    quotes = sum(len(g.quotes) for g in selected)
    multi = sum(1 for g in selected if len(g.quotes) >= 2)
    print(
        f"games={len(selected)} priced={priced} quotes={quotes} multi_site={multi}",
        flush=True,
    )
    return dataset


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--max-records", type=int, default=0,
                        help="cap shipped records (0 = ship everything, default)")
    parser.add_argument("--furu1-pages", type=int, default=None)
    parser.add_argument("--netoff-requests", type=int, default=None)
    parser.add_argument("--skip-furu1", action="store_true")
    parser.add_argument("--skip-netoff", action="store_true")
    args = parser.parse_args()
    build(
        max_records=args.max_records,
        furu1_pages=args.furu1_pages,
        netoff_requests=args.netoff_requests,
        skip_furu1=args.skip_furu1,
        skip_netoff=args.skip_netoff,
    )


if __name__ == "__main__":
    main()
