"""Validation for backup files, which both the server and browser versions share."""

from __future__ import annotations

import base64
import binascii
import re
from typing import Any

from till.barcode import is_card_barcode
from till.catalogue import ICONS
from till.lookup import MAX_IMAGE_BYTES, safe_image_url
from till.settings import DEFAULTS, validate_settings
from till.store import CARD_COLOURS, MAX_PRODUCT_NAME, VISIBILITIES

FORMAT = "kids-cash-register-backup"
VERSION = 1
# Pictures travel inside the JSON, so a full shop backup can be large.
MAX_BACKUP_BYTES = 50_000_000
_DATA_URL = re.compile(r"^data:image/(?:jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$")


class BackupError(ValueError):
    pass


def _text(value: Any, limit: int, required: bool = False) -> str:
    text = " ".join(value.split()) if isinstance(value, str) else ""
    if required and not text:
        raise BackupError("A name is missing")
    if required and len(text) > limit:
        raise BackupError("A name is too long")
    return text[:limit]


def _number(value: Any, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise BackupError("A price or balance is out of range")
    return value


def _list(value: Any, limit: int) -> list[dict[str, Any]]:
    if not isinstance(value, list) or len(value) > limit or not all(isinstance(v, dict) for v in value):
        raise BackupError("The backup file is damaged")
    return value


def _card(raw: dict[str, Any]) -> dict[str, Any]:
    barcode = raw.get("barcode")
    if not isinstance(barcode, str) or not barcode.isascii() or not barcode.isdigit() or not is_card_barcode(barcode):
        raise BackupError("A card barcode is not valid")
    if raw.get("colour") not in CARD_COLOURS:
        raise BackupError("A card colour is not valid")
    return {
        "name": _text(raw.get("name"), 24, True),
        "barcode": barcode,
        "colour": raw["colour"],
        "balance_pence": _number(raw.get("balance_pence"), 0, 99999),
    }


def _image(value: Any) -> tuple[str, bytes]:
    if not isinstance(value, str) or not value:
        return "", b""
    match = _DATA_URL.match(value)
    if match:
        try:
            data = base64.b64decode(match.group(1), validate=True)
        except binascii.Error as exc:
            raise BackupError("A picture is damaged") from exc
        return "", data if len(data) <= MAX_IMAGE_BYTES else b""
    return (value, b"") if len(value) <= 2000 and safe_image_url(value) else ("", b"")


def _product(raw: dict[str, Any]) -> dict[str, Any]:
    barcode = raw.get("barcode")
    if not isinstance(barcode, str) or not re.fullmatch(r"[0-9]{8,14}", barcode) or is_card_barcode(barcode):
        raise BackupError("An item barcode is not valid")
    image_url, image_data = _image(raw.get("image"))
    return {
        "barcode": barcode,
        "name": _text(raw.get("name"), MAX_PRODUCT_NAME, True),
        "brand": _text(raw.get("brand"), 60),
        "price_pence": _number(raw.get("price_pence"), 1, 99999),
        "source": _text(raw.get("source"), 30) or "shop",
        "icon": raw["icon"] if raw.get("icon") in ICONS else "bag",
        "visibility": raw["visibility"] if raw.get("visibility") in VISIBILITIES else "auto",
        "use_icon": raw.get("use_icon") is True,
        "unsuitable": raw.get("unsuitable") is True,
        "quick": raw.get("quick") is True,
        "image_url": image_url,
        "image_data": image_data,
    }


def parse_backup(data: Any) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]:
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise BackupError("That is not a Kids Cash Register backup")
    if data.get("version") != VERSION:
        raise BackupError("That backup is from a newer version")
    raw_settings = data.get("settings")
    if not isinstance(raw_settings, dict):
        raise BackupError("The backup file is damaged")
    try:
        settings = {**DEFAULTS, **validate_settings({k: v for k, v in raw_settings.items() if k in DEFAULTS})}
    except ValueError as exc:
        raise BackupError(str(exc)) from exc
    cards = [_card(c) for c in _list(data.get("cards"), 500)]
    products = [_product(p) for p in _list(data.get("products"), 10000)]
    if not cards:
        raise BackupError("The backup has no cards")
    for group in (cards, products):
        if len({item["barcode"] for item in group}) != len(group):
            raise BackupError("The backup has duplicate barcodes")
    return settings, cards, products
