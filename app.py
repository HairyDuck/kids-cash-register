"""Kids Cash Register server."""

from __future__ import annotations

import base64
import os
import signal
import socket
import sqlite3
import uuid
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import urlparse

from flask import Flask, Response, abort, jsonify, request, send_from_directory
from waitress import serve

from till.backup import FORMAT, MAX_BACKUP_BYTES, VERSION, BackupError, parse_backup
from till.barcode import ean13_svg, is_card_barcode, is_quick_barcode, normalise_barcode, play_price_pence, scan_candidates
from till.lookup import MAX_IMAGE_BYTES, LookupError, download_image, lookup_product, safe_image_url, save_image
from till.settings import sale_price
from till.speech import clean_speech, speech_engine, synthesise
from till.store import CARD_COLOURS, MYSTERY_NAME, Store, is_blocked

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("KIDS_TILL_DATA", ROOT / "data"))
IMAGE_DIR = DATA / "images"

app = Flask(__name__, static_folder=str(ROOT / "static"), static_url_path="/static")
MAX_REQUEST_BYTES = MAX_IMAGE_BYTES + 100_000
app.config["MAX_CONTENT_LENGTH"] = MAX_BACKUP_BYTES
store = Store(DATA / "till.db")


def money_error(message: str, status: int = 400):
    return jsonify({"ok": False, "error": message}), status


def json_body() -> dict:
    payload = request.get_json(silent=True)
    return payload if isinstance(payload, dict) else {}


@app.before_request
def block_cross_site_writes():
    """Stop other websites open on the home network from changing the till, and cap request sizes."""
    origin = request.headers.get("Origin")
    if request.method not in ("GET", "HEAD", "OPTIONS") and origin and urlparse(origin).netloc != request.host:
        return money_error("Request blocked", 403)
    if request.path != "/api/backup" and (request.content_length or 0) > MAX_REQUEST_BYTES:
        abort(413)
    return None


@app.after_request
def security_headers(response):
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    return response


@app.errorhandler(413)
def too_large(_error):
    if request.path == "/api/backup":
        return money_error("That backup is too big. The limit is 50 MB.", 413)
    return money_error("That picture is too big. Use one under 3 MB.", 413)


def image_suffix(payload: bytes) -> str:
    if payload.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if payload.startswith(b"\x89PNG"):
        return ".png"
    if payload.startswith(b"RIFF") and payload[8:12] == b"WEBP":
        return ".webp"
    return ".jpg"


def public_product(product: dict, settings: Optional[dict] = None) -> dict:
    settings = settings or store.get_settings()
    image = ""
    if product.get("image_file"):
        image = f"/media/{product['barcode']}"
        version = Path(product["image_file"]).stem.partition("-")[2]
        if version:
            image += f"?v={version}"
    elif product.get("image_url"):
        image = product["image_url"]
    return {
        "barcode": product["barcode"],
        "name": product["name"],
        "brand": product.get("brand") or "",
        "price_pence": sale_price(product["price_pence"], settings["whole_prices"]),
        "stored_price_pence": product["price_pence"],
        "image": image,
        "image_url": product.get("image_url") or "",
        "source": product.get("source") or "",
        "icon": product.get("icon") or "bag",
        "use_icon": bool(product.get("use_icon")),
        "visibility": product.get("visibility") or "auto",
        "unsuitable": bool(product.get("unsuitable")),
        "blocked": is_blocked(product, settings),
        "quick": bool(product.get("quick")),
    }


def mystery_product(barcode: str, settings: dict) -> dict:
    price = play_price_pence(barcode)
    return {
        "barcode": barcode,
        "name": MYSTERY_NAME,
        "brand": "",
        "price_pence": sale_price(price, settings["whole_prices"]),
        "stored_price_pence": price,
        "image": "",
        "image_url": "",
        "source": "mystery",
        "icon": "mystery",
        "use_icon": True,
        "mystery": True,
    }


def public_card(card: dict) -> dict:
    return {
        "id": card["id"],
        "name": card["name"],
        "barcode": card["barcode"],
        "colour": card["colour"],
        "balance_pence": card["balance_pence"],
    }


