/* Runs the browser-only backend under Node for tests/test_static_build.py. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const [dist, inputFile] = process.argv.slice(2);
const input = JSON.parse(fs.readFileSync(inputFile, "utf8"));
const store = {};
const catalogue = {
  "5000157024671": { product_name: "Baked beans", brands: "Heinz", product_type: "food", categories_tags: [] },
  "5000299225011": { product_name: "Rioja", product_type: "food", categories_tags: ["en:wines"] },
};
const ctx = {
  AbortController, setTimeout, clearTimeout,
  navigator: { language: "en-GB" },
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
  fetch: async (url) => {
    const code = url.match(/product\/(\d+)/)[1];
    const product = catalogue[code];
    return { ok: Boolean(product), status: product ? 200 : 404, json: async () => ({ product }) };
  },
};
ctx.window = ctx;
vm.createContext(ctx);
for (const file of ["config.js", "local-api.js"]) vm.runInContext(fs.readFileSync(path.join(dist, file), "utf8"), ctx);
const api = ctx.TillLocalApi;
const call = (p, body, method) => api.request(p, body ? { method: method || "POST", body: JSON.stringify(body) } : {});

(async () => {
  const out = {
    candidates: input.codes.map((c) => api.candidates(c)),
    prices: input.codes.map((c) => api.playPrice(api.candidates(c)[0])),
    icons: input.names.map((n) => api.guessIcon(n)),
    unsuitable: input.names.map((n) => api.isUnsuitable(n)),
    cards: (await call("/api/cards")).cards,
  };
  const items = [{ barcode: "5000157024671", qty: 2 }];
  out.settingsGet = await call("/api/settings");
  out.kioskExit = await call("/api/kiosk/exit", {});
  out.found = await call("/api/scan", { code: "500015702467", shop: true });
  out.blocked = await call("/api/scan", { code: "5000299225011", shop: true });
  out.mystery = await call("/api/scan", { code: "2899999999991", shop: true });
  out.failed = await call("/api/failed-scans");
  out.easyCash = await call("/api/checkout", { method: "cash", items, tendered_pence: 0 });
  await call("/api/settings", { card_limit: true, exact_cash: true, shop_name: "Corner Shop" });
  out.saved = JSON.parse(store["kids-cash-register:settings"]);
  out.badSetting = await call("/api/settings", { speech: "yes" });
  out.strictCash = await call("/api/checkout", { method: "cash", items, tendered_pence: 0 });
  out.card = await call("/api/checkout", { method: "card", items, card_barcode: "9900000000011" });
  await call("/api/cards/1/balance", { balance_pence: 0 });
  out.declined = await call("/api/checkout", { method: "card", items, card_barcode: "9900000000011" });
  out.edited = await call("/api/products/5000157024671", { name: "Beans", visibility: "hide" }, "PATCH");
  out.hidden = await call("/api/scan", { code: "5000157024671", shop: true });
  out.newCard = await call("/api/cards", { name: "Jo", colour: "gold", balance_pence: 500 });
  out.renamed = await call("/api/cards/3/name", { name: "  Kit  " });
  out.blankName = await call("/api/cards/3/name", { name: "   " });
  out.missingName = await call("/api/cards/999/name", { name: "Mo" });
  out.cardsAfterRename = (await call("/api/cards")).cards;
  out.quick = (await call("/api/quick-items")).products;
  out.newQuick = await call("/api/quick-items", { name: "Strawberries", price_pence: 300 });
  out.backup = (await call("/api/backup")).backup;
  const edited = JSON.parse(JSON.stringify(out.backup));
  edited.settings.shop_name = "Restored";
  edited.cards = [{ name: "Kit", barcode: "9900000000028", colour: "teal", balance_pence: 100 }];
  edited.products = edited.products.slice(0, 2);
  edited.products[0].image = "javascript:alert(1)";
  out.badBackup = await call("/api/backup", Object.assign({}, edited, { products: [{ barcode: "x" }] }));
  out.restored = await call("/api/backup", edited);
  out.afterRestore = (await call("/api/backup")).backup;
  out.cardAfterRestore = await call("/api/cards", { name: "Mo", colour: "gold", balance_pence: 500 });
  console.log(JSON.stringify(out));
})();
