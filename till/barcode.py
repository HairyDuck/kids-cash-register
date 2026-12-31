"""Barcode helpers for products and play credit cards."""

from __future__ import annotations

# GS1 reserves 99 for coupons. Play cards use that range so a shop scanner
# never treats a real product barcode as a card.
CARD_PREFIX = "99"

_L = (
    "0001101",
    "0011001",
    "0010011",
    "0111101",
    "0100011",
    "0110001",
    "0101111",
    "0111011",
    "0110111",
    "0001011",
)
_G = (
    "0100111",
    "0110011",
    "0011011",
    "0100001",
    "0011101",
    "0111001",
    "0000101",
    "0010001",
    "0001001",
    "0010111",
)
_R = (
    "1110010",
    "1100110",
    "1101100",
    "1000010",
    "1011100",
    "1001110",
    "1010000",
    "1000100",
    "1001000",
    "1110100",
)
_PARITY = (
    "LLLLLL",
    "LLGLGG",
    "LLGGLG",
    "LLGGGL",
    "LGLLGG",
    "LGGLLG",
    "LGGGLL",
    "LGLGLG",
    "LGLGGL",
    "LGGLGL",
)


def digits_only(code: str) -> str:
    return "".join(ch for ch in (code or "") if ch.isdigit())


def ean13_check_digit(digits12: str) -> str:
    if len(digits12) != 12 or not digits12.isdigit():
        raise ValueError("EAN-13 check digit needs 12 digits")
    total = sum(int(digit) * (1 if index % 2 == 0 else 3) for index, digit in enumerate(digits12))
    return str((10 - (total % 10)) % 10)


def ean13_is_valid(code: str) -> bool:
    return len(code) == 13 and code.isdigit() and ean13_check_digit(code[:12]) == code[12]


def normalise_barcode(code: str) -> str:
    digits = digits_only(code)
    if len(digits) == 12:
        return "0" + digits
    return digits


def scan_candidates(code: str) -> list[str]:
    """Possible full barcodes for a scan, most likely first.

    Some scanners leave off the final check digit, so an EAN-13 arrives as
    12 digits and a UPC-A as 11. A 12-digit scan can be valid both ways.
    """
    digits = "".join(ch for ch in (code or "") if ch in "0123456789")
    if len(digits) == 11:
        body = "0" + digits
        return [body + ean13_check_digit(body)]
    if len(digits) != 12:
        return [digits]
    upc = "0" + digits
    ean = digits + ean13_check_digit(digits)
    if not ean13_is_valid(upc) or ean.startswith(CARD_PREFIX):
        return [ean]
    return [upc, ean] if digits[0] in "012" else [ean, upc]


def is_card_barcode(code: str) -> bool:
    digits = normalise_barcode(code)
    return len(digits) == 13 and digits.startswith(CARD_PREFIX) and ean13_is_valid(digits)


# In-store range, used for items that have no barcode of their own.
QUICK_PREFIX = "2999"


def quick_barcode_for(serial: int) -> str:
    body = f"{QUICK_PREFIX}{serial:08d}"
    return body + ean13_check_digit(body)


def is_quick_barcode(code: str) -> bool:
    return code.startswith(QUICK_PREFIX) and ean13_is_valid(code)


def card_barcode_for(serial: int) -> str:
    if serial < 1 or serial > 9_999_999_999:
        raise ValueError("Card serial out of range")
    body = f"{CARD_PREFIX}{serial:010d}"
    return body + ean13_check_digit(body)


PRICE_STEPS = (
    45, 50, 60, 75, 85, 99, 110, 120, 135, 150,
    175, 199, 220, 250, 275, 299, 325, 350, 399, 450,
)


def play_price_pence(barcode: str) -> int:
    """Stable pretend price so the same product always costs the same."""
    digits = normalise_barcode(barcode) or "0"
    total = sum(ord(ch) * (index + 3) for index, ch in enumerate(digits))
    return PRICE_STEPS[total % len(PRICE_STEPS)]


def ean13_modules(code: str) -> str:
    if not ean13_is_valid(code):
        raise ValueError("Not a valid EAN-13 barcode")
    parity = _PARITY[int(code[0])]
    bits = ["101"]
    for index, char in enumerate(code[1:7]):
        digit = int(char)
        bits.append(_L[digit] if parity[index] == "L" else _G[digit])
    bits.append("01010")
    for char in code[7:]:
        bits.append(_R[int(char)])
    bits.append("101")
    return "".join(bits)


def ean13_svg(code: str, module: float = 1.6, height: float = 42.0) -> str:
    bits = ean13_modules(code)
    quiet = 11
    width = (len(bits) + quiet + 7) * module
    bars = []
    x = quiet * module
    for bit in bits:
        if bit == "1":
            bars.append(
                f'<rect x="{x:.2f}" y="0" width="{module:.2f}" height="{height:.2f}" fill="#1b1b1b"/>'
            )
        x += module
    label_y = height + 12
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.2f} {label_y + 4:.2f}" '
        f'width="{width:.2f}" height="{label_y + 4:.2f}" role="img" aria-label="Barcode {code}">'
        f'{"".join(bars)}'
        f'<text x="{width / 2:.2f}" y="{label_y:.2f}" text-anchor="middle" '
        f'font-family="ui-monospace, monospace" font-size="11" fill="#1b1b1b">{code}</text>'
        f"</svg>"
    )
