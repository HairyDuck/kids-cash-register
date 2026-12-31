"""Look up real products by barcode and cache the picture."""

from __future__ import annotations

import http.client
import ipaddress
import json
import socket
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

from till.catalogue import guess_icon, is_unsuitable

USER_AGENT = "KidsCashRegister/1.0 (home role-play till)"
TIMEOUT_SECONDS = 5
FIELDS = (
    "product_name,product_name_en,generic_name,generic_name_en,"
    "abbreviated_product_name,brands,image_front_small_url,"
    "image_front_url,image_small_url,image_url,categories_tags"
)
OPEN_FACTS_SOURCES = (
    ("openfoodfacts", "https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=" + FIELDS),
    ("openbeautyfacts", "https://world.openbeautyfacts.org/api/v2/product/{code}.json?fields=" + FIELDS),
    ("openproductsfacts", "https://world.openproductsfacts.org/api/v2/product/{code}.json?fields=" + FIELDS),
    ("openpetfoodfacts", "https://world.openpetfoodfacts.org/api/v2/product/{code}.json?fields=" + FIELDS),
)
OPEN_LIBRARY_URL = "https://openlibrary.org/api/books?bibkeys=ISBN:{code}&format=json&jscmd=data"
OPEN_LIBRARY_COVER_URL = "https://covers.openlibrary.org/b/isbn/{code}-M.jpg?default=false"
UPCITEMDB_URL = "https://api.upcitemdb.com/prod/trial/lookup?upc={code}"


class LookupError(Exception):
    """The product catalogues could not be reached."""


def _get_json(url: str) -> dict[str, Any]:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            payload = response.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return {"status": 0}
        raise LookupError(f"Product lookup failed ({exc.code})") from exc
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as exc:
        raise LookupError("Product lookup failed") from exc
    try:
        data = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise LookupError("Product lookup failed") from exc
    if not isinstance(data, dict):
        raise LookupError("Product lookup failed")
    return data


