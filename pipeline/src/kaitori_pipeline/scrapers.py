"""Buyback-site scrapers.

Politeness rules enforced here:
- explicit User-Agent identifying the project,
- >=1.2s between requests to the same host,
- on-disk HTTP cache (default 12h) so re-runs do not re-hit sites,
- robots.txt checked before fetching a host (cached per run),
- only sites whose robots.txt / terms do not forbid this are scraped.
  駿河屋 (connection refused for bots), ゲオ (403 / maintenance),
  トレーダー (officially prohibits information extraction), Amazon and
  楽天ブックス (no buyback price listing / terms) are link-only.
"""

from __future__ import annotations

import hashlib
import os
import re
import ssl
import time
import urllib.robotparser
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

USER_AGENT = "retroGame-buy-show/0.1 (+https://github.com/Elur97/retroGame_buy_show)"
MIN_INTERVAL_SEC = 1.2
CACHE_TTL_SEC = 12 * 3600


@dataclass
class Listing:
    site_id: str
    title: str
    price_yen: int
    url: str
    platform_hint: str | None = None
    image_url: str | None = None
    jan: str | None = None
    release_year: int | None = None


class PoliteClient:
    def __init__(self, cache_dir: Path) -> None:
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._last_request: dict[str, float] = {}
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self._client = httpx.Client(
            headers={"User-Agent": USER_AGENT, "Accept-Language": "ja"},
            timeout=httpx.Timeout(30.0),
            follow_redirects=True,
            # Use only the HTTPS proxy from the environment (if any);
            # other ambient proxy vars can be malformed for httpx.
            trust_env=False,
            proxy=os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy"),
            # System CA store (honors SSL_CERT_FILE) instead of certifi bundle.
            verify=ssl.create_default_context(),
        )

    def _cache_path(self, url: str) -> Path:
        return self.cache_dir / (hashlib.sha256(url.encode()).hexdigest() + ".html")

    def _robots_ok(self, url: str) -> bool:
        host = urlparse(url).netloc
        if host not in self._robots:
            parser = urllib.robotparser.RobotFileParser()
            parser.set_url(f"https://{host}/robots.txt")
            try:
                parser.read()
                self._robots[host] = parser
            except Exception:
                self._robots[host] = None  # unreachable robots.txt: proceed cautiously
        parser = self._robots[host]
        return parser is None or parser.can_fetch(USER_AGENT, url)

    def get(self, url: str, *, use_cache: bool = True) -> str | None:
        path = self._cache_path(url)
        if use_cache and path.exists() and time.time() - path.stat().st_mtime < CACHE_TTL_SEC:
            return path.read_text(encoding="utf-8", errors="replace")
        if not self._robots_ok(url):
            return None
        host = urlparse(url).netloc
        wait = MIN_INTERVAL_SEC - (time.time() - self._last_request.get(host, 0.0))
        if wait > 0:
            time.sleep(wait)
        try:
            response = self._client.get(url)
            self._last_request[host] = time.time()
            response.raise_for_status()
        except httpx.HTTPError:
            return None
        text = response.text
        path.write_text(text, encoding="utf-8")
        return text

    def post_form(self, url: str, data: dict[str, str]) -> str | None:
        if not self._robots_ok(url):
            return None
        host = urlparse(url).netloc
        wait = MIN_INTERVAL_SEC - (time.time() - self._last_request.get(host, 0.0))
        if wait > 0:
            time.sleep(wait)
        try:
            response = self._client.post(url, data=data)
            self._last_request[host] = time.time()
            response.raise_for_status()
        except httpx.HTTPError:
            return None
        return response.text


# ---------------------------------------------------------------- furu1.net
FURU1_SEARCH = "https://furu1.net/kaitori/sell_game.html?keyword={kw}&category_l=%E3%82%B2%E3%83%BC%E3%83%A0"


def parse_furu1(html: str, page_url: str) -> list[Listing]:
    """Parse furuichi rows, carrying the h5 platform heading into each row.

    Software titles have no platform prefix (only retro titles do), so the
    heading is the only platform signal for them.
    """
    soup = BeautifulSoup(html, "html.parser")
    listings: list[Listing] = []
    platform_hint: str | None = None
    elements = soup.select(
        "h5.item__search__display__minor, table.item__search__table"
    ) or soup.select("table")
    for element in elements:
        if element.name == "h5":
            platform_hint = element.get_text(strip=True) or None
            continue
        for row in element.select("tr"):
            cells = [c.get_text(" ", strip=True) for c in row.select("td, th")]
            text = " ".join(cells)
            price_match = re.search(r"[¥￥]\s*([\d,]+)", text)
            jan_match = re.search(r"\b(\d{13})\b", text)
            if not price_match or not jan_match:
                continue
            title = re.sub(r"^商品名\s*", "", cells[0]).strip() if cells else ""
            if not title:
                continue
            listings.append(
                Listing(
                    site_id="furuichi",
                    title=title,
                    price_yen=int(price_match.group(1).replace(",", "")),
                    url=page_url,
                    platform_hint=platform_hint,
                    jan=jan_match.group(1),
                )
            )
    return listings


