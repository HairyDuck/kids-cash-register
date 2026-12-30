import copy

import pytest

import app as till_app
from till.barcode import card_barcode_for, quick_barcode_for
from till.catalogue import ICONS, QUICK_DEFAULTS
from till.store import Store

CODE = "5000157024671"
PNG = b"\x89PNG\r\n\x1a\n fake"


@pytest.fixture
def till(tmp_path, monkeypatch):
    store = Store(tmp_path / "till.db")
    monkeypatch.setattr(till_app, "store", store)
    monkeypatch.setattr(till_app, "IMAGE_DIR", tmp_path / "images")
    monkeypatch.setattr(till_app, "lookup_product", lambda barcode, errors=None: pytest.fail("looked up online"))
    till_app.app.config["TESTING"] = True
    return till_app.app.test_client(), store


def quick_codes(http):
    return {p["barcode"] for p in http.get("/api/quick-items").get_json()["products"]}


def test_quick_items(till):
    http, store = till
    assert all(item["icon"] in ICONS for item in QUICK_DEFAULTS)
    assert quick_codes(http) == {item["barcode"] for item in QUICK_DEFAULTS}

    added = http.post("/api/quick-items", json={"name": "Bananas", "price_pence": 150}).get_json()["product"]
    assert added["quick"] and added["icon"] == "banana"
    assert added["barcode"] == quick_barcode_for(len(QUICK_DEFAULTS) + 1)
    assert http.post("/api/quick-items", json={"name": "", "price_pence": 150}).status_code == 400
    assert http.post("/api/quick-items", json={"name": "Pear"}).status_code == 400

    store.save_product(CODE, "Beans", 100, "shop")
    http.patch(f"/api/products/{CODE}", json={"quick": True})
    http.patch(f"/api/products/{added['barcode']}", json={"visibility": "hide"})
    assert CODE in quick_codes(http) and added["barcode"] not in quick_codes(http)

    sale = http.post("/api/checkout", json={"method": "cash", "tendered_pence": 500, "items": [{"barcode": QUICK_DEFAULTS[0]["barcode"], "qty": 2}]})
    assert sale.get_json()["ok"]
    unknown = http.post("/api/scan", json={"code": quick_barcode_for(999)}).get_json()
    assert unknown["kind"] == "unknown"


def test_backup_round_trip(till):
    http, store = till
    store.save_product(CODE, "Beans", 120, "shop")
    http.post(f"/api/products/{CODE}/image", data=PNG)
    store.update_settings({"shop_name": "Corner Shop"})
    http.post("/api/checkout", json={"method": "card", "card_barcode": card_barcode_for(1), "items": [{"barcode": CODE, "qty": 1}]})
    saved = http.get("/api/backup").get_json()["backup"]

    store.update_settings({"shop_name": "Changed"})
    store.create_card("Extra", "gold", 100)
    http.post(f"/api/products/{CODE}/image", data=PNG + b"2")

    restored = http.post("/api/backup", json=saved).get_json()
    assert restored["settings"]["shop_name"] == "Corner Shop"
    assert http.get("/api/backup").get_json()["backup"] == saved
    assert http.get(f"/media/{CODE}").data == PNG
    assert len(list(till_app.IMAGE_DIR.iterdir())) == 1


def test_restore_keeps_removed_quick_items_gone(till):
    http, store = till
    saved = http.get("/api/backup").get_json()["backup"]
    saved["products"] = []
    assert http.post("/api/backup", json=saved).get_json()["ok"]
    assert Store(store.db_path).list_products() == []


def test_bad_backups_change_nothing(till):
    http, _ = till
    saved = http.get("/api/backup").get_json()["backup"]
    changes = [
        {"format": "other"}, {"version": 2}, {"settings": {"speech": "yes"}}, {"cards": []},
        {"cards": saved["cards"] * 2}, {"products": [{"barcode": "../../x", "name": "A", "price_pence": 1}]},
        {"products": [{"barcode": CODE, "name": "A", "price_pence": -1}]},
    ]
    for change in changes:
        assert http.post("/api/backup", json={**copy.deepcopy(saved), **change}).status_code == 400
    assert http.post("/api/backup", data="nope").status_code == 400
    assert http.get("/api/backup").get_json()["backup"] == saved


def test_only_backups_may_be_large(till):
    http, _ = till
    big = b"x" * (till_app.MAX_REQUEST_BYTES + 1)
    assert http.post(f"/api/products/{CODE}/image", data=big).status_code == 413
    assert http.post("/api/backup", data=big, content_type="application/json").status_code == 400