def _clean_text(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(value.split())


def is_isbn(barcode: str) -> bool:
    return len(barcode) == 13 and barcode.startswith(("978", "979")) and barcode.isdigit()


def _found(name: str, brand: str, image_url: str, source: str, categories: list[str]) -> dict[str, Any]:
    return {
        "name": name[:80],
        "brand": brand[:60],
        "image_url": image_url,
        "source": source,
        "icon": guess_icon(name, categories, source),
        "unsuitable": is_unsuitable(name, categories),
    }


def product_from_payload(data: dict[str, Any], source: str = "catalogue") -> Optional[dict[str, Any]]:
    if data.get("status") != 1:
        return None
    product = data.get("product")
    if not isinstance(product, dict):
        return None
    name = (
        _clean_text(product.get("product_name_en"))
        or _clean_text(product.get("product_name"))
        or _clean_text(product.get("generic_name_en"))
        or _clean_text(product.get("generic_name"))
        or _clean_text(product.get("abbreviated_product_name"))
    )
    brand = _clean_text(product.get("brands")).split(",")[0].strip()
    if not name and brand:
        name = brand
    if not name:
        return None
    image_url = (
        _clean_text(product.get("image_front_small_url"))
        or _clean_text(product.get("image_front_url"))
        or _clean_text(product.get("image_small_url"))
        or _clean_text(product.get("image_url"))
    )
    tags = product.get("categories_tags")
    categories = [tag for tag in tags if isinstance(tag, str)] if isinstance(tags, list) else []
    return _found(name, brand, image_url, source, categories)


def product_from_openlibrary(data: dict[str, Any], barcode: str) -> Optional[dict[str, Any]]:
    book = data.get(f"ISBN:{barcode}")
    if not isinstance(book, dict):
        return None
    name = _clean_text(book.get("title"))
    if not name:
        return None
    brand = ""
    authors = book.get("authors")
    if isinstance(authors, list) and authors and isinstance(authors[0], dict):
        brand = _clean_text(authors[0].get("name"))
    if not brand:
        publishers = book.get("publishers")
        if isinstance(publishers, list) and publishers and isinstance(publishers[0], dict):
            brand = _clean_text(publishers[0].get("name"))
    cover = book.get("cover")
    image_url = ""
    if isinstance(cover, dict):
        image_url = (
            _clean_text(cover.get("medium"))
            or _clean_text(cover.get("large"))
            or _clean_text(cover.get("small"))
        )
    if not image_url:
        image_url = OPEN_LIBRARY_COVER_URL.format(code=barcode)
    return _found(name, brand, image_url, "openlibrary", [])


def product_from_upcitemdb(data: dict[str, Any]) -> Optional[dict[str, Any]]:
    items = data.get("items")
    if not isinstance(items, list):
        return None
    for item in items:
        if not isinstance(item, dict):
            continue
        name = _clean_text(item.get("title"))
        if not name:
            continue
        brand = _clean_text(item.get("brand")) or _clean_text(item.get("publisher"))
        images = item.get("images")
        image_url = ""
        if isinstance(images, list):
            clean_images = [_clean_text(u) for u in images if isinstance(u, str) and safe_image_url(_clean_text(u))]
            https_images = [u for u in clean_images if u.startswith("https://")]
            if https_images:
                image_url = https_images[0]
            elif clean_images:
                image_url = clean_images[0]
        categories = [part.strip() for part in _clean_text(item.get("category")).split(">") if part.strip()]
        return _found(name, brand, image_url, "upcitemdb", categories)
    return None


def _lookup_open_facts(barcode: str, fetch_json, errors: list[str]) -> tuple[Optional[dict[str, Any]], bool]:
    reached = False

    def query(source_name: str, template: str):
        try:
            return source_name, fetch_json(template.format(code=barcode)), None
        except LookupError as exc:
            return source_name, {}, exc

    with ThreadPoolExecutor(max_workers=len(OPEN_FACTS_SOURCES)) as pool:
        results = list(pool.map(lambda source: query(*source), OPEN_FACTS_SOURCES))
    for source_name, data, error in results:
        if error is not None:
            errors.append(f"{source_name}: {error}")
            continue
        reached = True
        found = product_from_payload(data, source=source_name)
        if found:
            return found, True
    return None, reached


def lookup_product(
    barcode: str, fetch_json=_get_json, errors: Optional[list[str]] = None
) -> Optional[dict[str, Any]]:
    """Return the first catalogue match. Catalogues that failed are noted in `errors`."""
    reached = False
    if errors is None:
        errors = []

    if is_isbn(barcode):
        try:
            data = fetch_json(OPEN_LIBRARY_URL.format(code=barcode))
            reached = True
            found = product_from_openlibrary(data, barcode)
            if found:
                return found
        except LookupError as exc:
            errors.append(f"openlibrary: {exc}")
    else:
        found, reached = _lookup_open_facts(barcode, fetch_json, errors)
        if found:
            return found

    try:
        data = fetch_json(UPCITEMDB_URL.format(code=barcode))
        reached = True
        found = product_from_upcitemdb(data)
        if found:
            return found
    except LookupError as exc:
        errors.append(f"upcitemdb: {exc}")

    if not reached and errors:
        raise LookupError("Product lookup failed")
    return None


def safe_image_url(url: str) -> bool:
    """Accept only public http(s) picture links, never a local or private host."""
    try:
        parsed = urlparse(url)
        host = (parsed.hostname or "").strip().lower().rstrip(".")
    except ValueError:
        return False
    if parsed.scheme not in ("https", "http"):
        return False
    if not host or host == "localhost" or host.endswith((".local", ".internal", ".localhost")):
        return False
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        return "." in host
    return addr.is_global


def _is_public_host(hostname: str) -> bool:
    try:
        infos = socket.getaddrinfo(hostname, None)
    except (OSError, UnicodeError):
        return False
    if not infos:
        return False
    for info in infos:
        ip_str = info[4][0]
        try:
            if not ipaddress.ip_address(ip_str).is_global:
                return False
        except ValueError:
            return False
    return True


def _looks_like_image(payload: bytes) -> bool:
    return (
        payload.startswith(b"\xff\xd8\xff")
        or payload.startswith(b"\x89PNG\r\n\x1a\n")
        or (payload.startswith(b"RIFF") and payload[8:12] == b"WEBP")
        or payload.startswith((b"GIF87a", b"GIF89a"))
    )


MAX_IMAGE_BYTES = 3_000_000


def _fetchable(url: str) -> bool:
    if not safe_image_url(url):
        return False
    host = urlparse(url).hostname
    return bool(host) and _is_public_host(host)


class _PublicRedirects(urllib.request.HTTPRedirectHandler):
    """Stop a public image link from redirecting into the home network."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not _fetchable(newurl):
            raise urllib.error.URLError("Redirect to a private address")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_image_opener = urllib.request.build_opener(_PublicRedirects)


def download_image(url: str, destination: Path) -> bool:
    if not _fetchable(url):
        return False
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with _image_opener.open(request, timeout=TIMEOUT_SECONDS) as response:
            payload = response.read(MAX_IMAGE_BYTES + 1)
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError, ValueError):
        return False
    return save_image(payload, destination)


def save_image(payload: bytes, destination: Path) -> bool:
    if not payload or len(payload) > MAX_IMAGE_BYTES or not _looks_like_image(payload):
        return False
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(payload)
    return True