def scrape_furu1(client: PoliteClient, keyword: str) -> list[Listing]:
    url = FURU1_SEARCH.format(kw=quote(keyword))
    html = client.get(url)
    return parse_furu1(html, url) if html else []


FURU1_LIST = (
    "https://www.furu1.net/kaitori/sell_game.html"
    "?keyword=&category_l=%E3%82%B2%E3%83%BC%E3%83%A0&page={page}"
)


def scrape_furu1_all(
    client: PoliteClient, max_pages: int | None = None
) -> list[Listing]:
    """Enumerate furuichi's whole game buyback list (40 items/page).

    Total pages are read from the pagination links on page 1. Requests go
    through PoliteClient (robots check, >=1.2s interval, 12h cache).
    Dedupe by JAN.
    """
    listings: list[Listing] = []
    seen: set[str] = set()
    total_pages: int | None = None
    page = 1
    while total_pages is None or page <= total_pages:
        if max_pages is not None and page > max_pages:
            break
        url = FURU1_LIST.format(page=page)
        html = client.get(url)
        if not html:
            break
        if total_pages is None:
            pages = [int(n) for n in re.findall(r"page=(\d+)", html)]
            total_pages = max(pages) if pages else 1
        for listing in parse_furu1(html, url):
            key = listing.jan or listing.title
            if key not in seen:
                seen.add(key)
                listings.append(listing)
        page += 1
    return listings


# ---------------------------------------------------------------- bookoff
BOOKOFF_PAGES = [
    "https://www.bookoff.co.jp/selllist/game/index.html",
    "https://www.bookoff.co.jp/selllist/game/index_2.html",
    "https://www.bookoff.co.jp/selllist/game/index_3.html",
    "https://www.bookoff.co.jp/selllist/game/index_4.html",
    "https://www.bookoff.co.jp/selllist/game/index_5.html",
    "https://www.bookoff.co.jp/selllist/game/index_6.html",
    "https://www.bookoff.co.jp/selllist/retrogame/index.html",
    "https://www.bookoff.co.jp/selllist/retrogame/index_2.html",
    "https://www.bookoff.co.jp/selllist/retrogame/index_3.html",
]

BOOKOFF_PLATFORM = {
    "Nintendo Switch2": "Switch 2",
    "Nintendo Switch": "Switch",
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
}


def parse_bookoff(html: str, page_url: str) -> list[Listing]:
    soup = BeautifulSoup(html, "html.parser")
    listings: list[Listing] = []
    # Main purchase list (20/page). The pickup dl items below repeat the
    # same content on every page, so callers dedupe by JAN.
    for item in soup.select("li.bo-purchase-list__item"):
        genre_el = item.select_one(".bo-purchase-list__genre")
        title_el = item.select_one(".bo-purchase-list__title")
        price_el = item.select_one(".bo-purchase-list__purchase-price")
        code_el = item.select_one(".bo-purchase-list__code")
        if not (title_el and price_el):
            continue
        price_match = re.search(r"[¥￥]\s*([\d,]+)", price_el.get_text())
        jan_match = re.search(r"\b(\d{13})\b", code_el.get_text() if code_el else "")
        if not price_match:
            continue
        genre = genre_el.get_text(strip=True) if genre_el else ""
        listings.append(
            Listing(
                site_id="bookoff",
                title=title_el.get_text(strip=True),
                price_yen=int(price_match.group(1).replace(",", "")),
                url=page_url,
                platform_hint=BOOKOFF_PLATFORM.get(genre, genre or None),
                jan=jan_match.group(1) if jan_match else None,
            )
        )
    for item in soup.select("dl.bo-pickup-item"):
        genre_el = item.select_one(".bo-pickup-genre")
        title_el = item.select_one(".bo-pickup-title")
        price_el = item.select_one(".bo-pickup-item__price")
        img_el = item.select_one(".bo-pickup-img img")
        jan_el = item.select_one(".bo-pickup-author")
        if not (title_el and price_el):
            continue
        price_match = re.search(r"[¥￥]\s*([\d,]+)", price_el.get_text())
        if not price_match:
            continue
        genre = genre_el.get_text(strip=True) if genre_el else ""
        listings.append(
            Listing(
                site_id="bookoff",
                title=title_el.get_text(strip=True),
                price_yen=int(price_match.group(1).replace(",", "")),
                url=page_url,
                platform_hint=BOOKOFF_PLATFORM.get(genre, genre or None),
                image_url=urljoin(page_url, img_el["src"]) if img_el and img_el.get("src") else None,
                jan=jan_el.get_text(strip=True) if jan_el else None,
            )
        )
    return listings


