const products = {
  "yard-sign-and-h-stake": { id: "10299147190568", name: "Custom Yard Signs", group: "yard-signs-coroplast" },
  coroplast: { id: "10299147026728", name: "Coroplast / Yard Signs", group: "yard-signs-coroplast" },
  "13oz-vinyl-banner": { id: "10299129856296", name: "13oz Vinyl Banners", group: "13oz-banners" },
  styrene: { id: "10299156300072", name: "Custom Styrene Signs", group: "styrene-signs" },
};

export function customCartAnalyticsItem(orderRecord) {
  if (!orderRecord || !Object.hasOwn(products, orderRecord.productHandle)) return null;
  const product = products[orderRecord?.productHandle];
  if (!product) return null;
  const { quantity, unitPrice, totalPrice } = orderRecord;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) return null;
  if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 100000) return null;
  if (!Number.isFinite(totalPrice) || totalPrice <= 0 || totalPrice > 10000000) return null;
  if (Math.abs(Math.round(unitPrice * quantity * 100) - Math.round(totalPrice * 100)) > 1) return null;
  return {
    item_id: product.id,
    item_name: product.name,
    product_group: product.group,
    quantity,
    price: Number(unitPrice.toFixed(2)),
    value: Number(totalPrice.toFixed(2)),
    currency: "USD",
  };
}

// A cart-view receipt can only describe the latest recently persisted sign item.
// The parent page handles consent and once-per-session delivery; this is not a paid-order signal.
export function confirmedSignCartAddition(cart, now = Date.now()) {
  const uuid = value => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  if (!cart || !uuid(cart.id) || !Array.isArray(cart.items) || !cart.items.length) return null;
  const latest = cart.items.at(-1);
  if (!latest || !uuid(latest.id) || !Array.isArray(latest.draftInput?.tags)) return null;
  const added = Date.parse(latest.addedAt);
  if (!Number.isFinite(added) || added < now - 5 * 60 * 1000 || added > now + 5000) return null;
  const handles = ["yard-sign-and-h-stake", "coroplast"].filter(handle => latest.draftInput.tags.includes(handle));
  if (handles.length !== 1 || latest.draftInput.lineItems?.length !== 1) return null;
  const line = latest.draftInput.lineItems[0];
  if (line?.originalUnitPriceWithCurrency?.currencyCode !== "USD" || line.quantity !== latest.summary?.quantity) return null;
  const item = customCartAnalyticsItem({
    productHandle: handles[0], quantity: line.quantity,
    unitPrice: Number(line.originalUnitPriceWithCurrency.amount), totalPrice: latest.summary.subtotal,
  });
  return item ? { cartId: cart.id, receiptId: latest.id, item } : null;
}
