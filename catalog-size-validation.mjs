export const DRY_ERASE_MINIMUM_MESSAGE = "Minimum size is 6 in. wide × 6 in. high";

export const DRY_ERASE_CORNER_OPTIONS = [
  { key: "R_0.25", label: "Rounded — 1/4 in. radius", radius: 0.25, exact: "1/4 in. (0.25 in.)", default: true },
  { key: "R_0.5", label: "Rounded — 1/2 in. radius", radius: 0.5, exact: "1/2 in. (0.5 in.)" },
  { key: "R_0.75", label: "Rounded — 3/4 in. radius", radius: 0.75, exact: "3/4 in. (0.75 in.)" },
  { key: "R_1", label: "Rounded — 1 in. radius", radius: 1, exact: "1 in. (1 in.)" },
  { key: "S", label: "Straight / square corners", radius: 0, exact: "None (straight / square corners)" },
];

export function dryEraseCorner(value = "R_0.25") {
  const corner = DRY_ERASE_CORNER_OPTIONS.find(option => option.key === value);
  if (!corner) throw new Error("Choose straight / square corners or a listed rounded-corner radius for your dry erase magnet.");
  return { key: corner.key, supplierStyle: corner.radius ? "R" : "S", style: corner.radius ? "Rounded corners" : "Straight / square corners", radiusInches: corner.radius, exactRadius: corner.exact };
}

export function dryEraseDimensions(width, height, units = "inches") {
  const factors = { inches: 1, in: 1, '"': 1, feet: 12, ft: 12, "'": 12, cm: 1 / 2.54, mm: 1 / 25.4 };
  const factor = factors[String(units).trim().toLowerCase()];
  if (!factor) throw new Error("Choose a supported size unit for your dry erase magnet.");
  let inchesWide = Number(width) * factor;
  let inchesHigh = Number(height) * factor;
  if (!Number.isFinite(inchesWide) || !Number.isFinite(inchesHigh) || inchesWide < 6 - 1e-10 || inchesHigh < 6 - 1e-10) {
    throw new Error(DRY_ERASE_MINIMUM_MESSAGE);
  }
  if (Math.abs(inchesWide - 6) < 1e-10) inchesWide = 6;
  if (Math.abs(inchesHigh - 6) < 1e-10) inchesHigh = 6;
  return { inchesWide, inchesHigh };
}

export function assertDryEraseMagnetCartSizes(items) {
  for (const item of items || []) {
    const draft = item.draftInput || {};
    const isMagnet = (draft.tags || []).includes("dry-erase-magnet") || item.productHandle === "dry-erase-magnet";
    for (const line of draft.lineItems || []) {
      const attrs = Object.fromEntries((line.customAttributes || []).map(({ key, value }) => [key, value]));
      const originalUrl = String(attrs["Original Catalog URL"] || "");
      if (!isMagnet && !/\/dry-erase-magnet(?:[/?#]|$)/.test(originalUrl)) continue;
      const match = String(attrs["Product Size"] || attrs.Size || attrs["Banner Size"] || "").match(/^\s*(\d+(?:\.\d+)?)\s*(inches|in|feet|ft|cm|mm|["'])\s*[x×]\s*(\d+(?:\.\d+)?)\s*(inches|in|feet|ft|cm|mm|["'])\s*$/i);
      if (!match || match[2].toLowerCase() !== match[4].toLowerCase()) {
        throw new Error("Please reopen your dry erase magnet and confirm its finished size. " + DRY_ERASE_MINIMUM_MESSAGE);
      }
      dryEraseDimensions(match[1], match[3], match[2]);
      const style = String(attrs["Corner Style"] || "");
      if (/round/i.test(style)) {
        if (!DRY_ERASE_CORNER_OPTIONS.some(option => option.radius && option.exact === attrs["Corner Radius"])) {
          throw new Error("Please reopen your dry erase magnet and choose its exact rounded-corner radius before checkout.");
        }
      } else if (!/straight|square/i.test(style)) {
        throw new Error("Please reopen your dry erase magnet and confirm its corner style before checkout.");
      }
    }
  }
}
