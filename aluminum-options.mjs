// Shared by the five aluminum forms and the price/cart handlers. Measurements are in inches.
export const BOARD_MINIMUM = "Minimum size is 6 in. wide × 6 in. high (0.5 ft on each side).";
export const GLOSS_LABEL = "UV Ink - Gloss Finish";
const custom = {
  "aluminum-sign": {custom: "P"},
  "reflective-aluminum-sign": {custom: "P"},
  "aluminum-sandwich-board": {custom1: "P", custom2: "G"},
  "dry-erase-aluminum-sandwich-board": {custom1: "P", custom2: "G"},
  "reflective-aluminum-sandwich-board": {custom_holes: "P", custom_grommets: "G"},
};
export const isAluminum = handle => Object.hasOwn(custom, handle);
export const isBoard = handle => isAluminum(handle) && handle.endsWith("-sandwich-board");
export const mountType = (handle, key) => isAluminum(handle) && Object.hasOwn(custom[handle], key) ? custom[handle][key] : null;
export const maxInset = width => Math.floor((width / 2 - 1) * 4) / 4;

export function boardInches(width, height, units) {
  const factor = units === "inches" ? 1 : units === "feet" ? 12 : 0;
  if (!factor) throw new Error("Choose inches or feet for the board size.");
  const dims = [Number(width) * factor, Number(height) * factor];
  if (!dims.every(n => Number.isFinite(n) && n >= 6)) throw new Error(BOARD_MINIMUM);
  return dims;
}

export function parseMount(handle, choice, code, width) {
  if (!isAluminum(handle)) return null;
  const kind = mountType(handle, choice);
  if (!kind) {
    if (!["0", "TL;TR;BL;BR", "TC;BC", "TL;TR"].includes(choice) || (code != null && code !== "")) {
      throw new Error("Choose the mounting option again for this sign.");
    }
    return null;
  }
  return parseMountPattern(kind, choice, code, width);
}

export function parseMountPattern(kind, choice, code, width) {
  // TM/BM = distance from both side edges. S mirrors the pair inset only. TC/BC are independent.
  const match = typeof code === "string" && code.match(/^TM(0|[1-9]\d?(?:\.(?:25|5|75))?)(,TC)?,BM(0|S|[1-9]\d?(?:\.(?:25|5|75))?)(,BC)?,([PG])$/);
  if (!match || match[5] !== kind || !Number.isFinite(width) || width < 6) {
    throw new Error("Choose a valid top or bottom mounting pattern for this sign.");
  }
  const row = (amount, center) => {
    const inset = Number(amount);
    if (inset > maxInset(width)) throw new Error("The pair is too far in for this width. Choose a smaller inset.");
    return { insetInches: inset, center: Boolean(center) };
  };
  const top = row(match[1], match[2]);
  const bottom = row(match[3] === "S" ? match[1] : match[3], match[4]);
  const count = [top, bottom].reduce((n, r) => n + (r.insetInches ? 2 : 0) + Number(r.center), 0);
  if (!count) throw new Error("Select at least one mounting point on the top or bottom edge.");
  const name = (kind === "P" ? "hole" : "grommet") + (count > 1 ? "s" : "");
  const describe = (edge, r) => edge + (r.insetInches
    ? " pair " + r.insetInches + " in. from each side" + (r.center ? " + center" : "")
    : r.center ? " center" : " none");
  const label = count + " custom " + name + " · " + describe("Top", top) + " · " + describe("Bottom", bottom);
  return { choice, code, type: kind === "P" ? "hole" : "grommet", count, top, bottom, label };
}

export function aluminumOptions(handle, values, raw, width, height, units) {
  if (!isAluminum(handle)) return {};
  let inches;
  if (isBoard(handle)) {
    [inches] = boardInches(width, height, units);
  } else {
    if (!/^(?:12x18|18x12|18x24|24x18|24x36|36x24)$/.test(values.size) ||
        (raw.size != null && raw.size !== values.size)) throw new Error("Choose a listed aluminum sign size.");
    inches = Number(values.size.split("x")[0]);
  }
  const mounting = parseMount(handle, values.holespunch, values.holespunch_CUSTOM_VALUE, inches);
  return mounting ? {mounting} : {};
}

// Existing unpaid carts re-enter delivery validation without calling the catalog calculator.
export function assertAluminumCartSizes(items) {
  for (const item of items || []) {
    const draft = item.draftInput || {};
    for (const line of draft.lineItems || []) {
      const attrs = Object.fromEntries((line.customAttributes || []).map(({key, value}) => [key, value]));
      const source = String(attrs["Original Catalog URL"] || "").split(/[?#]/)[0].replace(/\/+$/, "").split("/").pop();
      const handle = source || item.productHandle || (draft.tags || []).find(isBoard);
      if (!isBoard(handle)) continue;
      const size = String(attrs["Product Size"] || attrs.Size || attrs["Banner Size"] || "");
      const m = size.match(/^\s*(\d*\.?\d+)\s*(inches|inch|in|feet|foot|ft|["″'])?\s*[x×]\s*(\d*\.?\d+)\s*(inches|inch|in|feet|foot|ft|["″'])?\s*(?:\(w\s*x\s*h\))?\s*$/i);
      const unit = u => /^(?:feet|foot|ft|')$/i.test(u) ? "feet" : "inches";
      if (!m || (m[2] && m[4] && unit(m[2]) !== unit(m[4]))) throw new Error("Reopen the board to confirm its dimensions. " + BOARD_MINIMUM);
      boardInches(m[1], m[3], unit(m[4] || m[2]));
    }
  }
}
