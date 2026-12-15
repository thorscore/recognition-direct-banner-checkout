const REVIEW_FIELDS = new Set([
  "# of Sides", "Material", "Pole Pocket", "Hem", "Grommet", "Corners", "Rope", "Windslit",
  "Banner Type", "Sport", "League Name", "Age Group", "Team Name", "Team Colors",
  "Player Names", "Coaches Names", "Team Parents / Volunteers", "Youth Design Ideas",
  "Banner Description", "Plate Text", "Need-by Date", "Notes",
  "Package", "H-stake", "Yard Stake",
  "Badge Color", "Frame", "Fastener", "Finish", "Express One",
  "Badges Needed Now", "Badges Held for Later", "Names / Badge Text",
  "Corner Style", "Holes Punch", "Print", "Grommets", "H-Stake", "Acrylic", "Stand off", "Lamination",
  "SKU", "Option", "Plate / Personalization Text", "Proof Required",
]);
const REVIEW_TAGS = new Set([
  "13oz-vinyl-banner", "solar-placards", "yard-sign-and-h-stake", "name-badges",
  "aluminum-sign", "reflective-aluminum-sign", "coroplast", "foamcore", "pvc-board", "gatorfoam",
  "styrene", "magnets", "aluminum-sandwich-board", "dry-erase-pvc-board", "dry-erase-foamcore",
  "dry-erase-aluminum-sandwich-board", "dry-erase-coroplast", "dry-erase-magnet",
  "reflective-aluminum-sandwich-board", "reflective-coroplast", "reflective-car-magnet", "acrylic-prints",
  "acrylic-awards", "award-plaques", "baseball-softball-trophies", "soccer-trophies",
]);
const UPLOAD_FIELDS = new Set([
  "Artwork", "Youth Print-ready Artwork", "Youth Design Idea Image", "Standard Print-ready Art File",
  "Standard Example / Banner Element", "PDF Plan Sheet / Placard Design", "Additional Artwork",
  "Names File",
  "Logo / Artwork",
]);

export function customCartReviewLines(item) {
  const draft = item.draftInput || {};
  const tags = draft.tags || [];
  if (!tags.some((tag) => REVIEW_TAGS.has(tag))) return [];
  const orderDelivery = draft.customAttributes?.find(({ key }) => key === "Delivery Method")?.value || "";
  return (draft.lineItems || []).map((line) => {
    const attributes = line.customAttributes || [];
    const value = (key) => attributes.find((attribute) => attribute.key === key)?.value || "";
    return {
      title: line.title || item.summary?.title || "Custom item",
      quantity: line.quantity || 1,
      size: value("Product Size") || value("Size") || value("Badge Size"),
      delivery: value("Delivery Method") || orderDelivery,
      details: attributes.filter(({ key, value }) => value && (REVIEW_FIELDS.has(key) || UPLOAD_FIELDS.has(key) || tags.includes("dry-erase-magnet") && key === "Corner Radius"))
        .map(({ key, value }) => ({ label: key, value: UPLOAD_FIELDS.has(key) ? "Attached" : String(value) })),
    };
  });
}
