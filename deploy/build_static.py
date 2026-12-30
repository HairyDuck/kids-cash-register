"""Build the browser-only version of Kids Cash Register into dist/.

Run from the repository root: python3 -m deploy.build_static
Shared rules are copied from the Python package so both versions stay in step.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from till import backup, barcode, catalogue, lookup, settings, store

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = '<script src="config.js"></script>\n  <script src="local-api.js"></script>\n  '


def shared_config() -> dict:
    return {
        "defaults": settings.DEFAULTS,
        "currencies": settings.CURRENCIES,
        "cardColours": store.CARD_COLOURS,
        "cardBalance": store.DEFAULT_CARD_BALANCE,
        "mysteryName": store.MYSTERY_NAME,
        "visibilities": store.VISIBILITIES,
        "maxName": store.MAX_PRODUCT_NAME,
        "cardPrefix": barcode.CARD_PREFIX,
        "priceSteps": barcode.PRICE_STEPS,
        "ean": {"L": barcode._L, "G": barcode._G, "R": barcode._R, "parity": barcode._PARITY},
        "icons": catalogue.ICONS,
        "quickPrefix": barcode.QUICK_PREFIX,
        "quickDefaults": catalogue.QUICK_DEFAULTS,
        "backupFormat": backup.FORMAT,
        "backupVersion": backup.VERSION,
        "iconWords": catalogue._ICON_WORDS,
        "sourceIcons": catalogue._SOURCE_ICONS,
        "unsuitableTags": sorted(catalogue._UNSUITABLE_TAGS),
        "alcoholFree": catalogue._ALCOHOL_FREE.pattern,
        "safePhrases": catalogue._SAFE_PHRASES.pattern,
        "unsuitableWords": catalogue._UNSUITABLE_WORDS.pattern,
        "fields": lookup.FIELDS,
        "openLibraryUrl": lookup.OPEN_LIBRARY_URL,
        "openLibraryCoverUrl": lookup.OPEN_LIBRARY_COVER_URL,
    }


def _rewrite(path: Path, anchor: str) -> None:
    html = path.read_text(encoding="utf-8").replace('"/static/', '"')
    if anchor not in html:
        raise RuntimeError(f"Could not find {anchor!r} in {path.name}")
    path.write_text(html.replace(anchor, SCRIPTS + anchor, 1), encoding="utf-8")


def build(output: Path) -> Path:
    if output.exists():
        shutil.rmtree(output)
    shutil.copytree(ROOT / "static", output)
    shutil.copy(ROOT / "web" / "local-api.js", output / "local-api.js")
    shutil.copytree(ROOT / "web" / "vendor", output / "vendor")
    (output / "config.js").write_text(f"window.TillConfig = {json.dumps(shared_config())};\n", encoding="utf-8")
    _rewrite(output / "index.html", '<script src="icons.js">')
    _rewrite(output / "print-cards.html", "<script>")
    return output


if __name__ == "__main__":
    print(f"Built {build(ROOT / 'dist')}")