def store_image(barcode: str, write: Callable[[Path], bool], versioned: bool = False) -> str:
    temp_path = IMAGE_DIR / f"{barcode}-{uuid.uuid4().hex}.download"
    if not write(temp_path):
        return ""
    with temp_path.open("rb") as handle:
        suffix = image_suffix(handle.read(16))
    stem = f"{barcode}-{uuid.uuid4().hex[:8]}" if versioned else barcode
    image_path = IMAGE_DIR / f"{stem}{suffix}"
    temp_path.replace(image_path)
    return image_path.name


def remember_found_product(barcode: str, found: dict) -> dict:
    image_file = ""
    if found.get("image_url"):
        image_file = store_image(barcode, lambda path: download_image(found["image_url"], path))
    existing = store.get_product(barcode)
    price = existing["price_pence"] if existing else play_price_pence(barcode)
    return store.save_product(
        barcode=barcode,
        name=found["name"],
        brand=found.get("brand") or "",
        image_file=image_file,
        image_url=found["image_url"] if safe_image_url(found.get("image_url") or "") else "",
        price_pence=price,
        source=found.get("source") or "catalogue",
        icon=found.get("icon") or "",
        unsuitable=found.get("unsuitable"),
    )


def log_failed_scan(barcode: str, reason: str, errors: list[str] | None = None) -> None:
    try:
        store.log_failed_scan(barcode, reason, "; ".join(errors or []))
    except sqlite3.Error:
        # The scan result still matters more than the log entry.
        app.logger.exception("Could not log failed scan %s", barcode)


@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.get("/print/cards")
def print_cards():
    return send_from_directory(app.static_folder, "print-cards.html")


@app.get("/api/health")
def health():
    return jsonify({"ok": True})


def resolve_scan(code: str) -> list[str]:
    """Candidates for a scan, narrowed to one if the till already knows it."""
    candidates = scan_candidates(code)
    if len(candidates) > 1:
        for candidate in candidates:
            if store.get_product(candidate):
                return [candidate]
    return candidates


def kiosk_pid_file() -> Optional[Path]:
    configured = os.environ.get("KIDS_TILL_KIOSK_PID_FILE", "").strip()
    return Path(configured) if configured else None


def is_local_request() -> bool:
    return request.remote_addr in ("127.0.0.1", "::1")


def can_exit_kiosk() -> bool:
    pid_file = kiosk_pid_file()
    return bool(is_local_request() and pid_file and pid_file.is_file())


@app.get("/api/settings")
def get_settings():
    return jsonify({
        "ok": True,
        "settings": store.get_settings(),
        "server_speech": speech_engine() is not None,
        "can_exit": can_exit_kiosk(),
    })