def scrape_bookoff(client: PoliteClient) -> list[Listing]:
    listings: list[Listing] = []
    seen: set[str] = set()
    for url in BOOKOFF_PAGES:
        html = client.get(url)
        if not html:
            continue
        for listing in parse_bookoff(html, url):
            key = listing.jan or f"{listing.title}|{listing.platform_hint}"
            if key not in seen:
                seen.add(key)
                listings.append(listing)
    return listings


# ---------------------------------------------------------------- netoff
NETOFF_SEARCH_URL = "https://www.netoff.co.jp/sellcont/nid/PurchaseList/cid/5001/P1/2/"


def parse_netoff(html: str, page_url: str) -> list[Listing]:
    soup = BeautifulSoup(html, "html.parser")
    listings: list[Listing] = []
    for item in soup.select("li.c-purchasing-results__list-item"):
        title_el = item.select_one(".c-purchasing-results__list-title")
        price_el = item.select_one(".c-purchasing-results__list-price-num")
        author_el = item.select_one(".c-purchasing-results__list-author")
        date_el = item.select_one(".c-purchasing-results__list-date")
        picture_el = item.select_one(".c-purchasing-results__list-img picture")
        link_el = item.select_one(".c-purchasing-results__list-title a")
        if not (title_el and price_el):
            continue
        price_text = price_el.get_text(strip=True).replace(",", "")
        if not price_text.isdigit():
            continue
        image_url = None
        if picture_el and picture_el.get("class"):
            image_url = f"https://www.netoff.co.jp/ebimage/cmdty/{picture_el['class'][0]}.jpg"
        listings.append(
            Listing(
                site_id="netoff",
                title=title_el.get_text(strip=True),
                price_yen=int(price_text),
                url=urljoin(page_url, link_el["href"]) if link_el and link_el.get("href") else page_url,
                platform_hint=author_el.get_text(strip=True) if author_el else None,
                image_url=image_url,
                release_year=(
                    int(m.group(1))
                    if date_el and (m := re.search(r"(\d{4})", date_el.get_text()))
                    else None
                ),
            )
        )
    return listings


def scrape_netoff(client: PoliteClient, keyword: str) -> list[Listing]:
    html = client.post_form(
        NETOFF_SEARCH_URL,
        {
            "P2": "",
            "P9": "*",
            "P10": "*",
            "P11": "1",
            "hdnSearchKeyWord1": keyword,
            "hdnSearchKeyWord2": "",
            "pg": "0",
            "iStartPageNo": "1",
        },
    )
    return parse_netoff(html, NETOFF_SEARCH_URL) if html else []


def scrape_netoff_all(
    client: PoliteClient, max_requests: int | None = None
) -> list[Listing]:
    """Enumerate the whole netoff game buyback list via GET ?page=N.

    The server returns 200 items (2 display pages) per request and rounds
    even page numbers down, so pages 1, 3, 5, ... cover everything.
    Total pages come from the page's own iTotalPage variable. Requests go
    through PoliteClient (robots check, >=1.2s interval, 12h cache), so a
    re-run within the cache window does not re-hit the site.
    """
    listings: list[Listing] = []
    seen: set[str] = set()
    total_pages: int | None = None
    page = 1
    requests = 0
    while total_pages is None or page <= total_pages:
        if max_requests is not None and requests >= max_requests:
            break
        url = NETOFF_SEARCH_URL if page == 1 else f"{NETOFF_SEARCH_URL}?page={page}"
        html = client.get(url)
        requests += 1
        if not html:
            break
        if total_pages is None:
            match = re.search(r"var iTotalPage = (\d+);", html)
            total_pages = int(match.group(1)) if match else 1
        for listing in parse_netoff(html, url):
            iid = listing.url.rstrip("/").rsplit("/", 1)[-1]
            if iid not in seen:
                seen.add(iid)
                listings.append(listing)
        page += 2
    return listings


