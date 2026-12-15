import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { dryEraseDimensions, dryEraseCorner, DRY_ERASE_CORNER_OPTIONS, assertDryEraseMagnetCartSizes, DRY_ERASE_MINIMUM_MESSAGE } from "../catalog-size-validation.mjs";
import { assertCartDelivery } from "../delivery-policy.mjs";
import { customCartReviewLines } from "../custom-cart-review.mjs";

const source = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
const catalog = JSON.parse((await readFile(new URL("../catalog/catalog-inventory.json", import.meta.url), "utf8")).replace(/^\uFEFF/, ""));
const product = catalog.products.find(p => p.url === "/dry-erase-magnet");
const rejected = [[8.5, 5.5], [4.25, 5.5], [5.99, 6], [6, 5.99]];
const accepted = [[6, 6], [8.5, 6]];
function form(w, h, units = "inches") {
  const f = new FormData();
  for (const [k, v] of Object.entries({ product_handle: "dry-erase-magnet", width: w, height: h, units, order_quantity: 1, email: "test@example.invalid", catalog_options: "{}", delivery_method: "pickup-spring-valley" })) f.set(k, String(v));
  return f;
}
function context(f) {
  const calls = { quotes: 0, uploads: 0, writes: 0 };
  const c = vm.createContext({ dryEraseDimensions, dryEraseCorner, DRY_ERASE_CORNER_OPTIONS, assertCartDelivery,
    cleanText: (v, n = 500) => String(v ?? "").trim().slice(0, n),
    field: (d, k) => String(d.get(k) ?? ""), readPositiveNumber: Number,
    requestFormData: async () => f, catalogByHandle: new Map([["dry-erase-magnet", product]]),
    ALLOWED_ORIGINS: new Set(), corsHeaders: () => ({}), json: (_r, status, body) => ({ status, body }),
    saveUpload: async () => { calls.uploads++; }, writeFile: async () => { calls.writes++; },
  });
  vm.runInContext(source.slice(source.indexOf("const CATALOG_PRICE_OVERRIDES ="), source.indexOf("const DEFAULT_NAME_BADGE_BASE_PRICE_BREAKS ="))
    + source.slice(source.indexOf("function productHandle("), source.indexOf("async function handleNameBadgePrice("))
    + source.slice(source.indexOf("async function handleCatalogCheckout("), source.indexOf("async function handleNameBadgeCheckout(")), c);
  c.quoteCatalogProduct = async () => { calls.quotes++; return { unitPrice: 16 }; };
  return { c, calls };
}
function saved(size, handle = "dry-erase-magnet") {
  return { draftInput: { tags: [handle, "pickup-spring-valley"], lineItems: [{ customAttributes: [{ key: "Product Size", value: size }, { key: "Corner Style", value: "Straight Corner" }, { key: "Original Catalog URL", value: `https://recognition-direct.bs.run/${handle}` }] }] } };
}
test("each finished dimension must reach six inches, including exact boundary", () => {
  for (const [w, h] of rejected) assert.throws(() => dryEraseDimensions(w, h), { message: DRY_ERASE_MINIMUM_MESSAGE });
  for (const [w, h] of accepted) assert.deepEqual(dryEraseDimensions(w, h), { inchesWide: w, inchesHigh: h });
});
test("feet, centimetres and millimetres agree with inches", () => {
  for (const [unit, factor] of [["feet", 1 / 12], ["cm", 2.54], ["mm", 25.4]]) {
    for (const [w, h] of rejected) assert.throws(() => dryEraseDimensions(w * factor, h * factor, unit), { message: DRY_ERASE_MINIMUM_MESSAGE });
    for (const [w, h] of accepted) {
      const d = dryEraseDimensions(w * factor, h * factor, unit);
      assert.ok(Math.abs(d.inchesWide - w) < 1e-10);
      assert.ok(Math.abs(d.inchesHigh - h) < 1e-10);
    }
  }
  assert.throws(() => dryEraseDimensions(6, 6, "yards"), /supported size unit/);
});
test("price and add-to-cart handlers reject before supplier quotes, artwork or records", async () => {
  for (const [w, h] of rejected) {
    const { c, calls } = context(form(w, h));
    await assert.rejects(c.handleCatalogPrice({ headers: {} }, {}), { message: DRY_ERASE_MINIMUM_MESSAGE });
    await assert.rejects(c.handleCatalogCheckout({ headers: {} }, {}), { message: DRY_ERASE_MINIMUM_MESSAGE });
    assert.deepEqual(calls, { quotes: 0, uploads: 0, writes: 0 });
  }
});
test("accepted API sizes retain supplier pricing and equivalent saved dimensions", async () => {
  for (const [w, h] of accepted) for (const [unit, factor] of [["inches", 1], ["feet", 1 / 12], ["cm", 2.54], ["mm", 25.4]]) {
    const f = form(w * factor, h * factor, unit), { c } = context(f);
    const input = c.buildCatalogQuoteInput(product, 1, {}, f);
    assert.ok(Math.abs(input.squareFeetEach - w * h / 144) < 1e-10);
    const result = await c.handleCatalogPrice({ headers: {} }, {});
    assert.equal(result.status, 200); assert.equal(result.body.unitPrice, 16);
  }
});
test("legacy saved custom carts reject under-minimum and unrecorded magnet sizes", () => {
  for (const [w, h] of rejected) for (const [u, f] of [["in", 1], ["ft", 1 / 12], ["cm", 2.54], ["mm", 25.4]]) {
    const item = saved(`${w * f} ${u} x ${h * f} ${u}`);
    assert.throws(() => assertDryEraseMagnetCartSizes([item]), { message: DRY_ERASE_MINIMUM_MESSAGE });
    assert.throws(() => assertCartDelivery([item]), { message: DRY_ERASE_MINIMUM_MESSAGE });
    delete item.draftInput.tags;
    assert.throws(() => assertDryEraseMagnetCartSizes([item]), { message: DRY_ERASE_MINIMUM_MESSAGE });
  }
  assert.throws(() => assertCartDelivery([saved("")]), /confirm its finished size/);
});
test("valid saved carts and all unrelated products keep existing behavior", () => {
  for (const [w, h] of accepted) assert.doesNotThrow(() => assertCartDelivery([saved(`${w} in x ${h} in`)]));
  for (const handle of ["magnets", "dry-erase-coroplast", "13oz-vinyl-banner", "coroplast"]) {
    const item = saved("4.25 in x 5.5 in", handle);
    item.draftInput.tags = [handle, "ship"];
    assert.doesNotThrow(() => assertCartDelivery([item]));
  }
});

