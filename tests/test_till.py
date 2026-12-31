import os
import sqlite3
import tempfile
from pathlib import Path

import pytest

DATA = Path(tempfile.mkdtemp(prefix="kids-till-"))
os.environ["KIDS_TILL_DATA"] = str(DATA)

import app as till_app
from till.barcode import (
    card_barcode_for,
    ean13_is_valid,
    ean13_modules,
    ean13_svg,
    normalise_barcode,
    play_price_pence,
    scan_candidates,
)
from till.lookup import (
    LookupError,
    lookup_product,
    product_from_payload,
    safe_image_url,
)
from till.store import Store


@pytest.fixture
def client(tmp_path, monkeypatch):
    store = Store(tmp_path / "till.db")
    monkeypatch.setattr(till_app, "store", store)
    monkeypatch.setattr(till_app, "IMAGE_DIR", tmp_path / "images")
    till_app.app.config["TESTING"] = True
    return till_app.app.test_client(), store


def test_ean13_and_card_barcodes():
    assert normalise_barcode("5449 0000 0099 6") == "5449000000996"
    assert ean13_is_valid("5449000000996")
    assert ean13_is_valid("5000157024671")
    card = card_barcode_for(1)
    assert card == "9900000000011"
    assert ean13_is_valid(card)
    assert ean13_modules(card).startswith("101")
    assert "9900000000011" in ean13_svg(card)


def test_play_price_is_stable():
    assert play_price_pence("5449000000996") == play_price_pence("5449000000996")
    assert 45 <= play_price_pence("5000157024671") <= 450


def test_catalogue_payload_uses_english_name_and_photo():
    found = product_from_payload(
        {
            "status": 1,
            "product": {
                "product_name": "Beanz",
                "product_name_en": "Beanz in a rich tomato sauce",
                "brands": "Heinz, Other",
                "image_front_small_url": "https://images.openfoodfacts.org/front.jpg",
            },
        }
    )
    assert found["name"] == "Beanz in a rich tomato sauce"
    assert found["brand"] == "Heinz"
    assert found["image_url"].endswith("front.jpg")


def test_scan_uses_catalogue_photo(client, monkeypatch):
    http, store = client
    image = till_app.IMAGE_DIR / "5000157024671.download"

    def fake_lookup(barcode, errors=None):
        assert barcode == "5000157024671"
        return {
            "name": "Beanz in a rich tomato sauce",
            "brand": "Heinz",
            "image_url": "https://images.openfoodfacts.org/images/products/500/015/702/4671/front_en.459.200.jpg",
        }

    def fake_download(url, destination):
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(b"\xff\xd8\xff fake jpeg")
        return True

    monkeypatch.setattr(till_app, "lookup_product", fake_lookup)
    monkeypatch.setattr(till_app, "download_image", fake_download)

    response = http.post("/api/scan", json={"code": "5000157024671"})
    data = response.get_json()
    assert response.status_code == 200
    assert data["kind"] == "product"
    assert data["product"]["name"] == "Beanz in a rich tomato sauce"
    assert data["product"]["image"] == "/media/5000157024671"
    photo = http.get("/media/5000157024671")
    assert photo.status_code == 200
    assert photo.mimetype == "image/jpeg"
    assert store.get_product("5000157024671")["image_file"] == "5000157024671.jpg"
    assert not image.exists()


def test_card_checkout_takes_play_money(client):
    http, store = client
    store.update_settings({"card_limit": True, "whole_prices": False})
    store.save_product("5000157024671", "Beanz", 120, "shop")
    card = store.get_card_by_barcode(card_barcode_for(1))
    response = http.post(
        "/api/checkout",
        json={
            "method": "card",
            "card_barcode": card["barcode"],
            "items": [{"barcode": "5000157024671", "qty": 2}],
        },
    )
    data = response.get_json()
    assert response.status_code == 200
    assert data["sale"]["total_pence"] == 240
    assert data["sale"]["card"]["balance_pence"] == card["balance_pence"] - 240


def test_existing_card_can_be_renamed(client):
    http, store = client
    card = store.get_card_by_barcode(card_barcode_for(1))
    original_barcode = card["barcode"]
    original_balance = card["balance_pence"]
    renamed = http.post(f"/api/cards/{card['id']}/name", json={"name": "  Jo  "}).get_json()
    assert renamed["ok"] and renamed["card"]["name"] == "Jo"
    saved = store.get_card(card["id"])
    assert saved["name"] == "Jo"
    assert saved["barcode"] == original_barcode
    assert saved["balance_pence"] == original_balance
    blank = http.post(f"/api/cards/{card['id']}/name", json={"name": "   "})
    assert blank.status_code == 400
    assert store.get_card(card["id"])["name"] == "Jo"
    too_long = http.post(f"/api/cards/{card['id']}/name", json={"name": "A" * 25})
    assert too_long.status_code == 400
    missing = http.post("/api/cards/999/name", json={"name": "Jo"})
    assert missing.status_code == 404


