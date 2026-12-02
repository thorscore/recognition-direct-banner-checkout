// Temporary restoration of the retained standard sign rate. No carrier markup.
export const STANDARD_SIGN_CENTS = 1995;
export const STANDARD_SIGN_HANDLES = new Set([
  'coroplast','yard-sign-and-h-stake','foamcore','pvc-board','styrene','gatorfoam',
  'aluminum-sign','aluminum-sandwich-board','reflective-aluminum-sign',
  'reflective-coroplast','reflective-aluminum-sandwich-board','magnets',
  'reflective-car-magnet','dry-erase-magnet','dry-erase-coroplast',
  'dry-erase-foamcore','dry-erase-pvc-board','dry-erase-aluminum-sandwich-board',
  'acrylic-prints'
]);
export function standardSignRecovery(cart) {
  if (cart.native.length || cart.drinkware.length || cart.heldStock || !cart.lines.length ||
      !cart.lines.every(l => STANDARD_SIGN_HANDLES.has(l.handle))) return null;
  for (const line of cart.lines) {
    if (!Array.isArray(line.size) || line.size.length !== 2 ||
        !line.size.every(n => Number.isFinite(n) && n > 0)) return null;
    const [long,short] = [...line.size].sort((a,b)=>b-a);
    if (long > 48 || short > 36) throw Object.assign(new Error('Signs over 48 × 36 inches require pickup at 8680 Troy St., Spring Valley.'), {code:'RIGID_PICKUP_ONLY',status:409});
    if (long === 48 && short === 36) return null; // Existing packing-confirmation exception.
  }
  return {state:'estimated',delivery:'ship',shippingCents:STANDARD_SIGN_CENTS,
    markupBasisPoints:0,handlingCents:0,parcels:[],rateSource:'temporary-standard-sign-rate'};
}