# ------------------------------------------------------- bookoff takuhai
# ブックオフ宅配買取 (sell.bookoff.co.jp): reference prices only, kept as a
# separate site ("ブックオフ宅配（参考）") so they never mix silently with
# store prices. robots.txt allows everything except /cart/; the terms
# forbid acts that burden the service, so requests go through PoliteClient
# (>=1.2s same-host interval, 12h cache, explicit User-Agent).
# The whole-game genre (51) paginates only to p=999, so enumerate the
# per-platform sub-genres instead; hardware/accessory sub-genres
# (5181 本体 / 5182 本体（携帯ゲーム機） / 5183 周辺機器) are skipped.
BOOKOFF_TAKUHAI_GENRES: dict[int, str] = {
    5127: "Switch", 5119: "Wii U", 5116: "Wii", 5117: "3DS", 5108: "DS",
    5128: "PS5", 5120: "PS4", 5115: "PS3", 5102: "PS2", 5103: "PS1",
    5118: "PS Vita", 5104: "PSP", 5129: "Xbox Series", 5121: "Xbox One",
    5109: "Xbox 360", 5110: "Xbox", 5105: "GC", 5112: "N64",
    5130: "Switch 2", 5123: "SFC", 5122: "FC", 5106: "GBA", 5107: "GB",
    5113: "DC", 5111: "SS", 5124: "MD", 5125: "PCE", 5126: "ネオジオ",
    5149: "レトロ",
}
BOOKOFF_TAKUHAI_LIST = "https://sell.bookoff.co.jp/online/search/genre/{genre}?p={page}"


def parse_bookoff_takuhai(
    html: str, page_url: str, platform_hint: str | None = None
) -> list[Listing]:
    soup = BeautifulSoup(html, "html.parser")
    listings: list[Listing] = []
    for item in soup.select("li.productList__item"):
        title_el = item.select_one(".productList__title")
        price_el = item.select_one(".productList__priceNum")
        publisher_el = item.select_one(".productList__publisher")
        release_el = item.select_one(".productList__release")
        img_el = item.select_one("img.productList__image")
        code_el = item.select_one(".productList__checkboxArea input")
        if not (title_el and price_el):
            continue
        price_match = re.search(r"([\d,]+)\s*円", price_el.get_text())
        if not price_match:
            continue
        listings.append(
            Listing(
                site_id="bookoff-takuhai",
                title=title_el.get_text(strip=True),
                price_yen=int(price_match.group(1).replace(",", "")),
                url=page_url,
                platform_hint=platform_hint
                or (publisher_el.get_text(strip=True) if publisher_el else None),
                image_url=(
                    urljoin(page_url, img_el["src"])
                    if img_el and img_el.get("src")
                    else None
                ),
                jan=code_el.get("value") if code_el else None,
                release_year=(
                    int(m.group(1))
                    if release_el and (m := re.search(r"(\d{4})", release_el.get_text()))
                    else None
                ),
            )
        )
    return listings


def scrape_bookoff_takuhai_all(
    client: PoliteClient, max_requests: int | None = 380
) -> list[Listing]:
    """Sample every per-platform sub-genre at an even stride.

    The full list is ~45,000 items / ~1,500 pages and each page takes
    ~3.5s to serve, so a full sweep at a polite >=1.2s same-host
    interval would take well over an hour. Instead: read each genre's
    total from its first page, allocate a request budget proportional
    to genre size, and fetch pages evenly strided across each genre
    (newest to oldest), so reference prices cover every platform and
    era. This is a sample, not the full list; the site note says so.
    Dedupe by product code. Cached pages (12h) do not re-hit the site.
    """
    listings: list[Listing] = []
    seen: set[str] = set()

    def collect(html: str, url: str, platform: str) -> None:
        for listing in parse_bookoff_takuhai(html, url, platform):
            key = listing.jan or f"{listing.title}|{platform}"
            if key not in seen:
                seen.add(key)
                listings.append(listing)

    # First page of each genre: totals + listings.
    genre_pages: dict[int, int] = {}
    for genre, platform in BOOKOFF_TAKUHAI_GENRES.items():
        url = BOOKOFF_TAKUHAI_LIST.format(genre=genre, page=1)
        html = client.get(url)
        if not html:
            continue
        match = re.search(r"全([\d,]+)件", html)
        total = int(match.group(1).replace(",", "")) if match else 0
        genre_pages[genre] = min(999, max(1, (total + 29) // 30))
        collect(html, url, platform)

    budget = max_requests if max_requests is not None else sum(genre_pages.values())
    remaining = max(0, budget - len(genre_pages))
    total_pages = sum(genre_pages.values()) or 1
    for genre, platform in BOOKOFF_TAKUHAI_GENRES.items():
        pages = genre_pages.get(genre, 0)
        if pages <= 1 or remaining <= 0:
            continue
        # Proportional share of the budget, at least 2 extra pages so
        # small retro genres still span their whole era range.
        share = max(2, round(remaining * pages / total_pages))
        share = min(share, pages - 1)
        stride_pages = sorted(
            {1 + round(i * (pages - 1) / share) for i in range(1, share + 1)}
        )
        for page in stride_pages:
            if page <= 1:
                continue
            url = BOOKOFF_TAKUHAI_LIST.format(genre=genre, page=page)
            html = client.get(url)
            if html:
                collect(html, url, platform)
    return listings