@app.post("/api/kiosk/exit")
def exit_kiosk():
    pid_file = kiosk_pid_file()
    if not is_local_request() or pid_file is None:
        return money_error("Kiosk exit is not available", 403)
    try:
        pid = int(pid_file.read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        return money_error("Kiosk window is not running", 404)
    if pid <= 1 or pid == os.getpid():
        return money_error("Kiosk window is not running", 404)
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        pid_file.unlink(missing_ok=True)
        return money_error("Kiosk window is not running", 404)
    except PermissionError:
        return money_error("Could not close the kiosk window", 403)
    pid_file.unlink(missing_ok=True)
    return jsonify({"ok": True})


@app.post("/api/settings")
def update_settings():
    try:
        settings = store.update_settings(request.get_json(silent=True))
    except ValueError as exc:
        return money_error(str(exc))
    return jsonify({"ok": True, "settings": settings})


@app.get("/api/speech")
def speech():
    text = clean_speech(request.args.get("text", ""))
    if not text:
        return money_error("Nothing to say")
    audio = synthesise(text)
    if not audio:
        return money_error("Speech is not available", 503)
    return Response(audio, mimetype="audio/wav", headers={"Cache-Control": "max-age=86400"})


def product_response(product: dict, settings: dict, for_shop: bool):
    if for_shop and is_blocked(product, settings):
        return jsonify({"ok": True, "kind": "blocked"})
    return jsonify({"ok": True, "kind": "product", "product": public_product(product, settings)})


def missing_response(kind: str, barcode: str, settings: dict, for_shop: bool):
    if for_shop and settings["mystery_items"]:
        return jsonify({"ok": True, "kind": "product", "product": mystery_product(barcode, settings)})
    return jsonify({"ok": True, "kind": kind, "barcode": barcode})


@app.post("/api/scan")
def scan():
    payload = json_body()
    candidates = resolve_scan(str(payload.get("code") or ""))
    barcode = candidates[0]
    if len(barcode) < 8 or len(barcode) > 14:
        if barcode:
            log_failed_scan(barcode[:32], "invalid")
        return money_error("That barcode does not look right")

    card = store.get_card_by_barcode(barcode)
    if card or is_card_barcode(barcode):
        if card is None:
            return jsonify({"ok": True, "kind": "unknown_card", "barcode": barcode})
        return jsonify({"ok": True, "kind": "card", "card": public_card(card)})

    # Shopkeeper scans leave `shop` off so hidden and unknown items can be edited.
    for_shop = payload.get("shop") is True
    settings = store.get_settings()
    product = store.get_product(barcode)
    if product:
        return product_response(product, settings, for_shop)

    if is_quick_barcode(barcode):
        return missing_response("unknown", barcode, settings, for_shop)

    errors: list[str] = []
    try:
        for candidate in candidates:
            found = lookup_product(candidate, errors=errors)
            if found:
                saved = remember_found_product(candidate, found)
                return product_response(saved, settings, for_shop)
    except LookupError:
        log_failed_scan(barcode, "offline", errors)
        return missing_response("offline", barcode, settings, for_shop)
    log_failed_scan(barcode, "not_found", errors)
    return missing_response("unknown", barcode, settings, for_shop)


@app.get("/api/failed-scans")
def failed_scans():
    return jsonify({"ok": True, "failed_scans": store.list_failed_scans()})


@app.get("/api/products")
def products():
    settings = store.get_settings()
    return jsonify({"ok": True, "products": [public_product(item, settings) for item in store.list_products()]})


@app.post("/api/products")
def add_product():
    payload = json_body()
    barcode = resolve_scan(str(payload.get("barcode") or ""))[0]
    if len(barcode) < 8 or len(barcode) > 14 or is_card_barcode(barcode):
        return money_error("That barcode cannot be used for a product")
    try:
        price = int(payload.get("price_pence"))
    except (TypeError, ValueError, OverflowError):
        return money_error("Enter a price")
    name = str(payload.get("name") or "")
    try:
        if store.get_product(barcode):
            product = store.update_product(barcode, {"name": name, "price_pence": price})
        else:
            product = store.save_product(
                barcode=barcode,
                name=name,
                price_pence=price,
                source="shop",
                brand=str(payload.get("brand") or "")[:60],
            )
    except ValueError as exc:
        return money_error(str(exc))
    return jsonify({"ok": True, "product": public_product(product)})


@app.get("/api/quick-items")
def quick_items():
    settings = store.get_settings()
    items = [p for p in store.list_products() if p["quick"] and not is_blocked(p, settings)]
    return jsonify({"ok": True, "products": [public_product(item, settings) for item in items]})


@app.post("/api/quick-items")
def add_quick_item():
    payload = json_body()
    try:
        price = int(payload.get("price_pence"))
    except (TypeError, ValueError, OverflowError):
        return money_error("Enter a price")
    try:
        product = store.add_quick_item(str(payload.get("name") or ""), price)
    except ValueError as exc:
        return money_error(str(exc))
    return jsonify({"ok": True, "product": public_product(product)})


IMAGE_TYPES = {".png": "image/png", ".webp": "image/webp", ".gif": "image/gif"}


def backup_image(product: dict) -> str:
    """Link to catalogue photos and embed only photos the family added."""
    if product["image_url"]:
        return product["image_url"]
    path = IMAGE_DIR / product["image_file"]
    if not product["image_file"] or not path.is_file():
        return ""
    mime = IMAGE_TYPES.get(path.suffix.lower(), "image/jpeg")
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode('ascii')}"


