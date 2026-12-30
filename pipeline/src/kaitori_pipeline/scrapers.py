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
    soup = BeautifulSoup(html, "html.parser")
    listings: list[Listing] = []
    for row in soup.select("tr"):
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
                jan=jan_match.group(1),
            )
        )
    return listings


def scrape_furu1(client: PoliteClient, keyword: str) -> list[Listing]:
    url = FURU1_SEARCH.format(kw=quote(keyword))
    html = client.get(url)
    return parse_furu1(html, url) if html else []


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
    for url in BOOKOFF_PAGES:
        html = client.get(url)
        if html:
            listings.extend(parse_bookoff(html, url))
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
