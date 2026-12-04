import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { customCartReviewLines } from "../custom-cart-review.mjs";

const attribute = (key, value) => ({ key, value });
const banner = {
  summary: { title: "13oz Vinyl Banner", quantity: 2, subtotal: 75 },
  draftInput: {
    tags: ["catalog-configuration", "13oz-vinyl-banner", "pickup-la-mesa"],
    lineItems: [{ title: "13oz Vinyl Banner", quantity: 2, customAttributes: [
      attribute("Product Size", "60 in x 36 in"), attribute("Delivery Method", "Pickup at La Mesa"),
      attribute("Banner Type", "Standard Banner"), attribute("Banner Description", "TEST ONLY"),
      attribute("Customer Email", "private@example.com"), attribute("Configuration ID", "private-id"),
      attribute("Standard Print-ready Art File", "https://example.com/private-artwork.pdf"),
    ] }],
  },
};

test("existing banner carts show saved size, delivery and customization without mutation", () => {
  const before = JSON.stringify(banner);
  const [line] = customCartReviewLines(banner);
  assert.equal(line.size, "60 in x 36 in");
  assert.equal(line.delivery, "Pickup at La Mesa");
  assert.equal(line.quantity, 2);
  assert.ok(line.details.some(({ label, value }) => label === "Banner Type" && value === "Standard Banner"));
  assert.ok(line.details.some(({ label, value }) => label === "Standard Print-ready Art File" && value === "Attached"));
  assert.ok(!JSON.stringify(line).includes("private"));
  assert.equal(JSON.stringify(banner), before);
});

test("solar orders preserve each selected plate size, quantity and text", () => {
  const review = customCartReviewLines({ draftInput: {
    tags: ["solar-placards"], customAttributes: [attribute("Delivery Method", "Ship")],
    lineItems: [
      { title: '6" x 6" Solar Placard', quantity: 1, customAttributes: [attribute("Size", '6" x 6"')] },
      { title: "Custom Solar Plate Size", quantity: 3, customAttributes: [attribute("Size", '2" x 4"'), attribute("Plate Text", "AC DISCONNECT")] },
    ],
  } });
  assert.equal(review.length, 2);
  assert.equal(review[1].quantity, 3);
  assert.equal(review[1].size, '2" x 4"');
  assert.equal(review[1].delivery, "Ship");
  assert.deepEqual(review[1].details, [{ label: "Plate Text", value: "AC DISCONNECT" }]);
});

test("unrelated products and old incomplete records are unchanged", () => {
  assert.deepEqual(customCartReviewLines({ draftInput: { tags: ["unrelated-product"] } }), []);
  assert.deepEqual(customCartReviewLines({ summary: { title: "Old item" } }), []);
  assert.deepEqual(customCartReviewLines({ draftInput: { tags: ["13oz-vinyl-banner"], lineItems: [{}] } })[0].details, []);
});

test("review HTML escapes customer text and keeps private upload URLs out", async () => {
  const source = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
  const context = vm.createContext({ customCartReviewLines, escapeHtml: value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])) });
  vm.runInContext(source.slice(source.indexOf("function renderCustomCartReview("), source.indexOf("async function handleCustomOrderCartPage(")), context);
  const item = structuredClone(banner);
  item.draftInput.lineItems[0].customAttributes.push(attribute("Notes", '<img src=x onerror="alert(1)">'));
  const html = context.renderCustomCartReview(item);
  assert.ok(html.includes("&lt;img"));
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("private-artwork.pdf"));
  assert.ok(html.includes("Review customization"));
});