def test_pages_use_the_kids_cash_register_name(client):
    http, _store = client
    home = http.get("/").get_data(as_text=True)
    cards = http.get("/print/cards").get_data(as_text=True)
    assert "Kids Cash Register" in home
    assert "Corner Shop" not in home
    assert "Kids Cash Register" in cards
    assert "Corner Shop" not in cards


def test_unknown_product_can_be_added(client, monkeypatch):
    http, store = client
    monkeypatch.setattr(till_app, "lookup_product", lambda barcode, errors=None: None)
    missing = http.post("/api/scan", json={"code": "5012345678900"}).get_json()
    assert missing["kind"] == "unknown"
    saved = http.post(
        "/api/products",
        json={"barcode": "5012345678900", "name": "Toy apple", "price_pence": 50},
    ).get_json()
    assert saved["product"]["name"] == "Toy apple"
    again = http.post("/api/scan", json={"code": "5012345678900"}).get_json()
    assert again["kind"] == "product"
    assert store.get_product("5012345678900")["price_pence"] == 50


def test_isbn_uses_openlibrary_before_upcitemdb():
    calls = []

    def fake_fetch(url):
        calls.append(url)
        if "openlibrary.org" in url:
            return {
                "ISBN:9781509804757": {
                    "title": "The Gruffalo",
                    "authors": [{"name": "Julia Donaldson"}],
                    "cover": {"medium": "https://covers.openlibrary.org/b/id/10281631-M.jpg"},
                }
            }
        raise AssertionError("Should not call other sources once Open Library matches")

    found = lookup_product("9781509804757", fetch_json=fake_fetch)
    assert found["name"] == "The Gruffalo"
    assert found["brand"] == "Julia Donaldson"
    assert found["source"] == "openlibrary"
    assert found["image_url"].endswith("-M.jpg")
    assert len(calls) == 1


def test_non_food_falls_back_to_upcitemdb():
    calls = []

    def fake_fetch(url):
        calls.append(url)
        if "upcitemdb.com" in url:
            return {
                "code": "OK",
                "total": 1,
                "items": [
                    {
                        "title": "Lego Ninjago Mech Jet",
                        "brand": "LEGO",
                        "images": [
                            "http://example.com/old.jpg",
                            "https://images.example.com/lego.jpg",
                        ],
                    }
                ],
            }
        return {"status": 0}

    found = lookup_product("5702016616934", fetch_json=fake_fetch)
    assert found["name"] == "Lego Ninjago Mech Jet"
    assert found["brand"] == "LEGO"
    assert found["source"] == "upcitemdb"
    assert found["image_url"] == "https://images.example.com/lego.jpg"
    assert any("openpetfoodfacts" in u for u in calls)
    assert calls[-1].startswith("https://api.upcitemdb.com/")


def test_upcitemdb_rate_limit_does_not_mark_till_offline():
    def fake_fetch(url):
        if "upcitemdb.com" in url:
            raise LookupError("Product lookup failed (429)")
        return {"status": 0}

    assert lookup_product("5012345678900", fetch_json=fake_fetch) is None


def test_safe_image_url_allows_public_hosts_and_blocks_private():
    assert safe_image_url("https://covers.openlibrary.org/b/id/1-M.jpg")
    assert safe_image_url("https://images.openfoodfacts.org/front.jpg")
    assert not safe_image_url("http://localhost/pic.jpg")
    assert not safe_image_url("http://127.0.0.1/pic.jpg")
    assert not safe_image_url("http://192.168.0.1/pic.jpg")
    assert not safe_image_url("file:///etc/passwd")


def use_fake_catalogues(monkeypatch, fetch_json):
    monkeypatch.setattr(
        till_app,
        "lookup_product",
        lambda barcode, errors=None: lookup_product(barcode, fetch_json=fetch_json, errors=errors),
    )


def test_failed_scans_are_logged_once_per_barcode(client, monkeypatch):
    http, store = client

    def fake_fetch(url):
        if "upcitemdb.com" in url:
            raise LookupError("Product lookup failed (429)")
        return {"status": 0}

    use_fake_catalogues(monkeypatch, fake_fetch)
    for _ in range(2):
        assert http.post("/api/scan", json={"code": "5012345678900"}).get_json()["kind"] == "unknown"
    http.post("/api/scan", json={"code": card_barcode_for(1)})

    [entry] = http.get("/api/failed-scans").get_json()["failed_scans"]
    assert entry["barcode"] == "5012345678900"
    assert entry["reason"] == "not_found"
    assert entry["attempts"] == 2
    assert entry["errors"] == "upcitemdb: Product lookup failed (429)"
    assert entry["product_name"] == ""

    store.save_product("5012345678900", "Toy apple", 50, "shop")
    [entry] = store.list_failed_scans()
    assert entry["product_name"] == "Toy apple"


