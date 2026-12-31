(function () {
  "use strict";

  var REPEAT_SCAN_MS = 2500;
  var HOLD_MS = 900;
  var RECEIPT_MS = 6000;
  var ICON_NAMES = ["bag", "apple", "banana", "orange", "strawberry", "grapes", "carrot", "tomato", "broccoli", "bread", "milk", "cheese", "drink", "sweet", "biscuit", "cake", "pizza", "tin", "egg", "cereal", "soap", "toy", "book", "pet"];

  var LITTLE_ONES = {
    card_limit: false, exact_cash: false, picture_mode: true, speech: true, mystery_items: true,
    auto_close_receipt: true, ignore_repeat_scans: true, hold_to_remove: true, whole_prices: true
  };
  var BIG_KIDS = {
    card_limit: true, exact_cash: true, picture_mode: false, speech: false, mystery_items: false,
    auto_close_receipt: false, ignore_repeat_scans: false, hold_to_remove: false, whole_prices: false
  };
  var OPTIONS = [
    ["card_limit", "card", "Cards can run out of money", "Cards are declined when the balance is too low"],
    ["exact_cash", "coin", "Cash must cover the total", "Off: any amount of cash works"],
    ["whole_prices", "tag", "Whole-number prices", "Rounds prices and shows a few big coins"],
    ["picture_mode", "smile", "Picture mode", "Bigger icons and a picture basket"],
    ["speech", "sound", "Talking till", "Says item names and thank you"],
    ["quick_items", "grid", "Quick buttons", "Tap to add fruit, veg and other items without barcodes"],
    ["mystery_items", "gift", "Mystery items", "Unknown barcodes still go in the basket"],
    ["auto_close_receipt", "clock", "Close thank-you screen by itself", "The next scan also starts a new sale"],
    ["ignore_repeat_scans", "repeat", "Ignore quick repeat scans", "Stops one item being added twice by accident"],
    ["hold_to_remove", "hand", "Hold to remove items", "Stops accidental taps emptying the basket"],
    ["block_unsuitable", "shield", "Hide alcohol and tobacco", "Best guess only, so check items yourself"]
  ];

  var settings = Object.assign({ shop_name: "Kids Cash Register", currency: "£", block_unsuitable: true, quick_items: true }, LITTLE_ONES);
  var serverSpeech = false;
  var canExit = false;
  var basket = [];
  var mode = "shop";
  var cashPence = 0;
  var scanBuffer = "";
  var scanTimer = null;
  var holdTimer = null;
  var receiptTimer = null;
  var hosted = Boolean(window.TillLocalApi);
  var autoFullscreen = !hosted;
  var cameraStream = null;
  var cameraTimer = null;
  var cameraSession = 0;
  var nativeDetector = null;
  var paying = false;
  var lastScan = { code: "", at: 0 };
  var shopTab = "cards";
  var audioCtx = null;
  var speechAudio = null;
  var draft = { name: "", price: "", colour: "teal", barcode: "", item: null, cardId: 0 };

  function byId(id) { return document.getElementById(id); }
  function each(selector, fn) { Array.prototype.forEach.call(document.querySelectorAll(selector), fn); }
  function icon(name, cls) { return window.TillIcons.item(name, cls); }
  function glyph(name) { return window.TillIcons.ui(name); }

  var els = {
    status: byId("status-line"),
    card: byId("product-card"),
    brand: byId("product-brand"),
    name: byId("product-name"),
    price: byId("product-price"),
    photo: byId("product-photo"),
    image: byId("product-image"),
    icon: byId("product-icon"),
    list: byId("basket-list"),
    count: byId("basket-count"),
    total: byId("basket-total"),
    pay: byId("pay-btn"),
    quick: byId("quick-open"),
    clear: byId("clear-basket"),
    overlay: byId("overlay"),
    sheet: byId("overlay-sheet"),
    shopkeeper: byId("shopkeeper-open")
  };

  function money(pence) {
    if (settings.whole_prices && pence % 100 === 0) return settings.currency + (pence / 100);
    return settings.currency + (pence / 100).toFixed(2);
  }

  function basketTotal() {
    return basket.reduce(function (sum, item) { return sum + item.price_pence * item.qty; }, 0);
  }

  function basketLines() {
    return basket.map(function (item) { return { barcode: item.barcode, qty: item.qty }; });
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function button(id, glyphName, label, cls) {
    return "<button class='" + (cls || "ghost-btn") + "' id='" + id + "' type='button'>" + glyph(glyphName) + "<span>" + label + "</span></button>";
  }

  /* Sound and speech */

  function tone(freq, delay, length) {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
      var start = audioCtx.currentTime + delay;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.06, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + length);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + length);
    } catch (err) {
      /* Sound is optional on the till. */
    }
  }

  function beep(ok) { tone(ok ? 880 : 220, 0, 0.15); }
  function chime() { [660, 880, 1100, 1320].forEach(function (f, i) { tone(f, i * 0.11, 0.25); }); }

  function browserVoice() {
    if (!window.speechSynthesis) return null;
    var voices = window.speechSynthesis.getVoices();
    var lang = settings.currency === "$" ? "en-US" : "en-GB";
    return voices.filter(function (v) { return v.lang.replace("_", "-") === lang; })[0] ||
      voices.filter(function (v) { return v.lang.indexOf("en") === 0; })[0] || null;
  }

  function speak(text) {
    if (!settings.speech || !text) return;
    var voice = browserVoice();
    if (voice) {
      var utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.pitch = 1.15;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    } else if (serverSpeech) {
      if (speechAudio) speechAudio.pause();
      speechAudio = new Audio("/api/speech?text=" + encodeURIComponent(text.slice(0, 120)));
      speechAudio.play().catch(function () { /* Browsers may block sound before the first tap. */ });
    }
  }

  function spokenName(name) {
    return name.split(/\s[-–|(]\s?|\(/)[0].trim() || name;
  }

  /* Pictures */

  function photoSources(product) {
    if (product.use_icon) return [];
    var sources = [];
    if (product.image) sources.push(product.image);
    if (product.image_url && product.image_url !== product.image) sources.push(product.image_url);
    return sources;
  }

  function thumb(product) {
    var src = photoSources(product)[0];
    var fallback = icon(product.icon || "bag");
    if (!src) return "<span class='thumb'>" + fallback + "</span>";
    return "<span class='thumb has-photo' data-icon='" + escapeHtml(product.icon || "bag") + "'><img src='" + escapeHtml(src) + "' alt='' loading='lazy'></span>";
  }

  document.addEventListener("error", function (event) {
    var img = event.target;
    var holder = img && img.parentNode;
    if (img.tagName === "IMG" && holder && holder.classList.contains("thumb")) {
      holder.classList.remove("has-photo");
      holder.innerHTML = icon(holder.getAttribute("data-icon"));
    }
  }, true);

  function setStatus(text) {
    els.status.textContent = text;
  }

  function showPhoto(product, fallback) {
    var sources = photoSources(product);
    var index = 0;
    els.icon.innerHTML = icon(fallback);
    els.photo.classList.add("empty");
    els.image.onload = null;
    els.image.onerror = null;
    if (!sources.length) {
      els.image.removeAttribute("src");
      els.image.alt = "";
      return;
    }
    els.image.alt = product.name;
    els.image.onload = function () { els.photo.classList.remove("empty"); };
    els.image.onerror = function () {
      index += 1;
      if (index < sources.length) els.image.src = sources[index];
    };
    els.image.src = sources[index];
  }

  function pop() {
    els.card.classList.remove("pop");
    void els.card.offsetWidth;
    els.card.classList.add("pop");
  }

  function showProduct(product) {
    els.brand.textContent = product.mystery ? "Surprise!" : (product.brand || "Scanned");
    els.name.textContent = product.name;
    els.price.textContent = money(product.price_pence);
    showPhoto(product, product.icon || "bag");
    pop();
  }

  function showIdle(title, detail, fallback) {
    els.brand.textContent = detail || "Ready";
    els.name.textContent = title;
    els.price.textContent = "";
    showPhoto({}, fallback || "scan");
  }

  function showReady() { showIdle("Scan the barcode", "Ready", "scan"); }

  /* Press and hold */

  function bindHold(el, onDone, onTap) {
    var timer = null;
    var held = false;
    function cancel() {
      clearTimeout(timer);
      timer = null;
      el.classList.remove("holding");
    }
    el.addEventListener("contextmenu", function (event) { event.preventDefault(); });
    el.addEventListener("pointerdown", function () {
      held = false;
      if (!settings.hold_to_remove) return;
      el.classList.add("holding");
      timer = setTimeout(function () {
        held = true;
        cancel();
        onDone();
      }, HOLD_MS);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (name) { el.addEventListener(name, cancel); });
    el.addEventListener("click", function (event) {
      if (held) { held = false; return; }
      // A click with no pointer detail comes from a keyboard or switch.
      if (!settings.hold_to_remove || event.detail === 0) onDone();
      else onTap();
    });
  }

  /* Basket */

  function removeOne(item) {
    item.qty -= 1;
    if (item.qty < 1) basket.splice(basket.indexOf(item), 1);
    renderBasket();
    setStatus("Removed " + item.name);
    if (!basket.length) showReady();
  }

  function clearBasket() {
    basket = [];
    renderBasket();
    showReady();
    setStatus("Scan an item");
  }

  function renderBasket() {
    els.list.textContent = "";
    var count = 0;
    (settings.picture_mode ? basket.slice().reverse() : basket).forEach(function (item) {
      count += item.qty;
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "basket-item hold-btn";
      btn.setAttribute("aria-label", item.name + ", " + item.qty + ", " + money(item.price_pence * item.qty) + ". Remove one");
      btn.innerHTML = thumb(item) +
        "<span class='item-name'>" + escapeHtml(item.name) + "</span>" +
        "<span class='qty" + (item.qty > 1 ? " many" : "") + "'>x" + item.qty + "</span>" +
        "<span class='item-price'>" + money(item.price_pence * item.qty) + "</span>";
      bindHold(btn, function () { removeOne(item); }, function () {
        showProduct(item);
        speak(spokenName(item.name));
        setStatus("Hold to remove " + item.name);
      });
      li.appendChild(btn);
      els.list.appendChild(li);
    });
    if (!basket.length) {
      els.list.innerHTML = "<li class='basket-empty'>" + icon("basket") + "<span>Your basket is empty</span></li>";
    }
    els.count.textContent = count;
    els.total.textContent = money(basketTotal());
    els.pay.disabled = basket.length === 0;
    els.clear.disabled = basket.length === 0;
  }

  function addProduct(product) {
    var existing = basket.find(function (item) { return item.barcode === product.barcode; });
    if (existing) {
      existing.qty = Math.min(99, existing.qty + 1);
      basket.splice(basket.indexOf(existing), 1);
      basket.push(existing);
    } else {
      basket.push(Object.assign({}, product, { qty: 1 }));
    }
    showProduct(product);
    renderBasket();
    els.list.scrollTop = settings.picture_mode ? 0 : els.list.scrollHeight;
    setStatus("Added " + product.name);
    beep(true);
    speak(product.mystery ? "Ooh, a mystery item!" : spokenName(product.name));
  }

  function openQuick() {
    mode = "quick";
    openSheet(
      "<div class='sheet-head'><h2 id='overlay-title'>Pick something</h2><p class='total' id='quick-total'>" + money(basketTotal()) + "</p></div>" +
      ERROR_LINE +
      "<div class='quick-grid' id='quick-grid'><p class='muted'>Loading…</p></div>" +
      "<div class='row-actions'>" + button("quick-done", "check", "Done", "pay-btn go") + "</div>",
      "quick"
    );
    byId("quick-done").onclick = closeOverlay;
    api("/api/quick-items").then(function (data) {
      var grid = byId("quick-grid");
      if (mode !== "quick" || !grid) return;
      if (!data.ok) { grid.textContent = ""; offline(); return; }
      var items = data.products || [];
      grid.innerHTML = items.length ? "" : "<p class='big-note'>Nothing here yet. A grown-up can add items in Shopkeeper.</p>";
      items.forEach(function (item) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quick-item";
        btn.innerHTML = thumb(item) + "<span class='item-name'>" + escapeHtml(item.name) + "</span><span class='item-price'>" + money(item.price_pence) + "</span><span class='quick-qty'></span>";
        var badge = btn.querySelector(".quick-qty");
        function showQty() {
          var line = basket.find(function (b) { return b.barcode === item.barcode; });
          badge.textContent = line ? line.qty : "";
          btn.setAttribute("aria-label", "Add " + item.name + ", " + money(item.price_pence) + (line ? ", " + line.qty + " in basket" : ""));
        }
        showQty();
        btn.onclick = function () {
          addProduct(item);
          showQty();
          byId("quick-total").textContent = money(basketTotal());
        };
        grid.appendChild(btn);
      });
    }).catch(function () {
      if (mode !== "quick") return;
      byId("quick-grid").textContent = "";
      offline();
    });
  }

  /* Overlays */

  function stopCamera() {
    clearTimeout(cameraTimer);
    if (cameraStream) cameraStream.getTracks().forEach(function (track) { track.stop(); });
    cameraStream = null;
  }

  function closeOverlay() {
    clearTimeout(receiptTimer);
    stopCamera();
    mode = "shop";
    document.body.classList.remove("overlay-open");
    els.overlay.classList.add("hidden");
    els.sheet.textContent = "";
    setStatus(basket.length ? "Scan another item" : "Scan an item");
  }

  function openSheet(html, cls) {
    els.sheet.className = "sheet" + (cls ? " " + cls : "");
    els.sheet.innerHTML = html;
    els.sheet.scrollTop = 0;
    els.overlay.classList.remove("hidden");
    document.body.classList.add("overlay-open");
  }

  function showError(message) {
    setStatus(message);
    var note = byId("sheet-error") || byId("pay-note");
    if (note) {
      note.textContent = message;
      note.classList.remove("ok-note");
      note.classList.add("bad-note");
    }
  }

  function api(path, options) {
    if (hosted) return window.TillLocalApi.request(path, options);
    return fetch(path, options).then(function (response) {
      return response.json().then(function (data) {
        data.httpOk = response.ok;
        return data;
      });
    });
  }

  function send(path, body, method) {
    return api(path, {
      method: method || "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  }

  function offline() { showError("Could not reach the till. Try again."); }

  /* Paying */

  function checkout(body) {
    if (paying) return;
    paying = true;
    body.items = basketLines();
    send("/api/checkout", body).then(function (data) {
      paying = false;
      if (!data.ok) {
        beep(false);
        showError(data.error || "Could not pay");
        speak("Oh no. " + (data.error || "Could not pay"));
        return;
      }
      var bought = basket;
      basket = [];
      renderBasket();
      chime();
      showReceipt(data.sale, bought);
    }).catch(function () {
      paying = false;
      beep(false);
      offline();
    });
  }

  function finishSale() {
    showReady();
    closeOverlay();
  }

  function receiptNote(sale) {
    if (sale.method === "card") {
      return "Paid by " + escapeHtml(sale.card.name) + "." + (settings.card_limit ? " Card left " + money(sale.card.balance_pence) : "");
    }
    if (!settings.exact_cash && sale.tendered_pence < sale.total_pence) return "Paid with cash.";
    return "Cash " + money(sale.tendered_pence) + ". Change " + money(sale.change_pence) + ".";
  }

  function showReceipt(sale, bought) {
    mode = "receipt";
    var lines = sale.items.map(function (item, i) {
      return "<li>" + thumb(bought[i] || {}) + "<span class='item-name'>" + escapeHtml(item.name) + "</span><span class='qty'>x" + item.qty + "</span><span>" + money(item.line_pence) + "</span></li>";
    }).join("");
    var confetti = "";
    for (var i = 0; i < 14; i++) confetti += "<i style='left:" + (i * 7 + 3) + "%;animation-delay:" + ((i % 5) * 0.15) + "s'></i>";
    openSheet(
      "<div class='confetti' aria-hidden='true'>" + confetti + "</div>" +
      "<div class='receipt-head'>" + icon("star", "hero-icon bounce") +
      "<div><h2 id='overlay-title'>Thank you!</h2><p class='total'>" + money(sale.total_pence) + "</p>" +
      "<p class='big-note ok-note'>" + receiptNote(sale) + "</p></div></div>" +
      "<ul class='receipt-list'>" + lines + "</ul>" +
      "<div class='row-actions'>" + button("new-sale", "next", "New sale", "pay-btn") + "</div>",
      "receipt"
    );
    byId("new-sale").onclick = finishSale;
    speak("Thank you!");
    if (settings.auto_close_receipt) receiptTimer = setTimeout(finishSale, RECEIPT_MS);
  }

  function startPay() {
    if (!basket.length) return;
    mode = "pay";
    openSheet(
      "<div class='sheet-head'><h2 id='overlay-title'>How to pay?</h2><p class='total'>" + money(basketTotal()) + "</p></div>" +
      "<div class='pay-choices'>" +
      "<button class='choice-btn card' id='pay-card' type='button'>" + icon("card") + "<span>Card</span></button>" +
      "<button class='choice-btn cash' id='pay-cash' type='button'>" + icon("coins") + "<span>Cash</span></button>" +
      "</div>" +
      "<div class='row-actions'>" + button("pay-back", "back", "Back") + "</div>"
    );
    byId("pay-card").onclick = waitForCard;
    byId("pay-cash").onclick = startCash;
    byId("pay-back").onclick = closeOverlay;
    speak("Card or cash?");
  }

  function manualForm(prefix, placeholder, label) {
    return "<form class='manual-scan' id='" + prefix + "-manual-scan'>" +
      "<label class='sr-only' for='" + prefix + "-barcode-entry'>Barcode</label>" +
      "<input id='" + prefix + "-barcode-entry' name='barcode' inputmode='numeric' autocomplete='off' placeholder='" + placeholder + "'>" +
      "<button class='pay-btn manual-add-btn' type='submit'>" + label + "</button></form>";
  }

  function bindManualForm(formId, fieldId) {
    byId(formId).addEventListener("submit", function (event) {
      event.preventDefault();
      var field = byId(fieldId);
      var code = field.value.trim();
      field.value = "";
      if (code) handleScan(code, true);
    });
  }

  function waitForCard() {
    mode = "card";
    openSheet(
      "<div class='sheet-head'><h2 id='overlay-title'>Scan your card</h2><p class='total'>" + money(basketTotal()) + "</p></div>" +
      "<div class='centre'>" + icon("card", "hero-icon bounce") +
      "<p class='big-note' id='pay-note'>Hold the card barcode under the scanner.</p></div>" +
      manualForm("card", "Type card barcode", "Use") +
      "<div class='mobile-card-picker' id='mobile-card-picker'></div>" +
      "<div class='row-actions'>" + button("pay-back", "back", "Back") + "</div>"
    );
    byId("pay-back").onclick = startPay;
    bindManualForm("card-manual-scan", "card-barcode-entry");
    api("/api/cards").then(function (data) {
      if (mode !== "card") return;
      var picker = byId("mobile-card-picker");
      if (!picker || !data.cards || !data.cards.length) return;
      picker.innerHTML = "<p class='eyebrow'>Or tap a card to test</p><div class='mobile-card-grid' id='mobile-card-grid'></div>";
      var grid = byId("mobile-card-grid");
      data.cards.forEach(function (card) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mobile-card-btn " + card.colour;
        btn.innerHTML = escapeHtml(card.name) + (settings.card_limit ? "<span>" + money(card.balance_pence) + "</span>" : "");
        btn.onclick = function () { handleScan(card.barcode, true); };
        grid.appendChild(btn);
      });
    }).catch(offline);
    setStatus("Waiting for a card");
    speak("Scan your card");
  }

  function startCash() {
    mode = "cash";
    cashPence = 0;
    var coins = settings.whole_prices ? [100, 200, 500, 1000] : [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
    var buttons = coins.map(function (coin) {
      var kind = coin >= 500 ? " note n" + coin : (coin >= 100 ? " gold" : (coin <= 2 ? " copper" : ""));
      return "<button class='coin-btn" + kind + "' data-coin='" + coin + "' type='button'>" + money(coin) + "</button>";
    }).join("");
    openSheet(
      "<div class='sheet-head'><h2 id='overlay-title'>Cash</h2><p class='total'>" + money(basketTotal()) + "</p></div>" +
      "<p class='big-note' id='cash-given'></p>" +
      "<p class='big-note' id='pay-note' aria-live='polite'></p>" +
      "<div class='coin-grid" + (settings.whole_prices ? " big" : "") + "'>" + buttons + "</div>" +
      "<div class='row-actions'>" + button("pay-back", "back", "Back") + button("cash-clear", "close", "Clear") +
      button("cash-done", "check", "Done", "pay-btn go") + "</div>"
    );
    each("[data-coin]", function (btn) {
      btn.onclick = function () {
        cashPence = Math.min(200000, cashPence + Number(btn.getAttribute("data-coin")));
        tone(1200, 0, 0.1);
        updateCash();
      };
    });
    byId("cash-clear").onclick = function () { cashPence = 0; updateCash(); };
    byId("pay-back").onclick = startPay;
    byId("cash-done").onclick = function () { checkout({ method: "cash", tendered_pence: cashPence }); };
    updateCash();
    speak("Add some coins");
  }

  function updateCash() {
    var total = basketTotal();
    var note = byId("pay-note");
    byId("cash-given").textContent = "Given " + money(cashPence);
    note.className = "big-note" + (cashPence >= total ? " ok-note" : "");
    if (cashPence >= total) note.textContent = cashPence === total ? "Just right!" : "Change " + money(cashPence - total);
    else note.textContent = cashPence && !settings.exact_cash ? "Add more or press Done" : "Add coins or notes";
    byId("cash-done").disabled = !settings.exact_cash && cashPence === 0;
  }

  /* On-screen keyboard */

  function keyboardHtml(kind) {
    var isNum = kind === "number";
    var rows = isNum ? ["123", "456", "789", ".0<"] : ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM", " -'<"];
    return "<div class='keyboard" + (isNum ? " numpad" : "") + "'>" + rows.join("").split("").map(function (key) {
      var label = key === "<" ? "⌫" : key;
      var aria = key === "<" ? " aria-label='Delete'" : (key === " " ? " aria-label='Space'" : "");
      var wide = !isNum && (key === "<" || key === " ") ? " wide" : "";
      return "<button class='key-btn" + wide + "' data-key=\"" + key + "\"" + aria + " type='button'>" + label + "</button>";
    }).join("") + "<button class='key-btn " + (isNum ? "ok-key" : "wide") + "' data-key='OK' type='button'>OK</button></div>";
  }

  function bindField(id, field, max, numeric, onDone) {
    var input = byId(id);
    function clean(value) { return (numeric ? value.replace(/[^0-9.]/g, "") : value).slice(0, max); }
    input.addEventListener("input", function () {
      draft[field] = clean(input.value);
      if (input.value !== draft[field]) input.value = draft[field];
    });
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") { event.preventDefault(); onDone(); }
    });
    each("[data-key]", function (btn) {
      btn.onclick = function () {
        var key = btn.getAttribute("data-key");
        if (key === "OK") { onDone(); return; }
        draft[field] = key === "<" ? draft[field].slice(0, -1) : clean(draft[field] + key);
        input.value = draft[field];
      };
    });
  }

  var ERROR_LINE = "<p class='sheet-error' id='sheet-error' role='alert'></p>";

  /* Full screen */

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function fullscreenSupported() {
    var root = document.documentElement;
    if (document.fullscreenEnabled === false && !document.webkitFullscreenEnabled) return false;
    return Boolean(root.requestFullscreen || root.webkitRequestFullscreen);
  }

  function enterFullscreen() {
    if (!fullscreenSupported() || fullscreenElement()) return;
    var root = document.documentElement;
    try {
      var res = root.requestFullscreen ? root.requestFullscreen() : root.webkitRequestFullscreen();
      if (res && typeof res.catch === "function") res.catch(function () {});
    } catch (err) {
      /* Fullscreen may need a tap or key press first. */
    }
  }

  function exitFullscreen() {
    if (!fullscreenElement()) return;
    try {
      var res = document.exitFullscreen
        ? document.exitFullscreen()
        : (document.webkitExitFullscreen && document.webkitExitFullscreen());
      if (res && typeof res.catch === "function") res.catch(function () {});
    } catch (err) {
      /* Ignore fullscreen exit errors. */
    }
  }

  function inAdmin() { return ["shopkeeper", "new-card", "rename-card", "add-item", "edit-item", "edit-name", "edit-price", "welcome", "restore"].indexOf(mode) >= 0; }

  function maybeAutoFullscreen() {
    if (!autoFullscreen || inAdmin() || fullscreenElement()) return;
    enterFullscreen();
  }

  function syncFullscreenButton() {
    var btn = byId("toggle-fullscreen");
    if (btn) btn.querySelector("span").textContent = fullscreenElement() ? "Exit full screen" : "Full screen";
  }

  /* Shopkeeper */

  function tab(id, glyphName, label) {
    return "<button class='ghost-btn" + (shopTab === id ? " active" : "") + "' data-tab='" + id + "' type='button' aria-pressed='" + (shopTab === id) + "'>" + glyph(glyphName) + "<span>" + label + "</span></button>";
  }

  function openShopkeeper(which) {
    clearTimeout(receiptTimer);
    mode = "shopkeeper";
    if (typeof which === "string") shopTab = which;
    var actions = "";
    if (shopTab === "cards") actions = button("print-cards", "print", "Print cards") + button("new-card", "plus", "New card");
    if (shopTab === "items") actions = button("tab-add", "plus", "Add item");
    if (shopTab === "settings") {
      if (canExit) actions = button("close-kiosk", "close", "Close to desktop");
      else if (fullscreenSupported()) actions = button("toggle-fullscreen", "expand", fullscreenElement() ? "Exit full screen" : "Full screen");
    }
    openSheet(
      "<h2 id='overlay-title'>Shopkeeper</h2>" +
      "<div class='tabs'>" + tab("cards", "card", "Cards") + tab("items", "items", "Items") + tab("settings", "settings", "Settings") + "</div>" +
      ERROR_LINE +
      "<div class='shop-list' id='shop-list'><p class='muted'>Loading…</p></div>" +
      "<div class='row-actions'>" + actions + button("shop-done", "check", "Done", "pay-btn") + "</div>",
      "admin"
    );
    each("[data-tab]", function (btn) {
      btn.onclick = function () { openShopkeeper(btn.getAttribute("data-tab")); };
    });
    byId("shop-done").onclick = function () { refreshBasket(); closeOverlay(); };
    if (byId("print-cards")) byId("print-cards").onclick = function () { window.open(hosted ? window.TillLocalApi.printUrl : "/print/cards", "_blank"); };
    if (byId("new-card")) byId("new-card").onclick = startNewCard;
    if (byId("tab-add")) byId("tab-add").onclick = startAddItem;
    var closeKiosk = byId("close-kiosk");
    if (closeKiosk) {
      closeKiosk.onclick = function () {
        closeKiosk.disabled = true;
        send("/api/kiosk/exit", {}).then(function (data) {
          if (!data.ok) {
            closeKiosk.disabled = false;
            showError(data.error || "Could not close the till");
          }
        }).catch(function () {
          closeKiosk.disabled = false;
          offline();
        });
      };
    }
    var toggleFs = byId("toggle-fullscreen");
    if (toggleFs) {
      toggleFs.onclick = function () {
        autoFullscreen = !fullscreenElement();
        if (autoFullscreen) enterFullscreen(); else exitFullscreen();
        syncFullscreenButton();
      };
    }
    if (shopTab === "cards") loadCards();
    else if (shopTab === "items") loadItems();
    else renderSettings();
  }

  function currentList(which) {
    return mode === "shopkeeper" && shopTab === which ? byId("shop-list") : null;
  }

  function loadCards() {
    api("/api/cards").then(function (data) {
      var list = currentList("cards");
      if (!list) return;
      list.innerHTML = settings.card_limit ? "" : "<p class='muted'>Cards never run out at the moment. Change this in Settings.</p>";
      (data.cards || []).forEach(function (card) {
        var row = document.createElement("div");
        row.className = "shop-item";
        row.innerHTML = "<div class='mini-card " + card.colour + "'><strong>" + escapeHtml(card.name) + "</strong><div>" + money(card.balance_pence) + "</div></div>" +
          "<div class='card-actions'>" +
          "<button class='small-btn' data-rename type='button' aria-label='Rename " + escapeHtml(card.name) + "'>" + glyph("edit") + "<span>Rename</span></button>" +
          "<button class='small-btn' data-topup type='button'>" + glyph("plus") + "<span>Top up " + settings.currency + "20</span></button></div>";
        row.querySelector("[data-rename]").onclick = function () { startRenameCard(card); };
        row.querySelector("[data-topup]").onclick = function () {
          send("/api/cards/" + card.id + "/balance", { balance_pence: Math.min(99999, card.balance_pence + 2000) }).then(loadCards).catch(offline);
        };
        list.appendChild(row);
      });
    }).catch(offline);
  }

  function startNewCard() {
    mode = "new-card";
    draft.name = "";
    draft.colour = "teal";
    renderNewCard();
  }

  function renderNewCard() {
    openSheet(
      "<h2 id='overlay-title'>New card</h2>" +
      "<label class='eyebrow' for='card-name'>Name</label>" +
      "<input class='form-value form-input' id='card-name' type='text' maxlength='24' autocomplete='off' placeholder='Card name' value='" + escapeHtml(draft.name) + "'>" +
      "<div class='colour-row'>" +
      ["teal", "coral", "gold", "purple"].map(function (colour) {
        var on = draft.colour === colour;
        return "<button class='swatch " + colour + (on ? " selected" : "") + "' data-colour='" + colour + "' type='button' aria-label='" + colour + "' aria-pressed='" + on + "'>" + (on ? glyph("check") : "") + "</button>";
      }).join("") + "</div>" +
      keyboardHtml("text") + ERROR_LINE +
      "<div class='row-actions'>" + button("card-cancel", "close", "Cancel") + "</div>",
      "admin"
    );
    function submitNewCard() {
      send("/api/cards", { name: draft.name, colour: draft.colour, balance_pence: 2000 }).then(function (data) {
        if (!data.ok) { showError(data.error || "Could not make the card"); return; }
        openShopkeeper("cards");
      }).catch(offline);
    }
    each("[data-colour]", function (btn) {
      btn.onclick = function () {
        draft.colour = btn.getAttribute("data-colour");
        renderNewCard();
      };
    });
    byId("card-cancel").onclick = function () { openShopkeeper("cards"); };
    bindField("card-name", "name", 24, false, submitNewCard);
  }

  function startRenameCard(card) {
    mode = "rename-card";
    draft.cardId = card.id;
    draft.name = card.name;
    renderRenameCard();
  }

  function renderRenameCard() {
    mode = "rename-card";
    openSheet(
      "<h2 id='overlay-title'>Rename card</h2>" +
      "<label class='eyebrow' for='card-name'>Name</label>" +
      "<input class='form-value form-input' id='card-name' type='text' maxlength='24' autocomplete='off' placeholder='Card name' value='" + escapeHtml(draft.name) + "'>" +
      keyboardHtml("text") + ERROR_LINE +
      "<div class='row-actions'>" + button("card-cancel", "close", "Cancel") + button("card-save", "check", "Save", "pay-btn") + "</div>",
      "admin"
    );
    function submitRename() {
      send("/api/cards/" + draft.cardId + "/name", { name: draft.name }).then(function (data) {
        if (!data.ok) { showError(data.error || "Could not rename the card"); return; }
        openShopkeeper("cards");
      }).catch(offline);
    }
    byId("card-cancel").onclick = function () { openShopkeeper("cards"); };
    byId("card-save").onclick = submitRename;
    bindField("card-name", "name", 24, false, submitRename);
  }

  /* Items */

  function itemRow(product, note) {
    return "<button class='shop-item item-row" + (product.blocked ? " is-hidden" : "") + "' type='button'>" + thumb(product) +
      "<span class='row-text'><strong>" + escapeHtml(product.name) + "</strong><small>" + note + "</small></span>" +
      glyph(product.blocked ? "eyeoff" : "edit") + "</button>";
  }

  function loadItems() {
    Promise.all([api("/api/products"), api("/api/failed-scans")]).then(function (results) {
      var list = currentList("items");
      if (!list) return;
      var products = results[0].products || [];
      var missing = (results[1].failed_scans || []).filter(function (f) { return !f.product_name && f.reason !== "invalid"; });
      list.textContent = "";
      function add(product, note, onClick) {
        list.insertAdjacentHTML("beforeend", itemRow(product, note));
        list.lastElementChild.onclick = onClick;
      }
      if (missing.length) {
        list.insertAdjacentHTML("beforeend", "<p class='muted'>Not found online. Tap one to name it.</p>");
        missing.slice(0, 20).forEach(function (f) {
          add({ name: f.barcode, icon: "mystery" }, "Scanned " + f.attempts + (f.attempts === 1 ? " time" : " times"), function () { newItem(f.barcode); });
        });
        if (products.length) list.insertAdjacentHTML("beforeend", "<p class='muted'>In your shop</p>");
      }
      products.forEach(function (product) {
        var note = money(product.price_pence) + (product.quick ? " · Quick button" : "") + (product.blocked ? " · Hidden" : "");
        add(product, note, function () { editItem(product); });
      });
      if (!list.children.length) list.innerHTML = "<p class='muted'>No items yet. Scan something to add it.</p>";
    }).catch(offline);
  }

  function startAddItem() {
    mode = "add-item";
    openSheet(
      "<h2 id='overlay-title'>Add or edit an item</h2>" +
      "<div class='centre'>" + icon("scan", "hero-icon") +
      "<p class='big-note'>Scan a barcode, or type it below.</p></div>" +
      manualForm("add", "Type a barcode", "Next") + ERROR_LINE +
      "<div class='row-actions'>" + button("add-cancel", "back", "Back") + button("add-quick", "grid", "No barcode? Add a quick button") + "</div>",
      "admin"
    );
    byId("add-cancel").onclick = function () { openShopkeeper("items"); };
    byId("add-quick").onclick = function () { newItem(""); };
    bindManualForm("add-manual-scan", "add-barcode-entry");
    setStatus("Scan the item to add");
  }

  function newItem(barcode) {
    draft.item = null;
    draft.barcode = barcode;
    draft.name = "";
    draft.price = "";
    renderName();
  }

  function editItem(product) {
    draft.item = product;
    draft.barcode = product.barcode;
    renderEditor();
  }

  function saveEdit(changes) {
    return send("/api/products/" + draft.barcode, changes, "PATCH").then(function (data) {
      if (!data.ok) { showError(data.error || "Could not save the item"); return; }
      editItem(data.product);
    }).catch(offline);
  }

  function renderEditor() {
    mode = "edit-item";
    var item = draft.item;
    var hasPhoto = Boolean(item.image || item.image_url);
    var showingPhoto = hasPhoto && !item.use_icon;
    var priceNote = item.price_pence !== item.stored_price_pence ? " (saved as " + settings.currency + (item.stored_price_pence / 100).toFixed(2) + ")" : "";
    openSheet(
      "<div class='editor-head'>" + thumb(item) +
      "<div class='row-text'><h2 id='overlay-title'>" + escapeHtml(item.name) + "</h2><small>" + money(item.price_pence) + priceNote + " · " + escapeHtml(item.barcode) + "</small></div></div>" +
      "<div class='editor-actions'>" + button("edit-name", "edit", "Name", "small-btn") + button("edit-price", "tag", "Price", "small-btn") +
      button("edit-hide", item.blocked ? "eye" : "eyeoff", item.blocked ? "Show in shop" : "Hide from shop", "small-btn") +
      "<button class='small-btn" + (item.quick ? " active" : "") + "' id='edit-quick' type='button' aria-pressed='" + Boolean(item.quick) + "'>" + glyph(item.quick ? "check" : "grid") + "<span>Quick button</span></button></div>" +
      (item.unsuitable ? "<p class='muted'>This looks like alcohol or tobacco.</p>" : "") +
      ERROR_LINE +
      "<p class='eyebrow'>Picture</p>" +
      "<div class='icon-grid'>" +
      (hasPhoto ? "<button class='icon-pick" + (showingPhoto ? " selected" : "") + "' id='pick-photo' type='button' aria-label='Photo' aria-pressed='" + showingPhoto + "'>" + thumb(Object.assign({}, item, { use_icon: false })) + "</button>" : "") +
      ICON_NAMES.map(function (name) {
        var on = !showingPhoto && item.icon === name;
        return "<button class='icon-pick" + (on ? " selected" : "") + "' data-pick='" + name + "' type='button' aria-label='" + name + "' aria-pressed='" + on + "'>" + icon(name) + "</button>";
      }).join("") + "</div>" +
      "<form class='upload-row' id='image-form'>" +
      "<label class='small-btn file-btn'>" + glyph("image") + "<span>Upload</span><input class='sr-only' id='image-file' type='file' accept='image/*'></label>" +
      "<label class='sr-only' for='image-url'>Picture link</label>" +
      "<input id='image-url' type='url' autocomplete='off' placeholder='Or paste a picture link'>" +
      "<button class='small-btn' type='submit'>Use link</button></form>" +
      "<div class='row-actions'>" + button("edit-done", "check", "Done", "pay-btn") + "</div>",
      "admin"
    );
    byId("edit-name").onclick = function () { draft.name = item.name; renderName(); };
    byId("edit-price").onclick = function () { draft.price = (item.stored_price_pence / 100).toFixed(2); renderPrice(); };
    byId("edit-hide").onclick = function () { saveEdit({ visibility: item.blocked ? "show" : "hide" }); };
    byId("edit-quick").onclick = function () { saveEdit({ quick: !item.quick }); };
    byId("edit-done").onclick = function () { openShopkeeper("items"); };
    if (hasPhoto) byId("pick-photo").onclick = function () { saveEdit({ use_icon: false }); };
    each("[data-pick]", function (btn) {
      btn.onclick = function () { saveEdit({ icon: btn.getAttribute("data-pick"), use_icon: hasPhoto }); };
    });
    byId("image-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var url = byId("image-url").value.trim();
      if (!url) return;
      byId("sheet-error").className = "sheet-error";
      byId("sheet-error").textContent = "Getting the picture…";
      saveEdit({ image_url: url });
    });
    byId("image-file").onchange = function (event) {
      var file = event.target.files[0];
      if (file) uploadImage(file);
    };
  }

  function shrinkImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, (hosted ? 320 : 600) / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) { if (blob) resolve(blob); else reject(new Error("encode")); }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
      img.src = url;
    });
  }

  function uploadImage(file) {
    shrinkImage(file).then(function (blob) {
      return api("/api/products/" + draft.barcode + "/image", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob });
    }).then(function (data) {
      if (!data.ok) { showError(data.error || "Could not save the picture"); return; }
      editItem(data.product);
    }).catch(function () { showError("Could not use that picture"); });
  }

  function renderName() {
    mode = "edit-name";
    openSheet(
      "<h2 id='overlay-title'>Name this item</h2>" +
      "<label class='eyebrow' for='add-name'>" + (draft.barcode ? "Item name for " + escapeHtml(draft.barcode) : "Quick button name") + "</label>" +
      "<input class='form-value form-input' id='add-name' type='text' maxlength='80' autocomplete='off' placeholder='Item name' value='" + escapeHtml(draft.name) + "'>" +
      keyboardHtml("text") + ERROR_LINE +
      "<div class='row-actions'>" + button("add-cancel", "back", "Back") + "</div>",
      "admin"
    );
    byId("add-cancel").onclick = draft.item ? renderEditor : function () { openShopkeeper("items"); };
    bindField("add-name", "name", 80, false, function () {
      if (!draft.name.trim()) { showError("Enter a name"); return; }
      if (draft.item) saveEdit({ name: draft.name }); else renderPrice();
    });
  }

  function renderPrice() {
    mode = "edit-price";
    openSheet(
      "<h2 id='overlay-title'>Price in " + settings.currency + "</h2>" +
      "<label class='sr-only' for='add-price'>Price</label>" +
      "<input class='form-value form-input' id='add-price' type='text' inputmode='decimal' maxlength='6' autocomplete='off' placeholder='0.00' value='" + escapeHtml(draft.price) + "'>" +
      keyboardHtml("number") + ERROR_LINE +
      "<div class='row-actions'>" + button("add-cancel", "back", "Back") + "</div>",
      "admin"
    );
    byId("add-cancel").onclick = draft.item ? renderEditor : renderName;
    bindField("add-price", "price", 6, true, function () {
      var pence = Math.round(Number(draft.price) * 100);
      if (!pence || pence <= 0) { showError("Enter a price"); return; }
      if (draft.item) { saveEdit({ price_pence: pence }); return; }
      send(draft.barcode ? "/api/products" : "/api/quick-items", { barcode: draft.barcode, name: draft.name, price_pence: pence }).then(function (data) {
        if (!data.ok) { showError(data.error || "Could not save the item"); return; }
        editItem(data.product);
      }).catch(offline);
    });
  }

  /* Settings */

  function applySettings(next) {
    settings = next;
    if (!hosted) document.title = settings.shop_name;
    byId("brand-name").textContent = settings.shop_name;
    els.shopkeeper.setAttribute("aria-label", settings.shop_name + ". Hold for shopkeeper");
    document.body.classList.toggle("kids", Boolean(settings.picture_mode));
    els.quick.classList.toggle("hidden", !settings.quick_items);
    els.clear.innerHTML = glyph("bin") + "<span>" + (settings.hold_to_remove ? "Hold to clear" : "Clear") + "</span>";
    renderBasket();
    if (!basket.length) showReady();
    else els.price.textContent = "";
  }

  function salePrice(pence) {
    return settings.whole_prices ? Math.max(1, Math.floor((pence + 50) / 100)) * 100 : pence;
  }

  function saveSettings(changes) {
    var list = byId("shop-list");
    var scroll = list ? list.scrollTop : 0;
    return send("/api/settings", changes).then(function (data) {
      if (!data.ok) { showError(data.error || "Could not save that setting"); return; }
      applySettings(data.settings);
      if (currentList("settings")) {
        byId("sheet-error").textContent = "";
        renderSettings();
        byId("shop-list").scrollTop = scroll;
      }
    }).catch(offline);
  }

  function renderSettings() {
    var list = byId("shop-list");
    list.innerHTML =
      "<div class='presets'>" +
      "<button class='small-btn' id='preset-little' type='button'>" + icon("toy") + "<span>Little ones</span></button>" +
      "<button class='small-btn' id='preset-big' type='button'>" + icon("coins") + "<span>Big kids</span></button></div>" +
      OPTIONS.map(function (o) {
        var on = Boolean(settings[o[0]]);
        return "<button class='shop-item option' role='switch' aria-checked='" + on + "' data-option='" + o[0] + "' type='button'>" + glyph(o[1]) +
          "<span class='row-text'><strong>" + o[2] + "</strong><small>" + o[3] + "</small></span>" +
          "<span class='switch'>" + (on ? "On" : "Off") + "</span></button>";
      }).join("") +
      "<button class='shop-item' id='edit-shop-name' type='button'><span class='row-text'><strong>Shop name</strong><small>" + escapeHtml(settings.shop_name) + "</small></span>" + glyph("edit") + "</button>" +
      "<div class='shop-item'><strong>Currency</strong><div class='presets'>" + ["£", "$", "€"].map(function (c) {
        var on = settings.currency === c;
        return "<button class='small-btn" + (on ? " active" : "") + "' data-currency='" + c + "' type='button' aria-pressed='" + on + "'>" + c + "</button>";
      }).join("") + "</div></div>" +
      "<div class='shop-item backup-row'><span class='row-text'><strong>Backup</strong><small>" +
      (hosted ? "Your shop is only saved in this browser. Keep a copy somewhere safe." : "Save your settings, cards and items to a file.") + "</small></span>" +
      "<div class='presets'>" + button("backup-save", "download", "Save backup", "small-btn") +
      "<label class='small-btn file-btn'>" + glyph("upload") + "<span>Restore</span><input class='sr-only' id='backup-file' type='file' accept='.json,application/json'></label></div></div>";
    byId("backup-save").onclick = saveBackup;
    byId("backup-file").onchange = function (event) {
      var file = event.target.files[0];
      event.target.value = "";
      if (file) readBackup(file);
    };
    byId("preset-little").onclick = function () { saveSettings(LITTLE_ONES); };
    byId("preset-big").onclick = function () { saveSettings(BIG_KIDS); };
    each("[data-option]", function (btn) {
      btn.onclick = function () {
        var key = btn.getAttribute("data-option");
        var change = {};
        change[key] = !settings[key];
        saveSettings(change).then(function () {
          var again = document.querySelector("[data-option='" + key + "']");
          if (again) again.focus({ preventScroll: true });
          if (key === "speech") speak("Hello!");
        });
      };
    });
    each("[data-currency]", function (btn) {
      btn.onclick = function () { saveSettings({ currency: btn.getAttribute("data-currency") }); };
    });
    byId("edit-shop-name").onclick = function () { draft.name = settings.shop_name; renderShopName(); };
  }

  function saveBackup() {
    api("/api/backup").then(function (data) {
      if (!data.ok) { showError(data.error || "Could not make a backup"); return; }
      var url = URL.createObjectURL(new Blob([JSON.stringify(data.backup)], { type: "application/json" }));
      var link = document.createElement("a");
      link.href = url;
      link.download = "kids-cash-register-backup-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    }).catch(offline);
  }

  function readBackup(file) {
    if (file.size > 50000000) { showError("That backup is too big. The limit is 50 MB."); return; }
    file.text().then(function (text) {
      var backup = JSON.parse(text);
      if (!backup || backup.format !== "kids-cash-register-backup" || !Array.isArray(backup.cards) || !Array.isArray(backup.products)) throw new Error("format");
      confirmRestore(backup);
    }).catch(function () { showError("That is not a Kids Cash Register backup"); });
  }

  function countOf(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

  function confirmRestore(backup) {
    mode = "restore";
    openSheet(
      "<h2 id='overlay-title'>Restore this backup?</h2>" +
      "<div class='centre'><p class='big-note'>It has " + countOf(backup.cards.length, "card") + " and " + countOf(backup.products.length, "item") + ".</p>" +
      "<p class='muted'>Your current settings, cards and items will be replaced.</p></div>" + ERROR_LINE +
      "<div class='row-actions'>" + button("restore-cancel", "close", "Cancel") + button("restore-go", "upload", "Replace and restore", "pay-btn") + "</div>",
      "admin"
    );
    byId("restore-cancel").onclick = function () { openShopkeeper("settings"); };
    byId("restore-go").onclick = function () {
      var go = byId("restore-go");
      go.disabled = true;
      send("/api/backup", backup).then(function (data) {
        if (!data.ok) { go.disabled = false; showError(data.error || "Could not restore the backup"); return; }
        basket = [];
        applySettings(data.settings);
        openShopkeeper("settings");
        byId("sheet-error").className = "sheet-error ok-note";
        byId("sheet-error").textContent = "Backup restored.";
      }).catch(function () { go.disabled = false; offline(); });
    };
  }

  function renderShopName() {
    mode = "edit-name";
    openSheet(
      "<h2 id='overlay-title'>Shop name</h2>" +
      "<label class='sr-only' for='shop-name'>Shop name</label>" +
      "<input class='form-value form-input' id='shop-name' type='text' maxlength='24' autocomplete='off' value='" + escapeHtml(draft.name) + "'>" +
      keyboardHtml("text") + ERROR_LINE +
      "<div class='row-actions'>" + button("add-cancel", "back", "Back") + "</div>",
      "admin"
    );
    byId("add-cancel").onclick = function () { openShopkeeper("settings"); };
    bindField("shop-name", "name", 24, false, function () {
      send("/api/settings", { shop_name: draft.name }).then(function (data) {
        if (!data.ok) { showError(data.error || "Could not save the name"); return; }
        applySettings(data.settings);
        openShopkeeper("settings");
      }).catch(offline);
    });
  }

  function refreshBasket() {
    if (!basket.length) return;
    api("/api/products").then(function (data) {
      var known = {};
      (data.products || []).forEach(function (p) { known[p.barcode] = p; });
      basket = basket.map(function (item) {
        var fresh = known[item.barcode];
        if (fresh) return fresh.blocked ? null : Object.assign({}, fresh, { qty: item.qty });
        if (!settings.mystery_items) return null;
        item.price_pence = salePrice(item.stored_price_pence);
        return item;
      }).filter(Boolean);
      renderBasket();
      showReady();
    }).catch(function () { setStatus("Could not refresh the basket"); });
  }

  /* Scanning */

  function isRepeat(code) {
    var now = Date.now();
    var repeat = settings.ignore_repeat_scans && code === lastScan.code && now - lastScan.at < REPEAT_SCAN_MS;
    lastScan = { code: code, at: now };
    return repeat;
  }

  function handleScan(code, typed) {
    if (mode === "welcome") closeOverlay();
    if (mode === "receipt" && settings.auto_close_receipt) finishSale();
    if (mode === "quick") closeOverlay();
    if (["shop", "pay", "card", "add-item"].indexOf(mode) < 0) return;
    var forShop = mode !== "add-item";
    if (forShop && !typed && isRepeat(code)) return;
    var asked = mode;
    setStatus("Looking it up…");
    if (!forShop) byId("sheet-error").textContent = "Looking it up…";
    send("/api/scan", { code: code, shop: forShop }).then(function (data) {
      if (mode === "quick" && asked === "shop") closeOverlay();
      if (mode !== asked) return;
      if (!data.ok) {
        beep(false);
        showError(data.error || "Scan failed");
        return;
      }
      if (!forShop) {
        if (data.kind === "product") editItem(data.product);
        else if (data.kind === "unknown" || data.kind === "offline") newItem(data.barcode);
        else showError("That is a card barcode");
        return;
      }
      if (data.kind === "card") {
        if (basket.length) {
          if (mode !== "card") waitForCard();
          checkout({ method: "card", card_barcode: data.card.barcode });
          return;
        }
        beep(true);
        showIdle("Hello " + data.card.name + "!", settings.card_limit ? "Balance" : "Welcome", "card");
        if (settings.card_limit) els.price.textContent = money(data.card.balance_pence);
        setStatus(data.card.name + "'s card");
        speak("Hello " + data.card.name + "!");
        return;
      }
      if (data.kind === "product") {
        if (mode !== "shop") {
          setStatus("Scan the card, not an item");
          if (mode === "card") showError("Scan your card");
          beep(false);
          return;
        }
        addProduct(data.product);
        return;
      }
      beep(false);
      if (mode !== "shop") {
        if (mode === "card") showError("That card is not in this shop");
        return;
      }
      if (data.kind === "blocked") {
        showIdle("Not for sale", "Try something else", "stop");
        setStatus("That item is not for sale");
        speak("Oops, that one is not for sale");
      } else if (data.kind === "unknown" || data.kind === "offline") {
        showIdle("Not in the shop yet", "Ask a grown-up", "mystery");
        setStatus("Hold " + settings.shop_name + " to add it");
      } else if (data.kind === "unknown_card") {
        setStatus("That card is not in this shop");
      } else {
        showIdle("Could not read that", "Try again", "scan");
      }
    }).catch(function () {
      beep(false);
      showError("Till could not look that up");
    });
  }

  /* Extras for visitors to the hosted version */

  function loadDetector() {
    return nativeDetector ? Promise.resolve(nativeDetector) : window.TillLocalApi.loadDetector();
  }

  function openCamera() {
    mode = "camera";
    var session = ++cameraSession;
    function live() { return mode === "camera" && session === cameraSession; }
    openSheet(
      "<h2 id='overlay-title'>Scan with the camera</h2>" +
      "<video class='camera-view' id='camera-view' playsinline muted autoplay></video>" + ERROR_LINE +
      "<div class='row-actions'>" + button("camera-close", "close", "Close") + "</div>"
    );
    byId("camera-close").onclick = closeOverlay;
    var note = byId("sheet-error");
    note.textContent = "Starting the camera…";
    var reader = loadDetector().then(function (Detector) {
      return new Detector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
    });
    reader.catch(function () { if (live()) showError("Could not load the barcode reader. Check your connection and try again."); });
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } }
    }).then(function (stream) {
      if (!live()) { stream.getTracks().forEach(function (track) { track.stop(); }); return; }
      cameraStream = stream;
      var video = byId("camera-view");
      video.muted = true; /* iOS only plays inline video that is muted. */
      video.srcObject = stream;
      video.play().catch(function () {});
      reader.then(function (detector) {
        if (!live()) return;
        note.textContent = "Hold the barcode steady in front of the camera.";
        (function look() {
          if (!live()) return;
          if (video.readyState < 2) { cameraTimer = setTimeout(look, 200); return; }
          detector.detect(video).then(function (codes) {
            if (!live()) return;
            if (codes.length) { closeOverlay(); handleScan(codes[0].rawValue, true); }
            else cameraTimer = setTimeout(look, 200);
          }).catch(function () { if (live()) cameraTimer = setTimeout(look, 500); });
        })();
      }).catch(function () { if (live()) stopCamera(); });
    }, function () { if (live()) showError("Could not open the camera. Check the browser's camera permission."); });
  }

  function offerCamera() {
    var btn = byId("camera-scan");
    btn.innerHTML = glyph("camera");
    btn.classList.remove("hidden");
    btn.onclick = openCamera;
  }

  function setUpCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    // Safari has no barcode reader, so the hosted build loads the bundled one.
    var fallback = function () { if (window.WebAssembly) offerCamera(); };
    if (!window.BarcodeDetector) { fallback(); return; }
    window.BarcodeDetector.getSupportedFormats().then(function (formats) {
      if (formats.indexOf("ean_13") < 0) { fallback(); return; }
      nativeDetector = window.BarcodeDetector;
      offerCamera();
    }).catch(fallback);
  }

  function setUpHosted() {
    document.body.classList.add("hosted");
    setUpCamera();
    var seen = false;
    try {
      seen = localStorage.getItem("kids-cash-register:welcomed") === "1";
      localStorage.setItem("kids-cash-register:welcomed", "1");
    } catch (err) { /* Show the welcome each visit when storage is blocked. */ }
    var offerFullscreen = fullscreenSupported() && !fullscreenElement();
    if (seen && !offerFullscreen) return;
    mode = "welcome";
    openSheet(
      "<div class='centre'>" + icon("basket", "hero-icon bounce") +
      "<h2 id='overlay-title'>Welcome to Kids Cash Register</h2>" +
      "<p class='big-note'>Scan a real barcode with a USB scanner, type the numbers in, or tap Pick items.</p>" +
      "<p class='muted'>Grown-ups: press and hold the shop name at the top to change settings. Everything stays in this browser.</p></div>" +
      "<div class='row-actions" + (offerFullscreen ? " welcome-actions" : "") + "'>" + button("welcome-try", "plus", "Try a sample") +
      button("welcome-go", "check", "Let's play", "pay-btn go") +
      (offerFullscreen ? button("welcome-full", "expand", "Let's play full screen", "pay-btn go") : "") + "</div>"
    );
    byId("welcome-go").onclick = closeOverlay;
    if (offerFullscreen) byId("welcome-full").onclick = function () { enterFullscreen(); closeOverlay(); };
    byId("welcome-try").onclick = function () { closeOverlay(); handleScan("3017620422003", true); };
  }

  function noteKey(event) {
    // USB scanners type the digits, then Enter. Ignore keys typed into a form.
    if (event.target && (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA")) return;
    if (event.key === "Enter" || event.key === "Tab") {
      if (scanBuffer.length >= 8) {
        var code = scanBuffer;
        scanBuffer = "";
        event.preventDefault();
        handleScan(code);
      }
      return;
    }
    if (event.key && event.key.length === 1 && /[0-9]/.test(event.key)) {
      scanBuffer += event.key;
      clearTimeout(scanTimer);
      scanTimer = setTimeout(function () { scanBuffer = ""; }, 250);
    }
  }

  byId("brand-icon").innerHTML = icon("basket");
  byId("basket-icon").innerHTML = icon("basket");
  els.pay.innerHTML = icon("coins") + "<span>Pay</span>";
  bindManualForm("manual-scan", "barcode-entry");
  document.addEventListener("keydown", function (event) {
    maybeAutoFullscreen();
    noteKey(event);
  });
  document.addEventListener("click", maybeAutoFullscreen, true);
  document.addEventListener("fullscreenchange", syncFullscreenButton);
  document.addEventListener("webkitfullscreenchange", syncFullscreenButton);
  els.pay.onclick = startPay;
  els.quick.innerHTML = icon("banana") + "<span>Pick items</span>";
  els.quick.onclick = openQuick;
  bindHold(els.clear, clearBasket, function () { setStatus("Hold Clear to empty the basket"); });
  els.shopkeeper.addEventListener("contextmenu", function (event) { event.preventDefault(); });
  els.shopkeeper.addEventListener("pointerdown", function () {
    holdTimer = setTimeout(function () { openShopkeeper("cards"); }, 700);
  });
  els.shopkeeper.addEventListener("click", function (event) {
    if (event.detail === 0) openShopkeeper("cards");
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach(function (name) {
    els.shopkeeper.addEventListener(name, function () { clearTimeout(holdTimer); });
  });
  if (window.speechSynthesis) window.speechSynthesis.getVoices();

  applySettings(settings);
  api("/api/settings").then(function (data) {
    serverSpeech = Boolean(data.server_speech);
    canExit = Boolean(data.can_exit);
    applySettings(data.settings);
    if (hosted) setUpHosted();
  }).catch(function () { setStatus("Could not load settings"); });
  maybeAutoFullscreen();
})();