@app.get("/api/backup")
def export_backup():
    keys = ("barcode", "name", "brand", "price_pence", "source", "icon", "visibility")
    flags = ("use_icon", "unsuitable", "quick")
    return jsonify({
        "ok": True,
        "backup": {
            "format": FORMAT,
            "version": VERSION,
            "settings": store.get_settings(),
            "cards": [{k: v for k, v in public_card(c).items() if k != "id"} for c in store.list_cards()],
            "products": [
                {**{k: p[k] for k in keys}, **{k: bool(p[k]) for k in flags}, "image": backup_image(p)}
                for p in store.list_products()
            ],
        },
    })


@app.post("/api/backup")
def import_backup():
    try:
        settings, cards, items = parse_backup(request.get_json(silent=True))
    except BackupError as exc:
        return money_error(str(exc))
    old = {p["barcode"]: p for p in store.list_products()}
    written: list[str] = []
    try:
        for item in items:
            data = item.pop("image_data")
            previous = old.get(item["barcode"])
            if data:
                # Bind the picture now: the loop variable would otherwise change before the write runs.
                item["image_file"] = store_image(
                    item["barcode"], lambda path, payload=data: save_image(payload, path), versioned=True
                )
                if item["image_file"]:
                    written.append(item["image_file"])
            elif previous and item["image_url"] and previous["image_url"] == item["image_url"]:
                item["image_file"] = previous["image_file"]
        store.replace_all(settings, cards, items)
    except (sqlite3.Error, OSError):
        app.logger.exception("Could not restore backup")
        for name in written:
            (IMAGE_DIR / name).unlink(missing_ok=True)
        return money_error("Could not restore the backup", 500)
    kept = {item.get("image_file") for item in items}
    for previous in old.values():
        if previous["image_file"] and previous["image_file"] not in kept:
            (IMAGE_DIR / previous["image_file"]).unlink(missing_ok=True)
    return jsonify({"ok": True, "settings": store.get_settings()})


def replace_image(product: dict, image_file: str, image_url: str = "") -> dict:
    updated = store.update_product(
        product["barcode"], {"image_file": image_file, "image_url": image_url, "use_icon": False}
    )
    if product["image_file"] and product["image_file"] != image_file:
        (IMAGE_DIR / product["image_file"]).unlink(missing_ok=True)
    return updated


@app.patch("/api/products/<barcode>")
def edit_product(barcode: str):
    product = store.get_product(normalise_barcode(barcode))
    if product is None:
        return money_error("Item not found", 404)
    payload = json_body()
    changes = {key: payload[key] for key in ("name", "icon", "visibility") if key in payload}
    if any(not isinstance(value, str) for value in changes.values()):
        return money_error("That change is not valid")
    for flag in ("use_icon", "quick"):
        if flag in payload:
            changes[flag] = payload[flag] is True
    if "price_pence" in payload:
        try:
            changes["price_pence"] = int(payload["price_pence"])
        except (TypeError, ValueError, OverflowError):
            return money_error("Enter a price")
    try:
        product = store.update_product(product["barcode"], changes)
    except ValueError as exc:
        return money_error(str(exc))
    image_url = str(payload.get("image_url") or "").strip()
    if image_url:
        image_file = store_image(product["barcode"], lambda path: download_image(image_url, path), versioned=True)
        if not image_file:
            return money_error("Could not get a picture from that link")
        product = replace_image(product, image_file, image_url)
    return jsonify({"ok": True, "product": public_product(product)})


@app.post("/api/products/<barcode>/image")
def upload_image(barcode: str):
    product = store.get_product(normalise_barcode(barcode))
    if product is None:
        return money_error("Item not found", 404)
    data = request.get_data()
    image_file = store_image(product["barcode"], lambda path: save_image(data, path), versioned=True)
    if not image_file:
        return money_error("Use a JPEG, PNG, WebP or GIF picture under 3 MB")
    return jsonify({"ok": True, "product": public_product(replace_image(product, image_file))})


@app.get("/api/cards")
def cards():
    items = []
    for card in store.list_cards():
        item = public_card(card)
        item["svg"] = ean13_svg(card["barcode"])
        items.append(item)
    settings = store.get_settings()
    return jsonify({
        "ok": True,
        "cards": items,
        "colours": list(CARD_COLOURS),
        "shop_name": settings["shop_name"],
        "currency": settings["currency"],
        "card_limit": settings["card_limit"],
    })


