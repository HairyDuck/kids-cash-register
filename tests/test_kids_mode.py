import re
import sqlite3
from pathlib import Path

import pytest

import app as till_app
from till.barcode import card_barcode_for
from till.catalogue import ICONS, guess_icon, is_unsuitable
from till.lookup import lookup_product
from till.settings import DEFAULTS, sale_price
from till.store import Store

CODE = "5000157024671"
PNG = b"\x89PNG\r\n\x1a\n fake"


@pytest.fixture
def till(tmp_path, monkeypatch):
    store = Store(tmp_path / "till.db")
    monkeypatch.setattr(till_app, "store", store)
    monkeypatch.setattr(till_app, "IMAGE_DIR", tmp_path / "images")
    monkeypatch.setattr(till_app, "lookup_product", lambda barcode, errors=None: None)
    till_app.app.config["TESTING"] = True
    return till_app.app.test_client(), store


def pay(http, method="cash", **extra):
    body = {"method": method, "items": [{"barcode": CODE, "qty": 1}], **extra}
    return http.post("/api/checkout", json=body).get_json()


def scan(http, shop=True):
    return http.post("/api/scan", json={"code": CODE, "shop": shop}).get_json()


def test_settings_persist_and_reject_bad_values(till):
    http, store = till
    assert http.get("/api/settings").get_json()["settings"] == DEFAULTS
    saved = http.post("/api/settings", json={"card_limit": True, "shop_name": "  Corner  Shop "}).get_json()
    assert saved["settings"]["shop_name"] == "Corner Shop"
    assert Store(store.db_path).get_settings()["card_limit"] is True
    for bad in ({"nope": True}, {"speech": "yes"}, {"currency": "BTC"}, {"shop_name": ""}, ["x"]):
        assert http.post("/api/settings", json=bad).status_code == 400


def test_payments_always_work_by_default(till):
    http, store = till
    store.save_product(CODE, "Beanz", 250, "shop")
    card = store.set_card_balance(1, 0)
    assert pay(http, "card", card_barcode=card["barcode"])["ok"]
    assert store.get_card(1)["balance_pence"] == 0
    sale = pay(http, tendered_pence=100)["sale"]
    assert sale["change_pence"] == 0


def test_strict_payments_when_enabled(till):
    http, store = till
    store.update_settings({"card_limit": True, "exact_cash": True})
    store.save_product(CODE, "Beanz", 250, "shop")
    store.set_card_balance(1, 0)
    assert not pay(http, "card", card_barcode=card_barcode_for(1))["ok"]
    assert not pay(http, tendered_pence=100)["ok"]
    assert pay(http, tendered_pence=500)["sale"]["change_pence"] == 200


def test_whole_prices_keep_the_stored_price(till):
    http, store = till
    assert [sale_price(p, True) for p in (45, 149, 150, 450)] == [100, 100, 200, 500]
    store.save_product(CODE, "Beanz", 120, "shop")
    assert scan(http)["product"]["price_pence"] == 100
    store.update_settings({"whole_prices": False})
    assert scan(http)["product"]["price_pence"] == 120


def test_mystery_items(till):
    http, store = till
    found = scan(http)
    assert found["product"]["mystery"] and found["product"]["icon"] == "mystery"
    assert store.get_product(CODE) is None
    assert store.list_failed_scans()[0]["barcode"] == CODE
    assert pay(http, tendered_pence=500)["sale"]["total_pence"] == found["product"]["price_pence"]
    assert scan(http, shop=False)["kind"] == "unknown"
    store.update_settings({"mystery_items": False})
    assert scan(http)["kind"] == "unknown"
    assert not pay(http, tendered_pence=500)["ok"]


@pytest.mark.parametrize("name", ["Red Wine 75cl", "Premium Lager", "Vodka", "Tobacco pouch", "Vape kit"])
def test_unsuitable_names(name):
    assert is_unsuitable(name)


@pytest.mark.parametrize("name", ["Ginger beer", "Wine gums", "Alcohol free beer", "Red wine vinegar", "Fruit cocktail", "Gingerbread"])
def test_suitable_names(name):
    assert not is_unsuitable(name)


def test_unsuitable_items_are_blocked_until_allowed(till, monkeypatch):
    http, store = till
    payload = {"status": 1, "product": {"product_name": "Rioja", "categories_tags": ["en:alcoholic-beverages", "en:wines"]}}
    monkeypatch.setattr(till_app, "lookup_product", lambda barcode, errors=None: lookup_product(barcode, lambda url: payload))
    assert scan(http) == {"ok": True, "kind": "blocked"}
    assert not pay(http, tendered_pence=500)["ok"]
    assert scan(http, shop=False)["product"]["blocked"]
    store.update_settings({"block_unsuitable": False})
    assert scan(http)["kind"] == "product"
    http.patch(f"/api/products/{CODE}", json={"visibility": "hide"})
    assert scan(http)["kind"] == "blocked"


