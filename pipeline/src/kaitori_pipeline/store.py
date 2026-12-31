"""SQLite price-history store (stdlib sqlite3, parameterized queries only)."""

from __future__ import annotations

import sqlite3
from datetime import datetime
from pathlib import Path

from .models import PriceQuote

SCHEMA = """
CREATE TABLE IF NOT EXISTS price_history (
    game_id TEXT NOT NULL,
    site_id TEXT NOT NULL,
    price_yen INTEGER NOT NULL CHECK (price_yen >= 0),
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (game_id, site_id, fetched_at)
);
CREATE INDEX IF NOT EXISTS idx_history_game ON price_history(game_id, fetched_at);
"""


class HistoryStore:
    def __init__(self, db_path: Path) -> None:
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(db_path)
        self._conn.executescript(SCHEMA)

    def record(self, game_id: str, quote: PriceQuote, fetched_at: datetime) -> None:
        self._conn.execute(
            "INSERT OR REPLACE INTO price_history VALUES (?, ?, ?, ?)",
            (game_id, quote.site_id, quote.price_yen, fetched_at.isoformat()),
        )

    def record_many(self, rows: list[tuple[str, PriceQuote, datetime]]) -> None:
        self._conn.executemany(
            "INSERT OR REPLACE INTO price_history VALUES (?, ?, ?, ?)",
            [
                (game_id, quote.site_id, quote.price_yen, fetched_at.isoformat())
                for game_id, quote, fetched_at in rows
            ],
        )

    def commit(self) -> None:
        self._conn.commit()

    def history(self, game_id: str) -> list[dict[str, object]]:
        rows = self._conn.execute(
            "SELECT site_id, price_yen, fetched_at FROM price_history "
            "WHERE game_id = ? ORDER BY fetched_at",
            (game_id,),
        ).fetchall()
        return [
            {"site_id": site, "price_yen": price, "fetched_at": fetched}
            for site, price, fetched in rows
        ]

    def history_many(self, game_ids: list[str]) -> dict[str, list[dict[str, object]]]:
        """Bulk history lookup: one query instead of one per game (47k)."""
        result: dict[str, list[dict[str, object]]] = {game_id: [] for game_id in game_ids}
        # Chunk the IN list to stay under SQLite variable limits.
        for start in range(0, len(game_ids), 500):
            chunk = game_ids[start:start + 500]
            placeholders = ",".join("?" * len(chunk))
            rows = self._conn.execute(
                "SELECT game_id, site_id, price_yen, fetched_at FROM price_history "
                f"WHERE game_id IN ({placeholders}) ORDER BY fetched_at",
                chunk,
            ).fetchall()
            for game_id, site, price, fetched in rows:
                result[game_id].append(
                    {"site_id": site, "price_yen": price, "fetched_at": fetched}
                )
        return result

    def close(self) -> None:
        self._conn.close()
