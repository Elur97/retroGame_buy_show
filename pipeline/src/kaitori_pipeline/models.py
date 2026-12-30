"""Typed data models shared by the pipeline (validated with pydantic)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from .security import validate_https_url


class CatalogEntry(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9-]+$")
    title: str
    platform: str
    year: int = Field(ge=1970, le=2100)
    maker: str
    genre: str
    search_keyword: str
    aliases: list[str] = []


class PriceQuote(BaseModel):
    """One buyback price observed on one site. Never fabricated."""

    site_id: str
    # Optional to keep the bulk dataset small: the frontend falls back to
    # the site registry name, the record title, and Dataset.generated_at.
    site_name: str | None = None
    price_yen: int = Field(ge=0)
    condition: str = "通常版・完品想定"
    source_title: str | None = None  # raw title as listed on the site
    source_url: str
    fetched_at: datetime | None = None

    @field_validator("source_url")
    @classmethod
    def _check_url(cls, value: str) -> str:
        return validate_https_url(value)


class GameRecord(BaseModel):
    id: str
    title: str
    platform: str
    # Metadata is only filled when actually known (curated catalog);
    # bulk-scraped titles keep these unset rather than guessing.
    year: int | None = None
    maker: str | None = None
    genre: str | None = None
    aliases: list[str] = []
    image_url: str | None = None
    image_credit: str | None = None
    quotes: list[PriceQuote] = []
    links: dict[str, str] = {}

    @field_validator("image_url")
    @classmethod
    def _check_image(cls, value: str | None) -> str | None:
        return validate_https_url(value) if value else None


class SiteInfo(BaseModel):
    id: str
    name: str
    kind: str  # "scraped" | "link-only"
    note: str
    search_url_template: str


class Dataset(BaseModel):
    generated_at: datetime
    sites: list[SiteInfo]
    games: list[GameRecord]