@app.post("/api/cards")
def add_card():
    payload = json_body()
    try:
        balance = int(payload.get("balance_pence", 2000))
    except (TypeError, ValueError, OverflowError):
        return money_error("Enter a starting balance")
    try:
        card = store.create_card(
            name=str(payload.get("name") or ""),
            colour=str(payload.get("colour") or "teal"),
            balance_pence=balance,
        )
    except ValueError as exc:
        return money_error(str(exc))
    item = public_card(card)
    item["svg"] = ean13_svg(card["barcode"])
    return jsonify({"ok": True, "card": item})


@app.post("/api/cards/<int:card_id>/name")
def card_name(card_id: int):
    payload = json_body()
    try:
        card = store.rename_card(card_id, str(payload.get("name") or ""))
    except KeyError:
        return money_error("Card not found", 404)
    except ValueError as exc:
        return money_error(str(exc))
    return jsonify({"ok": True, "card": public_card(card)})


@app.post("/api/cards/<int:card_id>/balance")
def card_balance(card_id: int):
    payload = json_body()
    try:
        balance = int(payload.get("balance_pence"))
    except (TypeError, ValueError, OverflowError):
        return money_error("Enter a balance")
    try:
        card = store.set_card_balance(card_id, balance)
    except KeyError:
        return money_error("Card not found", 404)
    except ValueError as exc:
        return money_error(str(exc))
    return jsonify({"ok": True, "card": public_card(card)})


@app.post("/api/checkout")
def checkout():
    payload = json_body()
    items = payload.get("items")
    if not isinstance(items, list) or len(items) > 200:
        return money_error("Basket is missing")
    method = str(payload.get("method") or "")
    card_barcode = None
    tendered = None
    if method == "card":
        card_barcode = scan_candidates(str(payload.get("card_barcode") or ""))[0]
    elif method == "cash":
        try:
            tendered = int(payload.get("tendered_pence"))
        except (TypeError, ValueError, OverflowError):
            return money_error("Enter the cash given")
    try:
        sale = store.checkout(items, method, card_barcode=card_barcode, tendered_pence=tendered)
    except ValueError as exc:
        return money_error(str(exc))
    if sale.get("card"):
        sale["card"] = public_card(sale["card"])
    return jsonify({"ok": True, "sale": sale})


@app.get("/media/<barcode>")
def media(barcode: str):
    barcode = normalise_barcode(barcode)
    product = store.get_product(barcode)
    if not product or not product.get("image_file"):
        return money_error("No picture", 404)
    path = IMAGE_DIR / product["image_file"]
    if not path.is_file():
        return money_error("No picture", 404)
    suffix = Path(product["image_file"]).suffix.lower()
    mime = IMAGE_TYPES.get(suffix, "image/jpeg")
    return send_from_directory(IMAGE_DIR, product["image_file"], mimetype=mime)


@app.get("/api/cards/<int:card_id>/svg")
def card_svg(card_id: int):
    card = store.get_card(card_id)
    if card is None:
        return money_error("Card not found", 404)
    return Response(ean13_svg(card["barcode"], module=2.0, height=54.0), mimetype="image/svg+xml")


def lan_addresses() -> list[str]:
    """Return IPv4 addresses other devices on the home network can use.

    A UDP connect picks the address used for the default route without sending
    a packet. Hostname lookup then adds any other local addresses. Both work on
    Windows, macOS and Linux, so the startup message does not depend on ifconfig.
    """
    found: list[str] = []

    def remember(address: str) -> None:
        if address and not address.startswith("127.") and address not in found:
            found.append(address)

    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            probe.connect(("8.8.8.8", 80))
            remember(probe.getsockname()[0])
        finally:
            probe.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            remember(info[4][0])
    except OSError:
        pass
    return found


def main() -> None:
    host = os.environ.get("KIDS_TILL_HOST", "0.0.0.0")
    port = int(os.environ.get("KIDS_TILL_PORT", "8080"))
    print(f"Kids Cash Register on this computer: http://127.0.0.1:{port}")
    for address in lan_addresses():
        print(f"Kids Cash Register on your phone: http://{address}:{port}")
    serve(app, host=host, port=port, threads=8)


if __name__ == "__main__":
    main()
