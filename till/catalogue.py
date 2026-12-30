"""Guess an icon for a product and spot items that may not suit children."""

from __future__ import annotations

import re
from typing import Iterable

from till.barcode import quick_barcode_for

ICONS = (
    "bag", "apple", "banana", "orange", "strawberry", "grapes", "carrot", "tomato", "broccoli", "bread", "milk", "cheese", "drink", "sweet",
    "biscuit", "cake", "pizza", "tin", "egg", "cereal", "soap", "toy", "book", "pet",
)

# First match wins, so "chocolate milk" counts as milk and "apple juice" as a drink.
_ICON_WORDS = (
    ("milk", r"milk(?! chocolate)|yogh?urts?|(?<!ice )cream(?! crackers?)|(?<!peanut )butter(?! beans?)"),
    ("drink", r"drinks?|juices?|water(?! biscuits?)|cola|coke|lemonade|fruit squash|soda|smoothies?|tea(?! ?cakes?| ?biscuits?)|coffee|beverages?"),
    ("pizza", r"pizzas?"),
    ("cheese", r"cheeses?(?! bakes| crackers?| biscuits?| crisps)|cheddar"),
    ("egg", r"eggs?"),
    ("cake", r"cakes?|muffins?|panettone|doughnuts?|donuts?|cupcakes?"),
    ("biscuit", r"biscuits?|cookies?|crackers?|oat ?bars?|cereal bars?|flapjacks?|bakes|pretzels?|crisps|wafers?"),
    ("sweet", r"chocolates?|sweets?|candy|candies|minstrels|lollipops?|gums?|ice creams?|confectioner(y|ies)"),
    ("bread", r"breads?|loaf|bread rolls?|bagels?|wraps?|crumpets?|croissants?|brioche"),
    ("cereal", r"cereals?|oats|porridge|muesli|granola|cornflakes|rice|pasta|spaghetti"),
    ("tin", r"beans?|beanz|soups?|tinned|canned|tuna|ketchup|baked"),
    ("banana", r"bananas?"),
    ("orange", r"oranges?|satsumas?|clementines?"),
    ("strawberry", r"strawberr(y|ies)|raspberr(y|ies)|berries"),
    ("grapes", r"grapes?"),
    ("apple", r"apples?|pears?|fruits?"),
    ("tomato", r"tomato(es)?"),
    ("broccoli", r"broccoli|peas|salad|cucumbers?"),
    ("carrot", r"carrots?|potato(es)?|vegetables?|onions?"),
    ("soap", r"soap|shampoo|cleaners?|washing|detergent|toothpaste|lotion|wipes|bleach|moisturi[sz]er|deodorant"),
    ("toy", r"toys?|lego|duplo|dolls?|puzzles?|board games?|play-?doh"),
    ("book", r"books?"),
    ("pet", r"(?<!hot )dogs?|cats?|pets?"),
)
_ICON_PATTERNS = tuple((icon, re.compile(rf"\b(?:{words})\b")) for icon, words in _ICON_WORDS)
QUICK_DEFAULTS = tuple(
    {"barcode": quick_barcode_for(number), "name": name, "icon": icon, "price_pence": price}
    for number, (name, icon, price) in enumerate((
        ("Apple", "apple", 50), ("Banana", "banana", 50), ("Orange", "orange", 60),
        ("Strawberries", "strawberry", 250), ("Grapes", "grapes", 200), ("Carrots", "carrot", 75),
        ("Tomatoes", "tomato", 100), ("Broccoli", "broccoli", 85), ("Bread", "bread", 120),
        ("Croissant", "bread", 99), ("Cupcake", "cake", 150), ("Cookie", "biscuit", 60),
    ), start=1)
)
_SOURCE_ICONS = {"openlibrary": "book", "openbeautyfacts": "soap", "openpetfoodfacts": "pet"}

_UNSUITABLE_TAGS = {
    "en:alcoholic-beverages", "en:beers", "en:wines", "en:ciders", "en:spirits", "en:liqueurs",
    "en:tobacco", "en:cigarettes", "en:e-cigarettes", "en:vapes",
}
_ALCOHOL_FREE = re.compile(r"\b(?:(?:non|no|zero)[- ]?alcohol(?:ic)?|alcohol[- ]?free|de-?alcoholi[sz]ed)\b")
_SAFE_PHRASES = re.compile(
    r"\b(?:(?:fruit|prawn|seafood) cocktails?|"
    r"(?:ginger|root|dandelion|birch) (?:beer|ale)|wine gums?|wine vinegar|rum baba|"
    r"beer[- ]battered|shandy|cider vinegar)\b"
)
_UNSUITABLE_WORDS = re.compile(
    r"\b(?:beers?|lagers?|ipa|wines?|prosecco|champagne|cava|vodka|gin|whiske?y|rum|tequila|brandy|"
    r"liqueurs?|cider|cocktails?(?! sausages?| sticks?| sauce| onions?)|cigarettes?|cigars?|tobacco|vapes?|vaping|e-?liquids?|nicotine)\b"
)


def _normalise(text: str) -> str:
    return " ".join(text.lower().replace("_", " ").split())


def guess_icon(name: str, categories: Iterable[str] = (), source: str = "") -> str:
    if source in _SOURCE_ICONS:
        return _SOURCE_ICONS[source]
    # Catalogue categories run from broad to specific, so try the specific ones first.
    texts = [_normalise(name)]
    texts += [_normalise(tag.split(":")[-1].replace("-", " ")) for tag in reversed(list(categories))]
    for text in texts:
        for icon, pattern in _ICON_PATTERNS:
            if pattern.search(text):
                return icon
    return "bag"


def is_unsuitable(name: str, categories: Iterable[str] = ()) -> bool:
    tags = [tag.lower() for tag in categories]
    if any("non-alcoholic" in tag or "alcohol-free" in tag for tag in tags):
        return False
    if any(tag in _UNSUITABLE_TAGS for tag in tags):
        return True
    text = _normalise(" | ".join([name, *(tag for tag in tags if ":" not in tag)]))
    if _ALCOHOL_FREE.search(text):
        return False
    return bool(_UNSUITABLE_WORDS.search(_SAFE_PHRASES.sub(" ", text)))
