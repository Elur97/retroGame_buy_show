"""Input/output hardening helpers.

Scraped strings are untrusted: URLs are allow-list validated here, and the
frontend renders all scraped text through React (never innerHTML).
"""

from __future__ import annotations

from urllib.parse import urlparse

ALLOWED_HOSTS = {
    "furu1.net",
    "www.furu1.net",
    "www.bookoff.co.jp",
    "sell.bookoff.co.jp",
    "content.bookoff.co.jp",
    "www.netoff.co.jp",
    "www.suruga-ya.jp",
    "kaitori.suruga-ya.jp",
    "www.amazon.co.jp",
    "buy.geo-online.co.jp",
    "www.geo-online.co.jp",
    "e-trader.jp",
    "books.rakuten.co.jp",
    "search.rakuten.co.jp",
}


def validate_https_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme != "https":
        raise ValueError(f"non-https URL rejected: {url!r}")
    if parsed.hostname not in ALLOWED_HOSTS:
        raise ValueError(f"host not allow-listed: {parsed.hostname!r}")
    if parsed.username or parsed.password:
        raise ValueError("URL with credentials rejected")
    return url