def test_offline_and_invalid_scans_are_logged(client, monkeypatch):
    http, store = client

    def offline(url):
        raise LookupError("Product lookup failed")

    use_fake_catalogues(monkeypatch, offline)
    assert http.post("/api/scan", json={"code": "9781509804757"}).get_json()["kind"] == "offline"
    assert http.post("/api/scan", json={"code": "123"}).status_code == 400
    assert http.post("/api/scan", json={"code": ""}).status_code == 400

    reasons = {entry["barcode"]: entry["reason"] for entry in store.list_failed_scans()}
    assert reasons == {"9781509804757": "offline", "123": "invalid"}


def test_scan_still_answers_if_logging_fails(client, monkeypatch):
    http, store = client

    def broken(*args):
        raise sqlite3.OperationalError("database is locked")

    use_fake_catalogues(monkeypatch, lambda url: {"status": 0})
    monkeypatch.setattr(store, "log_failed_scan", broken)
    assert http.post("/api/scan", json={"code": "5012345678900"}).get_json()["kind"] == "unknown"


def test_scan_candidates_restore_missing_check_digit():
    assert scan_candidates("800869800207") == ["8008698002070"]
    assert scan_candidates("8008698002070") == ["8008698002070"]
    assert scan_candidates("03600029145") == ["0036000291452"]
    assert scan_candidates("036000291452") == ["0036000291452", "0360002914522"]
    assert scan_candidates("990000000001") == [card_barcode_for(1)]


def test_scan_without_check_digit_finds_products_and_cards(client, monkeypatch):
    http, store = client
    monkeypatch.setattr(till_app, "download_image", lambda url, destination: False)
    monkeypatch.setattr(
        till_app,
        "lookup_product",
        lambda barcode, errors=None: {"name": "Pretzels"} if barcode == "8008698002070" else None,
    )
    found = http.post("/api/scan", json={"code": "800869800207"}).get_json()
    assert found["product"]["barcode"] == "8008698002070"
    card = http.post("/api/scan", json={"code": "990000000001"}).get_json()
    assert card["card"]["barcode"] == card_barcode_for(1)


def test_lan_addresses_skip_loopback():
    addresses = till_app.lan_addresses()
    assert all(not address.startswith("127.") for address in addresses)
    assert len(addresses) == len(set(addresses))


def test_ambiguous_scan_tries_both_readings(client, monkeypatch):
    http, store = client
    tried = []

    def fake_lookup(barcode, errors=None):
        tried.append(barcode)
        return {"name": "Fallback"} if barcode == "0360002914522" else None

    monkeypatch.setattr(till_app, "lookup_product", fake_lookup)
    for _ in range(2):
        found = http.post("/api/scan", json={"code": "036000291452"}).get_json()
        assert found["product"]["barcode"] == "0360002914522"
    assert tried == ["0036000291452", "0360002914522"]
    assert store.list_failed_scans() == []


def test_kiosk_exit_requires_local_pid_file(client, monkeypatch, tmp_path):
    http, _store = client
    monkeypatch.delenv("KIDS_TILL_KIOSK_PID_FILE", raising=False)
    assert http.get("/api/settings").get_json()["can_exit"] is False
    assert http.post("/api/kiosk/exit", json={}).status_code == 403

    pid_file = tmp_path / "kiosk.pid"
    monkeypatch.setenv("KIDS_TILL_KIOSK_PID_FILE", str(pid_file))
    assert http.get("/api/settings").get_json()["can_exit"] is False
    assert http.post("/api/kiosk/exit", json={}).status_code == 404

    pid_file.write_text("424242\n", encoding="utf-8")
    assert http.get("/api/settings").get_json()["can_exit"] is True
    assert http.get("/api/settings", environ_base={"REMOTE_ADDR": "192.168.1.50"}).get_json()["can_exit"] is False
    assert http.post("/api/kiosk/exit", json={}, environ_base={"REMOTE_ADDR": "192.168.1.50"}).status_code == 403

    killed = []
    monkeypatch.setattr(till_app.os, "kill", lambda pid, sig: killed.append((pid, sig)))
    res = http.post("/api/kiosk/exit", json={})
    assert res.status_code == 200 and res.get_json() == {"ok": True}
    assert killed == [(424242, till_app.signal.SIGTERM)]
    assert not pid_file.exists()
