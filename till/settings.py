"""Parent-controlled options for how the till behaves."""

from __future__ import annotations

from typing import Any

CURRENCIES = ("£", "$", "€")

# Defaults suit toddlers and young children.
DEFAULTS: dict[str, Any] = {
    "shop_name": "Kids Cash Register",
    "currency": "£",
    "card_limit": False,
    "exact_cash": False,
    "picture_mode": True,
    "speech": True,
    "mystery_items": True,
    "auto_close_receipt": True,
    "ignore_repeat_scans": True,
    "hold_to_remove": True,
    "whole_prices": True,
    "block_unsuitable": True,
    "quick_items": True,
}


def validate_settings(changes: Any) -> dict[str, Any]:
    if not isinstance(changes, dict):
        raise ValueError("Settings are missing")
    clean: dict[str, Any] = {}
    for key, value in changes.items():
        if key not in DEFAULTS:
            raise ValueError("Unknown setting")
        if key == "shop_name":
            name = " ".join(value.split()) if isinstance(value, str) else ""
            if not name or len(name) > 24:
                raise ValueError("Shop name must be 1 to 24 characters")
            clean[key] = name
        elif key == "currency":
            if value not in CURRENCIES:
                raise ValueError("Unknown currency")
            clean[key] = value
        elif isinstance(value, bool):
            clean[key] = value
        else:
            raise ValueError("Setting must be on or off")
    return clean


def sale_price(price_pence: int, whole_prices: bool) -> int:
    """Price charged at the till. The stored price is kept so the option can be undone."""
    if not whole_prices:
        return price_pence
    return max(1, (price_pence + 50) // 100) * 100