def test_editing_keeps_photo_and_brand(till):
    http, store = till
    store.save_product(CODE, "Beanz in sauce", 120, "catalogue", brand="Heinz", image_file=f"{CODE}.jpg")
    edited = http.patch(f"/api/products/{CODE}", json={"name": "Beans", "price_pence": 300}).get_json()["product"]
    assert (edited["name"], edited["brand"], edited["image"]) == ("Beans", "Heinz", f"/media/{CODE}")
    http.post("/api/products", json={"barcode": CODE, "name": "Beans 2", "price_pence": 200})
    assert store.get_product(CODE)["image_file"] == f"{CODE}.jpg"
    assert http.patch(f"/api/products/{CODE}", json={"icon": "apple", "use_icon": True}).get_json()["product"]["use_icon"]
    for bad in ({"icon": "nope"}, {"name": ""}, {"price_pence": "x"}, {"visibility": 3}):
        assert http.patch(f"/api/products/{CODE}", json=bad).status_code == 400
    assert http.patch("/api/products/12345678", json={}).status_code == 404


def test_image_upload_and_link(till, monkeypatch):
    http, store = till
    store.save_product(CODE, "Beanz", 120, "shop")
    assert http.post(f"/api/products/{CODE}/image", data=b"<svg/>").status_code == 400
    first = http.post(f"/api/products/{CODE}/image", data=PNG).get_json()["product"]
    assert http.get(first["image"]).mimetype == "image/png"
    assert http.patch(f"/api/products/{CODE}", json={"image_url": "http://127.0.0.1/x.png"}).status_code == 400

    def fake_download(url, destination):
        destination.write_bytes(PNG)
        return True

    monkeypatch.setattr(till_app, "download_image", fake_download)
    second = http.patch(f"/api/products/{CODE}", json={"image_url": "https://example.com/a.png"}).get_json()["product"]
    assert second["image"] != first["image"]
    assert len(list(till_app.IMAGE_DIR.iterdir())) == 1


def test_old_database_is_migrated(tmp_path):
    path = tmp_path / "old.db"
    with sqlite3.connect(path) as conn:
        conn.execute(
            "CREATE TABLE products (barcode TEXT PRIMARY KEY, name TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '', "
            "image_file TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', price_pence INTEGER NOT NULL, "
            "source TEXT NOT NULL, updated_at TEXT NOT NULL)"
        )
        conn.execute("INSERT INTO products (barcode, name, price_pence, source, updated_at) VALUES (?, 'Red wine', 100, 'catalogue', '')", (CODE,))
    product = Store(path).get_product(CODE)
    assert product["unsuitable"] and product["icon"] == "bag"


def test_icons_are_guessed_and_all_drawn():
    assert guess_icon("Apple juice") == "drink"
    assert guess_icon("Chocolate Chip Oat Bar") == "biscuit"
    assert guess_icon("Something", ["en:beverages", "en:apple-juices"]) == "drink"
    assert guess_icon("The Gruffalo", source="openlibrary") == "book"
    drawn = set(re.findall(r"^    (\w+): \"", (Path(till_app.ROOT) / "static" / "icons.js").read_text(), re.M))
    assert set(ICONS) | {"mystery"} <= drawn


def test_speech_endpoint(till, monkeypatch):
    http, _store = till
    monkeypatch.setattr(till_app, "synthesise", lambda text: b"RIFF" + text.encode())
    assert http.get("/api/speech?text=Hello").data == b"RIFFHello"
    assert http.get("/api/speech").status_code == 400
    monkeypatch.setattr(till_app, "synthesise", lambda text: None)
    assert http.get("/api/speech?text=Hello").status_code == 503


def test_bad_requests_are_rejected(till):
    http, _store = till
    assert http.post("/api/scan", json=["x"]).status_code == 400
    assert http.post("/api/checkout", json={"method": "cash", "items": ["x"]}).status_code == 400
    assert http.post("/api/checkout", json={"method": "cash", "items": [{"barcode": CODE, "qty": "x"}]}).status_code == 400
    blocked = http.post("/api/settings", json={"speech": False}, headers={"Origin": "https://evil.example"})
    assert blocked.status_code == 403