test("sign carts show saved production choices and hide private configuration data", () => {
  const item = { draftInput: {
    tags: ["catalog-configuration", "aluminum-sign"],
    lineItems: [{ title: "Aluminum Sign", quantity: 2, customAttributes: [
      attribute("Size", '18" x 24"'), attribute("# of Sides", "2 Sides"),
      attribute("Corner Style", "Straight Corner"), attribute("Holes Punch", "Center-Top and Bottom"),
      attribute("Print", "UV Ink - Matte Finish"), attribute("Delivery Method", "Ship"),
      attribute("Artwork", "https://example.com/private-sign-artwork.pdf"),
      attribute("Customer Email", "private@example.com"), attribute("Original Catalog URL", "private-vendor-url"),
    ] }],
  } };
  const before = JSON.stringify(item);
  const [line] = customCartReviewLines(item);
  assert.equal(line.size, '18" x 24"');
  assert.equal(line.quantity, 2);
  assert.equal(line.delivery, "Ship");
  for (const label of ["# of Sides", "Corner Style", "Holes Punch", "Print"]) assert.ok(line.details.some(detail => detail.label === label));
  assert.deepEqual(line.details.find(detail => detail.label === "Artwork"), { label: "Artwork", value: "Attached" });
  assert.ok(!JSON.stringify(line).includes("private"));
  assert.equal(JSON.stringify(item), before);
});

test("supported sign materials retain custom sizes and selected accessories in cart review", () => {
  for (const handle of ["coroplast", "foamcore", "pvc-board", "gatorfoam", "styrene", "magnets", "aluminum-sandwich-board", "dry-erase-pvc-board", "dry-erase-foamcore", "dry-erase-aluminum-sandwich-board", "dry-erase-coroplast", "dry-erase-magnet", "reflective-aluminum-sandwich-board", "reflective-coroplast", "reflective-car-magnet", "reflective-aluminum-sign", "acrylic-prints"]) {
    const [line] = customCartReviewLines({ draftInput: { tags: [handle], lineItems: [{ customAttributes: [attribute("Product Size", "24 in x 18 in"), attribute("Stand off", "Four corners"), attribute("Grommets", "All corners"), attribute("Lamination", "Dry erase")] }] } });
    assert.equal(line.size, "24 in x 18 in", handle);
    assert.deepEqual(line.details.map(detail => detail.label), ["Stand off", "Grommets", "Lamination"], handle);
  }
});

test("Coroplast cart review displays saved stake choices without changing checkout data", async () => {
  const source = await readFile(new URL("../server.mjs", import.meta.url), "utf8");
  const context = vm.createContext({ customCartReviewLines, escapeHtml: value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])) });
  vm.runInContext(source.slice(source.indexOf("function renderCustomCartReview("), source.indexOf("async function handleCustomOrderCartPage(")), context);
  for (const stake of ["Yes", "No"]) {
    for (const delivery of ["Ship", "Pickup at 8680 Troy St., Spring Valley, CA 91977"]) {
      const item = { summary: { title: "Coroplast / Yard Signs", quantity: 1, subtotal: stake === "Yes" ? 17.98 : 13.98 }, draftInput: {
        tags: ["catalog-configuration", "coroplast"],
        shippingLine: { title: delivery === "Ship" ? "Standard shipping" : "Free pickup", price: delivery === "Ship" ? "19.95" : "0.00" },
        lineItems: [{ title: "Coroplast / Yard Signs", quantity: 1, originalUnitPriceWithCurrency: { amount: stake === "Yes" ? "17.98" : "13.98", currencyCode: "USD" }, customAttributes: [
          attribute("Product Size", "18 in x 24 in"), attribute("Yard Stake", stake),
          attribute("Delivery Method", delivery), attribute("Artwork", "https://example.invalid/private-original.pdf"),
          attribute("Configuration ID", "private-test-reference"),
        ] }],
      } };
      const before = JSON.stringify(item);
      const [line] = customCartReviewLines(item);
      assert.deepEqual(line.details.find(detail => detail.label === "Yard Stake"), { label: "Yard Stake", value: stake });
      assert.equal(line.delivery, delivery);
      assert.match(context.renderCustomCartReview(item), new RegExp("<dt>Yard Stake</dt><dd>" + stake + "</dd>"));
      assert.ok(!JSON.stringify(line).includes("private-"));
      assert.equal(JSON.stringify(item), before);
    }
  }
  for (const attributes of [[], [attribute("Yard Stake", "")]]) {
    const [line] = customCartReviewLines({ draftInput: { tags: ["coroplast"], lineItems: [{ customAttributes: attributes }] } });
    assert.ok(!line.details.some(detail => detail.label === "Yard Stake"));
  }
});
