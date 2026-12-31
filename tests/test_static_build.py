import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from deploy.build_static import build
from till.backup import parse_backup
from till.barcode import card_barcode_for, ean13_modules, play_price_pence, scan_candidates
from till.catalogue import QUICK_DEFAULTS, guess_icon, is_unsuitable

CODES = ["800869800207", "8008698002070", "03600029145", "036000291452", "990000000001", "12345678"]
NAMES = [
    "Apple juice", "Chocolate Chip Oat Bar", "Ice cream", "Hot dogs", "Red Wine", "Ginger beer",
    "Alcohol free beer", "Fruit cocktail", "Something", "Pizza base", "Bananas", "Orange juice", "Tomatoes",
]


@pytest.fixture(scope="module")
def dist(tmp_path_factory):
    return build(tmp_path_factory.mktemp("site") / "dist")


def test_build_uses_relative_paths(dist):
    for page in ("index.html", "print-cards.html"):
        html = (dist / page).read_text(encoding="utf-8")
        assert "/static/" not in html
        for asset in re.findall(r'(?:src|href)="([^"]+)"', html):
            assert (dist / asset).is_file()
        assert "local-api.js" in html


def test_build_bundles_barcode_reader(dist):
    for name in ("barcode-detector.js", "zxing_reader.wasm", "LICENSE.txt"):
        assert (dist / "vendor" / "barcode-detector" / name).is_file()


@pytest.fixture(scope="module")
def result(dist, tmp_path_factory):
    node = shutil.which("node")
    if not node:
        pytest.skip("Node.js is needed to test the browser-only backend")
    inputs = tmp_path_factory.mktemp("in") / "input.json"
    inputs.write_text(json.dumps({"codes": CODES, "names": NAMES}))
    harness = Path(__file__).with_name("local_api_harness.js")
    output = subprocess.run([node, str(harness), str(dist), str(inputs)], capture_output=True, text=True, check=True)
    return json.loads(output.stdout)


def test_rules_match_python(result):
    assert result["candidates"] == [scan_candidates(c) for c in CODES]
    assert result["prices"] == [play_price_pence(scan_candidates(c)[0]) for c in CODES]
    assert result["icons"] == [guess_icon(n) for n in NAMES]
    assert result["unsuitable"] == [is_unsuitable(n) for n in NAMES]
    card = next(c for c in result["cards"] if c["id"] == 1)
    assert card["barcode"] == card_barcode_for(1)
    assert card["svg"].count("<rect") == ean13_modules(card["barcode"]).count("1")


def test_browser_backend_flow(result):
    assert result["settingsGet"]["can_exit"] is False
    assert not result["kioskExit"]["ok"]
    assert result["found"]["product"]["barcode"] == "5000157024671"
    assert result["blocked"]["kind"] == "blocked"
    assert result["mystery"]["product"]["mystery"]
    assert result["failed"]["failed_scans"][0]["barcode"] == "2899999999991"
    assert result["easyCash"]["ok"]
    assert result["saved"]["shop_name"] == "Corner Shop"
    assert not result["badSetting"]["ok"]
    assert not result["strictCash"]["ok"]
    sale = result["card"]["sale"]
    assert sale["card"]["balance_pence"] == 2000 - sale["total_pence"]
    assert not result["declined"]["ok"]
    assert result["edited"]["product"]["brand"] == "Heinz"
    assert result["hidden"]["kind"] == "blocked"
    assert result["newCard"]["card"]["barcode"] == card_barcode_for(3)
    assert result["renamed"]["card"]["name"] == "Kit"
    assert not result["blankName"]["ok"]
    assert not result["missingName"]["ok"]
    renamed = next(c for c in result["cardsAfterRename"] if c["id"] == 3)
    assert renamed["name"] == "Kit" and renamed["barcode"] == card_barcode_for(3)


def test_browser_quick_items_and_backup(result):
    assert {p["barcode"] for p in result["quick"]} == {d["barcode"] for d in QUICK_DEFAULTS}
    assert result["newQuick"]["product"]["icon"] == "strawberry"
    settings, cards, products = parse_backup(result["backup"])
    assert settings["shop_name"] == "Corner Shop" and len(cards) == 3 and len(products) == 15
    assert not result["badBackup"]["ok"]
    assert result["restored"]["settings"]["shop_name"] == "Restored"
    after = result["afterRestore"]["products"]
    assert len(after) == 2 and after[0]["image"] == ""
    assert result["cardAfterRestore"]["card"]["barcode"] == card_barcode_for(3)
