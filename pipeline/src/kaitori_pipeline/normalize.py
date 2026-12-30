"""Title normalization and matching between catalog and site listings."""

from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

PLATFORM_PREFIXES = {
"FC": ("FC",),
"SFC": ("SF", "SFC"),
"GB": ("GB",),
"GBA": ("GBA",),
"N64": ("N64",),
"GC": ("GC",),
"Wii": ("Wii",),
"Wii U": ("WiiU",),
"DS": ("DS",),
"3DS": ("3DS",),
"Switch": ("Switch",),
"Switch 2": ("Switch2",),
"PS1": ("PS",),
"PS2": ("PS2",),
"PS3": ("PS3",),
"PS4": ("PS4",),
"PS5": ("PS5",),
"PSP": ("PSP",),
"PS Vita": ("Vita", "PSVita"),
"MD": ("MD",),
"SS": ("SS",),
"DC": ("DC",),
"PCE": ("PCE",),
"Xbox 360": ("X360", "ZX36", "X36", "Xbox360"),
"Xbox One": ("XOne", "XboxOne"),
"Xbox": ("Xbox",),
"PC": ("PC",),
}

_EDITION_WORDS = ("限定版", "初回限定", "特装版", "コレクターズ", "同梱版")
_STRIP = re.compile(r"[\s　:：!！?？\-‐―ー~〜…\.。,、/／\(\)（）\[\]「」『』]")


@lru_cache(maxsize=200000)
def normalize(text: str) -> str:
    return _STRIP.sub("", unicodedata.normalize("NFKC", text).lower())


@lru_cache(maxsize=200000)
def strip_platform_prefix(listing_title: str, platform: str) -> str:
    title = unicodedata.normalize("NFKC", listing_title).strip()
    prefixes = sorted(PLATFORM_PREFIXES.get(platform, ()), key=len, reverse=True)
    # furuichi also uses a leading Z variant (ZPS5, ZX36, ...).
    prefixes = prefixes + [f"Z{p}" for p in prefixes]
    matched = [p for p in prefixes if title.lower().startswith(p.lower())]
    if not matched:
        return title
    rest = title[len(matched[0]):].strip()
    return re.sub(r"^(限|梱|通)\s*", "", rest)


@lru_cache(maxsize=200000)
def is_limited_edition(listing_title: str) -> bool:
    title = unicodedata.normalize("NFKC", listing_title)
    prefix_limited = re.match(
    r"^(FC|SF|SFC|GBA?|N64|GC|WiiU?|DS|3DS|Switch2?|PS[1-5]?|PSP|Vita|MD|SS|DC|PCE|X360)限",
    title,
    )
    return bool(prefix_limited) or any(word in title for word in _EDITION_WORDS)


def match_score(catalog_title: str, platform: str, listing_title: str) -> int:
    core = normalize(strip_platform_prefix(listing_title, platform))
    want = normalize(catalog_title)
    if not core or not want:
        return 0
    if core == want:
        return 100
    if core.startswith(want):
        suffix = core[len(want):]
        allowed = ("通常版", "ソフト単品", "完品", "インテグラル", "サブシスタンス", "goty", "リマスタード", "1")
        if suffix in allowed or any(suffix.startswith(word) for word in allowed):
            return 80
        return 0
    if want.startswith(core) and len(core) >= 4:
        suffix = want[len(core):]
        if suffix[:1] in "ivx0123456789":
            return 0
        return 40 if len(suffix) <= 8 else 0
    return 0


_ALL_PREFIXES = sorted(
    {prefix for prefixes in PLATFORM_PREFIXES.values() for prefix in prefixes},
    key=len,
    reverse=True,
)


def has_foreign_platform_prefix(listing_title: str, platform: str) -> bool:
    """True when a listing is explicitly prefixed with another platform."""
    title = unicodedata.normalize("NFKC", listing_title).strip()
    own = {p.lower() for p in PLATFORM_PREFIXES.get(platform, ())}
    for prefix in _ALL_PREFIXES:
        if title.lower().startswith(prefix.lower()):
            return prefix.lower() not in own
    return False