test("product selector exposes four exact radii and straight corners only for this magnet", async () => {
  const { c } = context(form(6, 6));
  const result = await c.handleCatalogProduct({ headers: {} }, {}, new URL("https://example.invalid/api/catalog-product?handle=dry-erase-magnet"));
  assert.equal(result.status, 200);
  const choices = result.body.attrs.find(attr => attr.key === "cornerstyle").options;
  assert.deepEqual(Array.from(choices, option => option.key), ["R_0.25", "R_0.5", "R_0.75", "R_1", "S"]);
  assert.match(choices[0].label, /1\/4 in/); assert.match(choices[1].label, /1\/2 in/); assert.match(choices[2].label, /3\/4 in/); assert.match(choices[3].label, /1 in/);
});

test("all five corner choices retain price and exact radius in saved, cart and checkout production attributes", async () => {
  for (const choice of DRY_ERASE_CORNER_OPTIONS) {
    const f = form(8.5, 6); f.set("catalog_options", JSON.stringify({ cornerstyle: choice.key }));
    const { c } = context(f); let record, draft;
    Object.assign(c, {
      defaultedDeliveryMethodValue: () => "pickup-spring-valley", deliveryMethodLabel: () => "Pickup at 8680 Troy St., Spring Valley, CA 91977",
      bannerOrderSource: () => null, classifyCatalogShipping: () => ({ label: "Pickup" }),
      attribute: (key, value) => value ? { key, value } : null, buildBannerDesignAttributes: () => [], shippingAttributes: () => [],
      buildYouthSportsBannerPrompt: () => "", randomUUID: () => "test-only-magnet", join: (...p) => p.join("/"), ORDER_DIR: "test-only",
      shippingTags: () => [], draftOrderPickupAddress: () => ({}), draftOrderShippingLine: () => ({ priceWithCurrency: { amount: "0.00", currencyCode: "USD" } }),
      addCustomOrderToCart: async (_req, _res, savedRecord, input) => { record = savedRecord; draft = input; },
      truncateShopifyDraftNote: value => value, combinedCartShippingLine: () => draft.shippingLine, orderAttributionAttributes: () => [],
    });
    vm.runInContext(source.slice(source.indexOf("function combineCustomCartDraftInput("), source.indexOf("async function handleCustomOrderCartCheckout(")), c);
    await c.handleCatalogCheckout({ headers: {} }, {});
    assert.equal(record.unitPrice, 16); assert.equal(record.totalPrice, 16);
    assert.equal(record.dryEraseMagnet.cornerRadiusInches, choice.radius);
    assert.equal(record.dryEraseMagnet.cornerRadius, choice.exact);
    const line = draft.lineItems[0];
    assert.equal(line.customAttributes.find(attr => attr.key === "Corner Radius").value, choice.exact);
    const item = { draftInput: draft }, cart = { id: "private", items: [item] };
    assert.equal(customCartReviewLines(item)[0].details.find(detail => detail.label === "Corner Radius").value, choice.exact);
    const checkout = c.combineCustomCartDraftInput(cart);
    assert.equal(checkout.lineItems[0].customAttributes.find(attr => attr.key === "Corner Radius").value, choice.exact);
    assert.equal(checkout.shippingLine.priceWithCurrency.amount, "0.00");
    assert.equal(checkout.lineItems[0].originalUnitPriceWithCurrency.amount, "16.00");
    assert.equal(c.buildCatalogQuoteInput(product, 1, { cornerstyle: choice.key }, f).values.cornerstyle, choice.radius ? "R" : "S");
  }
});

test("ambiguous old rounded corners require an exact radius before checkout", () => {
  const item = saved("8.5 in x 6 in"); item.draftInput.lineItems[0].customAttributes.find(attr => attr.key === "Corner Style").value = "Round Corner";
  assert.throws(() => assertCartDelivery([item]), /exact rounded-corner radius/);
  assert.throws(() => dryEraseCorner("R"), /listed rounded-corner radius/);
});
