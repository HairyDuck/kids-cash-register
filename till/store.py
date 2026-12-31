"""SQLite storage for products, cards and sales."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from till.barcode import QUICK_PREFIX, card_barcode_for, play_price_pence, quick_barcode_for
from till.catalogue import ICONS, QUICK_DEFAULTS, guess_icon, is_unsuitable
from till.settings import DEFAULTS, sale_price, validate_settings

CARD_COLOURS = ("coral", "teal", "gold", "purple")
DEFAULT_CARD_BALANCE = 2000
MYSTERY_NAME = "Mystery item"
VISIBILITIES = ("auto", "show", "hide")
MAX_PRODUCT_NAME = 80
_PRODUCT_COLUMNS = {
    "icon": "TEXT NOT NULL DEFAULT ''",
    "use_icon": "INTEGER NOT NULL DEFAULT 0",
    "unsuitable": "INTEGER NOT NULL DEFAULT 0",
    "visibility": "TEXT NOT NULL DEFAULT 'auto'",
    "quick": "INTEGER NOT NULL DEFAULT 0",
}


def is_blocked(product: dict[str, Any], settings: dict[str, Any]) -> bool:
    if product["visibility"] == "hide":
        return True
    return product["visibility"] == "auto" and bool(product["unsuitable"]) and settings["block_unsuitable"]


def _check_product(name: str, price_pence: int) -> str:
    name = " ".join(name.split())
    if not name:
        raise ValueError("Product name is required")
    if len(name) > MAX_PRODUCT_NAME:
        raise ValueError(f"Product name must be {MAX_PRODUCT_NAME} characters or fewer")
    if price_pence < 1 or price_pence > 99999:
        raise ValueError("Price must be between 0.01 and 999.99")
    return name


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class Store:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init()

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _init(self) -> None:
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS products (
                    barcode TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    brand TEXT NOT NULL DEFAULT '',
                    image_file TEXT NOT NULL DEFAULT '',
                    image_url TEXT NOT NULL DEFAULT '',
                    price_pence INTEGER NOT NULL,
                    source TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS cards (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    barcode TEXT NOT NULL UNIQUE,
                    colour TEXT NOT NULL,
                    balance_pence INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sales (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    total_pence INTEGER NOT NULL,
                    method TEXT NOT NULL,
                    card_id INTEGER,
                    tendered_pence INTEGER,
                    change_pence INTEGER,
                    items_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (card_id) REFERENCES cards(id)
                );
                CREATE TABLE IF NOT EXISTS failed_scans (
                    barcode TEXT PRIMARY KEY,
                    reason TEXT NOT NULL,
                    errors TEXT NOT NULL DEFAULT '',
                    attempts INTEGER NOT NULL DEFAULT 1,
                    first_seen TEXT NOT NULL,
                    last_seen TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                """
            )
            self._migrate_products(conn)
            # Seed once, so quick items removed by a restore stay removed.
            if not conn.execute("SELECT 1 FROM settings WHERE key = 'quick_seeded'").fetchone():
                for item in QUICK_DEFAULTS:
                    self._insert_product(conn, {**item, "source": "quick", "quick": True})
                conn.execute("INSERT INTO settings (key, value) VALUES ('quick_seeded', 'true')")
            count = conn.execute("SELECT COUNT(*) FROM cards").fetchone()[0]
            if count == 0:
                now = utc_now()
                conn.execute(
                    "INSERT INTO cards (name, barcode, colour, balance_pence, created_at) VALUES (?, ?, ?, ?, ?)",
                    ("Sam", card_barcode_for(1), "teal", DEFAULT_CARD_BALANCE, now),
                )
                conn.execute(
                    "INSERT INTO cards (name, barcode, colour, balance_pence, created_at) VALUES (?, ?, ?, ?, ?)",
                    ("Alex", card_barcode_for(2), "coral", DEFAULT_CARD_BALANCE, now),
                )

    def _migrate_products(self, conn: sqlite3.Connection) -> None:
        existing = {row["name"] for row in conn.execute("PRAGMA table_info(products)")}
        for column, definition in _PRODUCT_COLUMNS.items():
            if column not in existing:
                conn.execute(f"ALTER TABLE products ADD COLUMN {column} {definition}")
        if "unsuitable" not in existing:
            for row in conn.execute("SELECT barcode, name, source FROM products").fetchall():
                conn.execute(
                    "UPDATE products SET icon = ?, unsuitable = ? WHERE barcode = ?",
                    (guess_icon(row["name"], source=row["source"]), int(is_unsuitable(row["name"])), row["barcode"]),
                )

    @staticmethod
    def _insert_product(conn: sqlite3.Connection, item: dict[str, Any]) -> None:
        conn.execute(
            """
            INSERT OR IGNORE INTO products (barcode, name, brand, image_file, image_url, price_pence, source,
                updated_at, icon, use_icon, unsuitable, visibility, quick)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (item["barcode"], item["name"], item.get("brand", ""), item.get("image_file", ""),
             item.get("image_url", ""), item["price_pence"], item["source"], utc_now(), item["icon"],
             int(item.get("use_icon", False)), int(item.get("unsuitable", False)),
             item.get("visibility", "auto"), int(item.get("quick", False))),
        )

    def add_quick_item(self, name: str, price_pence: int) -> dict[str, Any]:
        name = _check_product(name, price_pence)
        with self.connect() as conn:
            row = conn.execute(
                "SELECT MAX(barcode) FROM products WHERE barcode LIKE ? AND length(barcode) = 13",
                (QUICK_PREFIX + "%",),
            ).fetchone()[0]
            serial = int(row[4:12]) + 1 if row and row[4:12].isdigit() else 1
            barcode = quick_barcode_for(serial)
            self._insert_product(conn, {
                "barcode": barcode, "name": name, "price_pence": price_pence,
                "source": "quick", "icon": guess_icon(name), "quick": True,
            })
        product = self.get_product(barcode)
        assert product is not None
        return product

    def replace_all(self, settings: dict[str, Any], cards: list[dict[str, Any]], products: list[dict[str, Any]]) -> None:
        """Swap in a backup in one transaction. Past sales are kept without their card link."""
        now = utc_now()
        with self.connect() as conn:
            conn.execute("UPDATE sales SET card_id = NULL")
            conn.execute("DELETE FROM cards")
            conn.execute("DELETE FROM products")
            conn.execute("DELETE FROM settings WHERE key != 'quick_seeded'")
            conn.executemany(
                "INSERT INTO settings (key, value) VALUES (?, ?)",
                [(key, json.dumps(value)) for key, value in settings.items()],
            )
            conn.executemany(
                "INSERT INTO cards (name, barcode, colour, balance_pence, created_at) VALUES (?, ?, ?, ?, ?)",
                [(c["name"], c["barcode"], c["colour"], c["balance_pence"], now) for c in cards],
            )
            for product in products:
                self._insert_product(conn, product)

    def get_settings(self) -> dict[str, Any]:
        with self.connect() as conn:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
        settings = dict(DEFAULTS)
        settings.update({row["key"]: json.loads(row["value"]) for row in rows if row["key"] in DEFAULTS})
        return settings

    def update_settings(self, changes: Any) -> dict[str, Any]:
        clean = validate_settings(changes)
        with self.connect() as conn:
            conn.executemany(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [(key, json.dumps(value)) for key, value in clean.items()],
            )
        return self.get_settings()

    def get_product(self, barcode: str) -> Optional[dict[str, Any]]:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM products WHERE barcode = ?", (barcode,)).fetchone()
        return dict(row) if row else None

    def save_product(
        self,
        barcode: str,
        name: str,
        price_pence: int,
        source: str,
        brand: str = "",
        image_file: str = "",
        image_url: str = "",
        icon: str = "",
        unsuitable: Optional[bool] = None,
    ) -> dict[str, Any]:
        name = _check_product(name, price_pence)
        icon = icon if icon in ICONS else guess_icon(name, source=source)
        if unsuitable is None:
            unsuitable = is_unsuitable(name)
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO products
                    (barcode, name, brand, image_file, image_url, price_pence, source, updated_at, icon, unsuitable)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(barcode) DO UPDATE SET
                    name = excluded.name,
                    brand = excluded.brand,
                    image_file = excluded.image_file,
                    image_url = excluded.image_url,
                    price_pence = excluded.price_pence,
                    source = excluded.source,
                    updated_at = excluded.updated_at,
                    icon = excluded.icon,
                    unsuitable = excluded.unsuitable
                """,
                (barcode, name, brand.strip(), image_file, image_url, price_pence, source, utc_now(),
                 icon, int(unsuitable)),
            )
        product = self.get_product(barcode)
        assert product is not None
        return product

    def update_product(self, barcode: str, changes: dict[str, Any]) -> dict[str, Any]:
        """Change only the given fields, keeping the photo and brand otherwise."""
        product = self.get_product(barcode)
        if product is None:
            raise KeyError("Product not found")
        allowed = {"name", "price_pence", "image_file", "image_url", "icon", "use_icon", "visibility", "quick"}
        if not set(changes) <= allowed:
            raise ValueError("That cannot be changed")
        merged = {**product, **changes}
        merged["name"] = _check_product(str(merged["name"]), int(merged["price_pence"]))
        if merged["icon"] not in ICONS:
            raise ValueError("Unknown icon")
        if merged["visibility"] not in VISIBILITIES:
            raise ValueError("Unknown visibility")
        with self.connect() as conn:
            conn.execute(
                """
                UPDATE products SET name = ?, price_pence = ?, image_file = ?, image_url = ?,
                    icon = ?, use_icon = ?, visibility = ?, quick = ?, updated_at = ?
                WHERE barcode = ?
                """,
                (merged["name"], merged["price_pence"], merged["image_file"], merged["image_url"],
                 merged["icon"], int(bool(merged["use_icon"])), merged["visibility"], int(bool(merged["quick"])), utc_now(), barcode),
            )
        updated = self.get_product(barcode)
        assert updated is not None
        return updated

    def list_products(self) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute("SELECT * FROM products ORDER BY name COLLATE NOCASE").fetchall()
        return [dict(row) for row in rows]

    def log_failed_scan(self, barcode: str, reason: str, errors: str = "") -> None:
        now = utc_now()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO failed_scans (barcode, reason, errors, first_seen, last_seen)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(barcode) DO UPDATE SET
                    reason = excluded.reason,
                    errors = excluded.errors,
                    attempts = failed_scans.attempts + 1,
                    last_seen = excluded.last_seen
                """,
                (barcode, reason, errors, now, now),
            )

    def list_failed_scans(self) -> list[dict[str, Any]]:
        """Newest first. `product_name` is set once the barcode has since been added."""
        with self.connect() as conn:
            rows = conn.execute(
                """
                SELECT f.*, COALESCE(p.name, '') AS product_name, COALESCE(p.source, '') AS product_source
                FROM failed_scans f LEFT JOIN products p ON p.barcode = f.barcode
                ORDER BY f.last_seen DESC, f.rowid DESC
                """
            ).fetchall()
        return [dict(row) for row in rows]

    def get_card_by_barcode(self, barcode: str) -> Optional[dict[str, Any]]:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM cards WHERE barcode = ?", (barcode,)).fetchone()
        return dict(row) if row else None

    def get_card(self, card_id: int) -> Optional[dict[str, Any]]:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
        return dict(row) if row else None

    def list_cards(self) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute("SELECT * FROM cards ORDER BY name COLLATE NOCASE").fetchall()
        return [dict(row) for row in rows]

    def create_card(self, name: str, colour: str, balance_pence: int) -> dict[str, Any]:
        name = " ".join(name.split())
        if not name or len(name) > 24:
            raise ValueError("Card name must be 1 to 24 characters")
        if colour not in CARD_COLOURS:
            raise ValueError("Unknown card colour")
        if balance_pence < 0 or balance_pence > 99999:
            raise ValueError("Balance must be between 0 and 999.99")
        with self.connect() as conn:
            next_serial = conn.execute("SELECT COALESCE(MAX(id), 0) + 1 FROM cards").fetchone()[0]
            # Serial follows the next id at insert time; retry if a barcode already exists.
            for serial in range(next_serial, next_serial + 50):
                barcode = card_barcode_for(serial)
                exists = conn.execute("SELECT 1 FROM cards WHERE barcode = ?", (barcode,)).fetchone()
                if exists:
                    continue
                cur = conn.execute(
                    "INSERT INTO cards (name, barcode, colour, balance_pence, created_at) VALUES (?, ?, ?, ?, ?)",
                    (name, barcode, colour, balance_pence, utc_now()),
                )
                card_id = int(cur.lastrowid)
                break
            else:
                raise ValueError("Could not allocate a card barcode")
        card = self.get_card(card_id)
        assert card is not None
        return card

    def rename_card(self, card_id: int, name: str) -> dict[str, Any]:
        name = " ".join(name.split())
        if not name or len(name) > 24:
            raise ValueError("Card name must be 1 to 24 characters")
        with self.connect() as conn:
            cur = conn.execute("UPDATE cards SET name = ? WHERE id = ?", (name, card_id))
            if cur.rowcount != 1:
                raise KeyError("Card not found")
        card = self.get_card(card_id)
        assert card is not None
        return card

    def set_card_balance(self, card_id: int, balance_pence: int) -> dict[str, Any]:
        if balance_pence < 0 or balance_pence > 99999:
            raise ValueError("Balance must be between 0 and 999.99")
        with self.connect() as conn:
            cur = conn.execute(
                "UPDATE cards SET balance_pence = ? WHERE id = ?",
                (balance_pence, card_id),
            )
            if cur.rowcount != 1:
                raise KeyError("Card not found")
        card = self.get_card(card_id)
        assert card is not None
        return card

    def checkout(
        self,
        items: list[dict[str, Any]],
        method: str,
        card_barcode: Optional[str] = None,
        tendered_pence: Optional[int] = None,
    ) -> dict[str, Any]:
        if method not in ("cash", "card"):
            raise ValueError("Pay by cash or card")
        if not items:
            raise ValueError("Basket is empty")

        settings = self.get_settings()
        resolved = []
        total = 0
        for item in items:
            if not isinstance(item, dict):
                raise ValueError("Basket is missing")
            barcode = str(item.get("barcode") or "")
            try:
                qty = int(item.get("qty") or 0)
            except (TypeError, ValueError, OverflowError):
                qty = 0
            if qty < 1 or qty > 99:
                raise ValueError("Each item needs a quantity from 1 to 99")
            product = self.get_product(barcode)
            if product is None:
                if not (settings["mystery_items"] and barcode.isascii() and barcode.isdigit() and 8 <= len(barcode) <= 14):
                    raise ValueError("An item in the basket is not in the shop")
                product = {"name": MYSTERY_NAME, "price_pence": play_price_pence(barcode)}
            elif is_blocked(product, settings):
                raise ValueError("An item in the basket is hidden")
            price = sale_price(product["price_pence"], settings["whole_prices"])
            line = price * qty
            total += line
            resolved.append(
                {
                    "barcode": barcode,
                    "name": product["name"],
                    "qty": qty,
                    "price_pence": price,
                    "line_pence": line,
                }
            )

        card = None
        change = 0
        if method == "card":
            if not card_barcode:
                raise ValueError("Scan a card to pay")
            card = self.get_card_by_barcode(card_barcode)
            if card is None:
                raise ValueError("That card is not in this shop")
            if settings["card_limit"] and card["balance_pence"] < total:
                raise ValueError("Not enough money on this card")
        else:
            if tendered_pence is None:
                tendered_pence = 0
            if tendered_pence < 0 or (settings["exact_cash"] and tendered_pence < total):
                raise ValueError("Not enough cash")
            if tendered_pence > 200000:
                raise ValueError("Cash amount is too large")
            change = max(0, tendered_pence - total)

        with self.connect() as conn:
            if card is not None and settings["card_limit"]:
                conn.execute(
                    "UPDATE cards SET balance_pence = balance_pence - ? WHERE id = ?",
                    (total, card["id"]),
                )
            cur = conn.execute(
                """
                INSERT INTO sales (total_pence, method, card_id, tendered_pence, change_pence, items_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    total,
                    method,
                    card["id"] if card else None,
                    tendered_pence if method == "cash" else total,
                    change,
                    json.dumps(resolved),
                    utc_now(),
                ),
            )
            sale_id = int(cur.lastrowid)

        updated_card = self.get_card(card["id"]) if card else None
        return {
            "id": sale_id,
            "total_pence": total,
            "method": method,
            "change_pence": change,
            "tendered_pence": tendered_pence if method == "cash" else total,
            "items": resolved,
            "card": updated_card,
        }
