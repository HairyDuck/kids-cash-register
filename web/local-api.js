/* Browser-only stand-in for app.py, used by the hosted version.
   Everything is kept in localStorage; only barcodes leave the device. */
(function (root) {
  "use strict";

  var C = root.TillConfig;
  var PREFIX = "kids-cash-register:";
  var MAX_FAILED = 100;
  var FACTS_URL = "https://world.openfoodfacts.org/api/v3/product/{code}?product_type=all&fields=product_type," + C.fields;
  var FACTS_SOURCES = { food: "openfoodfacts", beauty: "openbeautyfacts", petfood: "openpetfoodfacts", product: "openproductsfacts" };
  var memory = {};

  function UserError(message) { this.message = message; }
  function fail(message) { throw new UserError(message); }

  /* Storage */

  function read(key, fallback) {
    try {
      var raw = root.localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (err) {
      return key in memory ? memory[key] : fallback;
    }
  }

  function write(key, value) {
    try {
      root.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (err) {
      if (err && err.name === "QuotaExceededError") fail("Browser storage is full. Use an icon for this item.");
      memory[key] = value; /* Storage is blocked, so keep data for this visit only. */
    }
  }

  /* Barcodes */

  function digitsOnly(code) { return String(code || "").replace(/[^0-9]/g, ""); }

  function checkDigit(body) {
    var total = 0;
    for (var i = 0; i < 12; i++) total += Number(body[i]) * (i % 2 ? 3 : 1);
    return String((10 - (total % 10)) % 10);
  }

  function withCheck(body) { return body + checkDigit(body); }
  function isEan13(code) { return /^[0-9]{13}$/.test(code) && checkDigit(code) === code[12]; }
  function isCard(code) { return isEan13(code) && code.indexOf(C.cardPrefix) === 0; }
  function validLength(code) { return code.length >= 8 && code.length <= 14; }

  function candidates(code) {
    var d = digitsOnly(code);
    if (d.length === 11) return [withCheck("0" + d)];
    if (d.length !== 12) return [d];
    var upc = "0" + d;
    var ean = withCheck(d);
    if (!isEan13(upc) || ean.indexOf(C.cardPrefix) === 0) return [ean];
    return "012".indexOf(d[0]) >= 0 ? [upc, ean] : [ean, upc];
  }

  function resolve(code, products) {
    var list = candidates(code);
    var known = list.filter(function (c) { return products[c]; });
    return known.length ? [known[0]] : list;
  }

  function playPrice(code) {
    var total = 0;
    for (var i = 0; i < code.length; i++) total += code.charCodeAt(i) * (i + 3);
    return C.priceSteps[total % C.priceSteps.length];
  }

  function eanSvg(code) {
    var E = C.ean;
    var parity = E.parity[Number(code[0])];
    var bits = "101";
    for (var i = 1; i < 7; i++) bits += E[parity[i - 1]][Number(code[i])];
    bits += "01010";
    for (var j = 7; j < 13; j++) bits += E.R[Number(code[j])];
    bits += "101";
    var m = 1.6, h = 42, quiet = 11, right = 7;
    var width = (bits.length + quiet + right) * m;
    var bars = "";
    for (var k = 0; k < bits.length; k++) {
      if (bits[k] === "1") bars += '<rect x="' + ((k + quiet) * m).toFixed(1) + '" y="0" width="' + m + '" height="' + h + '" fill="#1b1b1b"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + " " + (h + 16) + '" width="' + width + '" height="' + (h + 16) +
      '" role="img" aria-label="Barcode ' + code + '">' + bars +
      '<text x="' + width / 2 + '" y="' + (h + 12) + '" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" fill="#1b1b1b">' + code + "</text></svg>";
  }

  /* Catalogue rules */

  function pattern(source, flags) {
    try {
      return new RegExp(source, flags);
    } catch (err) {
      /* Older Safari has no lookbehind. */
      return new RegExp(source.replace(/\(\?<![^)]*\)/g, ""), flags);
    }
  }

  var iconRules = C.iconWords.map(function (rule) { return [rule[0], pattern("\\b(?:" + rule[1] + ")\\b")]; });
  var alcoholFree = pattern(C.alcoholFree);
  var safePhrases = pattern(C.safePhrases, "g");
  var unsuitableWords = pattern(C.unsuitableWords);

  function clean(value) { return typeof value === "string" ? value.split(/\s+/).filter(Boolean).join(" ") : ""; }
  function lower(text) { return clean(text.toLowerCase().replace(/_/g, " ")); }

  function guessIcon(name, categories, source) {
    if (C.sourceIcons[source]) return C.sourceIcons[source];
    var texts = [lower(name)].concat((categories || []).slice().reverse().map(function (tag) {
      return lower(tag.split(":").pop().replace(/-/g, " "));
    }));
    for (var t = 0; t < texts.length; t++) {
      for (var r = 0; r < iconRules.length; r++) if (iconRules[r][1].test(texts[t])) return iconRules[r][0];
    }
    return "bag";
  }

  function isUnsuitable(name, categories) {
    var tags = (categories || []).map(function (tag) { return tag.toLowerCase(); });
    if (tags.some(function (tag) { return tag.indexOf("non-alcoholic") >= 0 || tag.indexOf("alcohol-free") >= 0; })) return false;
    if (tags.some(function (tag) { return C.unsuitableTags.indexOf(tag) >= 0; })) return true;
    var text = lower(name);
    return !alcoholFree.test(text) && unsuitableWords.test(text.replace(safePhrases, " "));
  }

  /* Settings */

  function guessCurrency() {
    var lang = (root.navigator && root.navigator.language) || "en-GB";
    if (/^en-(US|CA|AU|NZ)$/i.test(lang)) return "$";
    if (/^(de|fr|es|it|nl|pt-PT|fi|el|en-IE)/i.test(lang)) return "€";
    return C.defaults.currency;
  }

  function getSettings() {
    var saved = read("settings", {});
    var settings = Object.assign({}, C.defaults, { currency: guessCurrency() });
    Object.keys(C.defaults).forEach(function (key) {
      if (saved && typeof saved[key] === typeof C.defaults[key]) settings[key] = saved[key];
    });
    return settings;
  }

  function updateSettings(changes) {
    var settings = getSettings();
    Object.keys(changes).forEach(function (key) {
      var value = changes[key];
      if (!Object.prototype.hasOwnProperty.call(C.defaults, key)) fail("Unknown setting");
      if (key === "shop_name") {
        value = clean(value);
        if (!value || value.length > 24) fail("Shop name must be 1 to 24 characters");
      } else if (key === "currency") {
        if (C.currencies.indexOf(value) < 0) fail("Unknown currency");
      } else if (typeof value !== "boolean") fail("Setting must be on or off");
      settings[key] = value;
    });
    write("settings", settings);
    return { settings: settings };
  }

  function salePrice(pence, settings) {
    return settings.whole_prices ? Math.max(1, Math.floor((pence + 50) / 100)) * 100 : pence;
  }

  /* Products */

  function isQuickCode(code) { return isEan13(code) && code.indexOf(C.quickPrefix) === 0; }

  function getProducts() {
    var products = read("products", {});
    if (!read("quick-seeded", false)) {
      C.quickDefaults.forEach(function (d) {
        if (!products[d.barcode]) products[d.barcode] = newProduct(d.barcode, Object.assign({ source: "quick", quick: true }, d));
      });
      try {
        write("products", products);
        write("quick-seeded", true);
      } catch (err) { /* Storage is full; the defaults still show for this visit. */ }
    }
    return products;
  }

  function saveProduct(product) {
    var products = getProducts();
    products[product.barcode] = product;
    write("products", products);
    return product;
  }

  function isBlocked(p, settings) {
    return p.visibility === "hide" || (p.visibility === "auto" && p.unsuitable && settings.block_unsuitable);
  }

  function publicProduct(p, settings) {
    return {
      barcode: p.barcode, name: p.name, brand: p.brand,
      price_pence: salePrice(p.price_pence, settings), stored_price_pence: p.price_pence,
      image: p.image, image_url: "", source: p.source, icon: p.icon, use_icon: p.use_icon,
      visibility: p.visibility, unsuitable: p.unsuitable, blocked: isBlocked(p, settings), quick: Boolean(p.quick)
    };
  }

  function checkName(name) {
    name = clean(name);
    if (!name) fail("Product name is required");
    if (name.length > C.maxName) fail("Product name must be " + C.maxName + " characters or fewer");
    return name;
  }

  function checkPrice(price) {
    if (!Number.isInteger(price)) fail("Enter a price");
    if (price < 1 || price > 99999) fail("Price must be between 0.01 and 999.99");
    return price;
  }

  function newProduct(code, fields) {
    return Object.assign({
      barcode: code, brand: "", image: "", price_pence: playPrice(code), source: "shop",
      icon: guessIcon(fields.name), use_icon: false, unsuitable: isUnsuitable(fields.name), visibility: "auto", quick: false
    }, fields);
  }

  function findProduct(code) {
    return getProducts()[digitsOnly(code)] || fail("Item not found");
  }

  function safeUrl(url) { return /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : ""; }

  function imageLoads(url) {
    return new Promise(function (done) {
      var img = new root.Image();
      var timer = setTimeout(function () { done(false); }, 8000);
      img.onload = function () { clearTimeout(timer); done(true); };
      img.onerror = function () { clearTimeout(timer); done(false); };
      img.src = url;
    });
  }

  function addProduct(body) {
    var products = getProducts();
    var code = resolve(body.barcode, products)[0];
    if (!validLength(code) || isCard(code)) fail("That barcode cannot be used for a product");
    var fields = { name: checkName(body.name), price_pence: checkPrice(body.price_pence) };
    var product = products[code] ? Object.assign(products[code], fields) : newProduct(code, fields);
    return { product: publicProduct(saveProduct(product), getSettings()) };
  }

  async function editProduct(code, body) {
    var p = findProduct(code);
    if ("name" in body) p.name = checkName(body.name);
    if ("price_pence" in body) p.price_pence = checkPrice(body.price_pence);
    if ("icon" in body) p.icon = C.icons.indexOf(body.icon) >= 0 ? body.icon : fail("Unknown icon");
    if ("visibility" in body) p.visibility = C.visibilities.indexOf(body.visibility) >= 0 ? body.visibility : fail("Unknown visibility");
    if ("use_icon" in body) p.use_icon = body.use_icon === true;
    if ("quick" in body) p.quick = body.quick === true;
    if (body.image_url) {
      var url = safeUrl(String(body.image_url).trim());
      if (!url || !(await imageLoads(url))) fail("Could not get a picture from that link");
      p.image = url;
      p.use_icon = false;
    }
    return { product: publicProduct(saveProduct(p), getSettings()) };
  }

  async function uploadImage(code, blob) {
    var p = findProduct(code);
    if (!blob || !/^image\/(jpeg|png|webp|gif)$/.test(blob.type)) fail("Use a JPEG, PNG, WebP or GIF picture");
    p.image = await new Promise(function (done, reject) {
      var reader = new root.FileReader();
      reader.onload = function () { done(reader.result); };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    p.use_icon = false;
    return { product: publicProduct(saveProduct(p), getSettings()) };
  }

  /* Online lookup */

  async function getJson(url) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 6000);
    try {
      var response = await root.fetch(url, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      if (response.status === 404) return {};
      if (!response.ok) throw new Error("Lookup failed");
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function first(obj, keys) {
    for (var i = 0; i < keys.length; i++) if (clean(obj[keys[i]])) return clean(obj[keys[i]]);
    return "";
  }

  function found(name, brand, image, source, categories) {
    return {
      name: name.slice(0, C.maxName), brand: brand.slice(0, 60), image: safeUrl(image.replace(/^http:/, "https:")),
      source: source, icon: guessIcon(name, categories, source), unsuitable: isUnsuitable(name, categories)
    };
  }

  async function lookup(code) {
    if (/^97[89][0-9]{10}$/.test(code)) {
      var book = (await getJson(C.openLibraryUrl.replace("{code}", code)))["ISBN:" + code];
      if (!book || !clean(book.title)) return null;
      var by = (book.authors && book.authors[0]) || (book.publishers && book.publishers[0]) || {};
      var cover = first(book.cover || {}, ["medium", "large", "small"]) || C.openLibraryCoverUrl.replace("{code}", code);
      return found(clean(book.title), clean(by.name), cover, "openlibrary", []);
    }
    var data = await getJson(FACTS_URL.replace("{code}", code));
    var p = data.product;
    if (!p) return null;
    var brand = clean(p.brands).split(",")[0].trim();
    var name = first(p, ["product_name_en", "product_name", "generic_name_en", "generic_name", "abbreviated_product_name"]) || brand;
    if (!name) return null;
    var tags = Array.isArray(p.categories_tags) ? p.categories_tags.filter(function (t) { return typeof t === "string"; }) : [];
    var image = first(p, ["image_front_small_url", "image_front_url", "image_small_url", "image_url"]);
    return found(name, brand, image, FACTS_SOURCES[p.product_type] || "openfoodfacts", tags);
  }

  function logFailed(code, reason) {
    var list = read("failed", []);
    var entry = list.filter(function (f) { return f.barcode === code; })[0] || { barcode: code, attempts: 0 };
    entry.attempts += 1;
    entry.reason = reason;
    list = [entry].concat(list.filter(function (f) { return f !== entry; })).slice(0, MAX_FAILED);
    try { write("failed", list); } catch (err) { /* Logging must not stop a scan. */ }
  }

  function listFailed() {
    var products = getProducts();
    return {
      failed_scans: read("failed", []).map(function (f) {
        return Object.assign({}, f, { product_name: products[f.barcode] ? products[f.barcode].name : "" });
      })
    };
  }

  /* Cards */

  function cardCode(id) { return withCheck(C.cardPrefix + String(id).padStart(10, "0")); }

  function getCards() {
    return read("cards", [
      { id: 1, name: "Sam", barcode: cardCode(1), colour: "teal", balance_pence: C.cardBalance },
      { id: 2, name: "Alex", barcode: cardCode(2), colour: "coral", balance_pence: C.cardBalance }
    ]);
  }

  function cardByCode(code) { return getCards().filter(function (c) { return c.barcode === code; })[0]; }
  function withSvg(card) { return Object.assign({}, card, { svg: eanSvg(card.barcode) }); }

  function checkBalance(value) {
    if (!Number.isInteger(value) || value < 0 || value > 99999) fail("Balance must be between 0 and 999.99");
    return value;
  }

  function listCards() {
    var s = getSettings();
    var cards = getCards().slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    return { cards: cards.map(withSvg), colours: C.cardColours, shop_name: s.shop_name, currency: s.currency, card_limit: s.card_limit };
  }

  function addCard(body) {
    var name = clean(body.name);
    if (!name || name.length > 24) fail("Card name must be 1 to 24 characters");
    if (C.cardColours.indexOf(body.colour) < 0) fail("Unknown card colour");
    var cards = getCards();
    var id = cards.reduce(function (max, c) { return Math.max(max, c.id); }, 0) + 1;
    /* A restored backup can hold barcodes that do not follow the ids. */
    var serial = id;
    while (cards.some(function (c) { return c.barcode === cardCode(serial); })) serial++;
    var card = { id: id, name: name, barcode: cardCode(serial), colour: body.colour, balance_pence: checkBalance(body.balance_pence) };
    write("cards", cards.concat([card]));
    return { card: withSvg(card) };
  }

  function renameCard(id, value) {
    var name = clean(value);
    if (!name || name.length > 24) fail("Card name must be 1 to 24 characters");
    var cards = getCards();
    var card = cards.filter(function (c) { return c.id === id; })[0] || fail("Card not found");
    card.name = name;
    write("cards", cards);
    return card;
  }

  function setBalance(id, value) {
    var cards = getCards();
    var card = cards.filter(function (c) { return c.id === id; })[0] || fail("Card not found");
    card.balance_pence = checkBalance(value);
    write("cards", cards);
    return card;
  }

  /* Scanning and paying */

  function productResult(p, settings, forShop) {
    if (forShop && isBlocked(p, settings)) return { kind: "blocked" };
    return { kind: "product", product: publicProduct(p, settings) };
  }

  async function scan(body) {
    var products = getProducts();
    var list = resolve(body.code, products);
    var code = list[0];
    if (!validLength(code)) fail("That barcode does not look right");
    var card = cardByCode(code);
    if (card) return { kind: "card", card: card };
    if (isCard(code)) return { kind: "unknown_card", barcode: code };

    var settings = getSettings();
    var forShop = body.shop === true;
    if (products[code]) return productResult(products[code], settings, forShop);

    var kind = "unknown";
    try {
      for (var i = 0; i < list.length && !isQuickCode(code); i++) {
        var hit = await lookup(list[i]);
        if (hit) return productResult(saveProduct(newProduct(list[i], hit)), settings, forShop);
      }
    } catch (err) {
      if (err instanceof UserError) throw err;
      kind = "offline";
    }
    if (!isQuickCode(code)) logFailed(code, kind === "offline" ? "offline" : "not_found");
    if (!forShop || !settings.mystery_items) return { kind: kind, barcode: code };
    var price = playPrice(code);
    return {
      kind: "product",
      product: {
        barcode: code, name: C.mysteryName, brand: "", price_pence: salePrice(price, settings), stored_price_pence: price,
        image: "", image_url: "", source: "mystery", icon: "mystery", use_icon: true, mystery: true
      }
    };
  }

  function checkout(body) {
    var settings = getSettings();
    var products = getProducts();
    if (body.method !== "cash" && body.method !== "card") fail("Pay by cash or card");
    if (!Array.isArray(body.items) || !body.items.length) fail("Basket is empty");
    var total = 0;
    var items = body.items.map(function (item) {
      var code = String(item.barcode);
      if (!Number.isInteger(item.qty) || item.qty < 1 || item.qty > 99) fail("Each item needs a quantity from 1 to 99");
      var p = products[code];
      if (!p) {
        if (!settings.mystery_items || !/^[0-9]{8,14}$/.test(code)) fail("An item in the basket is not in the shop");
        p = { name: C.mysteryName, price_pence: playPrice(code) };
      } else if (isBlocked(p, settings)) fail("An item in the basket is hidden");
      var price = salePrice(p.price_pence, settings);
      total += price * item.qty;
      return { barcode: code, name: p.name, qty: item.qty, price_pence: price, line_pence: price * item.qty };
    });
    var sale = { total_pence: total, method: body.method, change_pence: 0, tendered_pence: total, items: items, card: null };
    if (body.method === "card") {
      var card = cardByCode(candidates(body.card_barcode)[0]) || fail("That card is not in this shop");
      if (settings.card_limit) {
        if (card.balance_pence < total) fail("Not enough money on this card");
        card = setBalance(card.id, card.balance_pence - total);
      }
      sale.card = card;
    } else {
      var given = body.tendered_pence || 0;
      if (given < 0 || (settings.exact_cash && given < total)) fail("Not enough cash");
      if (given > 200000) fail("Cash amount is too large");
      sale.tendered_pence = given;
      sale.change_pence = Math.max(0, given - total);
    }
    return { sale: sale };
  }

  function listProducts() {
    var settings = getSettings();
    var products = getProducts();
    return {
      products: Object.keys(products).map(function (code) { return publicProduct(products[code], settings); })
        .sort(function (a, b) { return a.name.localeCompare(b.name); })
    };
  }

  function listQuick() {
    return { products: listProducts().products.filter(function (p) { return p.quick && !p.blocked; }) };
  }

  function addQuick(body) {
    var name = checkName(body.name);
    var price = checkPrice(body.price_pence);
    var last = Object.keys(getProducts()).filter(isQuickCode).reduce(function (max, c) { return Math.max(max, Number(c.slice(4, 12))); }, 0);
    var code = withCheck(C.quickPrefix + String(last + 1).padStart(8, "0"));
    var product = saveProduct(newProduct(code, { name: name, price_pence: price, source: "quick", quick: true }));
    return { product: publicProduct(product, getSettings()) };
  }

  /* Backup, in the same format as till/backup.py */

  function exportBackup() {
    var products = getProducts();
    return {
      backup: {
        format: C.backupFormat, version: C.backupVersion, settings: getSettings(),
        cards: getCards().map(function (c) { return { name: c.name, barcode: c.barcode, colour: c.colour, balance_pence: c.balance_pence }; }),
        products: Object.keys(products).map(function (code) { return Object.assign({ quick: false }, products[code]); })
      }
    };
  }

  function backupList(value, limit) {
    if (!Array.isArray(value) || value.length > limit || value.some(function (v) { return !v || typeof v !== "object"; })) fail("The backup file is damaged");
    return value;
  }

  function backupImage(value) {
    if (typeof value !== "string") return "";
    if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
    return value.length <= 2000 ? safeUrl(value) : "";
  }

  function importBackup(data) {
    if (!data || data.format !== C.backupFormat) fail("That is not a Kids Cash Register backup");
    if (data.version !== C.backupVersion) fail("That backup is from a newer version");
    if (!data.settings || typeof data.settings !== "object") fail("The backup file is damaged");
    var settings = Object.assign({}, C.defaults);
    Object.keys(C.defaults).forEach(function (key) {
      if (!(key in data.settings)) return;
      var value = data.settings[key];
      if (key === "shop_name") {
        value = clean(value);
        if (!value || value.length > 24) fail("Shop name must be 1 to 24 characters");
      } else if (key === "currency" ? C.currencies.indexOf(value) < 0 : typeof value !== "boolean") fail("The backup file is damaged");
      settings[key] = value;
    });
    var seen = {};
    var cards = backupList(data.cards, 500).map(function (c, i) {
      var name = clean(c.name);
      if (!name || name.length > 24 || typeof c.barcode !== "string" || !isCard(c.barcode) || C.cardColours.indexOf(c.colour) < 0 || seen[c.barcode]) fail("A card in the backup is not valid");
      seen[c.barcode] = true;
      return { id: i + 1, name: name, barcode: c.barcode, colour: c.colour, balance_pence: checkBalance(c.balance_pence) };
    });
    if (!cards.length) fail("The backup has no cards");
    var products = {};
    backupList(data.products, 10000).forEach(function (p) {
      if (typeof p.barcode !== "string" || !/^[0-9]{8,14}$/.test(p.barcode) || isCard(p.barcode) || products[p.barcode]) fail("An item in the backup is not valid");
      products[p.barcode] = {
        barcode: p.barcode, name: checkName(p.name), brand: clean(p.brand).slice(0, 60), image: backupImage(p.image),
        price_pence: checkPrice(p.price_pence), source: clean(p.source).slice(0, 30) || "shop",
        icon: C.icons.indexOf(p.icon) >= 0 ? p.icon : "bag",
        visibility: C.visibilities.indexOf(p.visibility) >= 0 ? p.visibility : "auto",
        use_icon: p.use_icon === true, unsuitable: p.unsuitable === true, quick: p.quick === true
      };
    });
    try {
      write("products", products);
    } catch (err) {
      fail("That backup is too big for this browser");
    }
    write("quick-seeded", true);
    write("cards", cards);
    write("settings", settings);
    return { settings: settings };
  }

  function route(method, path, body) {
    var key = method + " " + path;
    var m;
    switch (key) {
      case "GET /api/settings": return { settings: getSettings(), server_speech: false, can_exit: false };
      case "POST /api/settings": return updateSettings(body);
      case "POST /api/kiosk/exit": fail("Kiosk exit is not available");
      case "POST /api/scan": return scan(body);
      case "GET /api/products": return listProducts();
      case "POST /api/products": return addProduct(body);
      case "GET /api/quick-items": return listQuick();
      case "POST /api/quick-items": return addQuick(body);
      case "GET /api/backup": return exportBackup();
      case "POST /api/backup": return importBackup(body);
      case "GET /api/failed-scans": return listFailed();
      case "GET /api/cards": return listCards();
      case "POST /api/cards": return addCard(body);
      case "POST /api/checkout": return checkout(body);
    }
    if (method === "PATCH" && (m = path.match(/^\/api\/products\/([0-9]+)$/))) return editProduct(m[1], body);
    if (method === "POST" && (m = path.match(/^\/api\/products\/([0-9]+)\/image$/))) return uploadImage(m[1], body);
    if (method === "POST" && (m = path.match(/^\/api\/cards\/([0-9]+)\/name$/))) return { card: renameCard(Number(m[1]), body.name) };
    if (method === "POST" && (m = path.match(/^\/api\/cards\/([0-9]+)\/balance$/))) return { card: setBalance(Number(m[1]), body.balance_pence) };
    fail("Not found");
  }

  async function request(path, options) {
    options = options || {};
    try {
      var body = typeof options.body === "string" ? JSON.parse(options.body) : (options.body || {});
      var result = await route(options.method || "GET", path, body);
      return Object.assign({ ok: true }, result);
    } catch (err) {
      if (err instanceof UserError) return { ok: false, error: err.message };
      throw err;
    }
  }

  /* Camera scanning for browsers without a built-in reader, such as Safari */

  var detectorLoading = null;

  function loadDetector() {
    if (detectorLoading) return detectorLoading;
    var folder = "vendor/barcode-detector/";
    detectorLoading = new Promise(function (done, reject) {
      if (root.BarcodeDetectionAPI) { done(); return; }
      var script = root.document.createElement("script");
      script.src = folder + "barcode-detector.js";
      script.onload = done;
      script.onerror = function () { script.remove(); reject(new Error("Could not load the barcode reader")); };
      root.document.head.appendChild(script);
    }).then(function () {
      var lib = root.BarcodeDetectionAPI;
      return Promise.resolve(lib.prepareZXingModule({
        overrides: { locateFile: function (path, prefix) { return /\.wasm$/.test(path) ? folder + path : prefix + path; } },
        fireImmediately: true
      })).then(function () { return lib.BarcodeDetector; }, function (err) { lib.purgeZXingModule(); throw err; });
    }).catch(function (err) {
      detectorLoading = null;
      throw err;
    });
    return detectorLoading;
  }

  root.TillLocalApi = { request: request, printUrl: "print-cards.html", loadDetector: loadDetector, candidates: candidates, playPrice: playPrice, guessIcon: guessIcon, isUnsuitable: isUnsuitable };
})(typeof window !== "undefined" ? window : globalThis);
