import {STANDARD_SIGN_HANDLES} from './sign-standard-recovery.mjs';
import {assertCartDelivery} from '../delivery-policy.mjs';
// Flexible magnets retain their existing packing choices; the board limit is rigid-only.
export const RIGID_SIGN_HANDLES=new Set([...STANDARD_SIGN_HANDLES].filter(h=>!['magnets','reflective-car-magnet','dry-erase-magnet'].includes(h)));
const fail=(code,message)=>{throw Object.assign(new Error(message),{code,status:409});};
const methods=new Set(['ship','pickup-spring-valley','pickup-la-mesa','pickup-pine-valley']);
export const CONTIGUOUS_US_STATES=new Set(['AL','AZ','AR','CA','CO','CT','DE','DC','FL','GA','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY']);
const size=value=>{
  const m=String(value??'').trim().match(/^(\d+(?:\.\d+)?|\.\d+)\s*(inches|inch|in|ft|feet|foot|["″'])?\s*[x×]\s*(\d+(?:\.\d+)?|\.\d+)\s*(inches|inch|in|ft|feet|foot|["″'])?(?:\s*\(w\s*x\s*h\))?$/i);
  if(!m)return null;const scale=u=>/^(ft|feet|foot|')$/i.test(u??'')?12:1;
  return [Number(m[1])*scale(m[2]??m[4]),Number(m[3])*scale(m[4]??m[2])];
};
export function normalizeStandardOrderCart(cart,destination) {
  if(!cart?.id||cart.status!=='open'||!Array.isArray(cart.items)||!cart.items.length||cart.items.length>80)fail('CART_INVALID','Reopen this saved cart before continuing.');
  assertCartDelivery(cart.items);
  const deliveries=new Set(),lines=[];
  for(const item of cart.items){
    const tags=item.draftInput?.tags??[],delivery=[...new Set(tags.filter(t=>methods.has(t)))];
    if(!item.id||delivery.length!==1||!item.draftInput?.lineItems?.length)fail('DELIVERY_REQUIRED','Choose shipping or the listed pickup location for each item.');
    deliveries.add(delivery[0]);const rigid=tags.find(t=>RIGID_SIGN_HANDLES.has(t));
    for(const [index,line] of item.draftInput.lineItems.entries()){
      if(!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>10000||line.components?.length)fail('CART_INVALID','Check the saved product quantity.');
      const attrs=line.customAttributes??[],deliveryAttr=attrs.find(a=>a.key==='Delivery Method')?.value;
      if(deliveryAttr&&((delivery[0]==='ship'&&deliveryAttr!=='Ship')||(delivery[0]!=='ship'&&deliveryAttr==='Ship')))fail('DELIVERY_CONFLICT','The saved delivery choices conflict.');
      const dimensions=size(attrs.find(a=>['Product Size','Size','Banner Size','Badge Size'].includes(a.key))?.value);
      if(rigid&&delivery[0]==='ship'){
        if(!dimensions||!dimensions.every(n=>Number.isFinite(n)&&n>0))fail('PRODUCT_SIZE_UNVERIFIED','Confirm this sign size, or select Spring Valley pickup.');
        if(Math.max(...dimensions)>48||Math.min(...dimensions)>36)fail('RIGID_PICKUP_ONLY','Signs over 48 × 36 inches require pickup at 8680 Troy St., Spring Valley. Please select pickup on the product page.');
      }
      lines.push({id:item.id+':'+index,handle:rigid??tags.find(t=>!methods.has(t))??'saved-product',quantity:line.quantity,size:dimensions,requiresShipping:line.requiresShipping!==false});
    }
  }
  if(deliveries.size!==1)fail('MIXED_DELIVERY','Choose shipping for the complete cart, or place separate orders for each pickup location.');
  if(deliveries.has('ship')&&(destination?.countryCode!=='US'||!CONTIGUOUS_US_STATES.has(destination?.provinceCode)))fail('ADDRESS_OUTSIDE_SCOPE','Standard shipping is available to the 48 contiguous U.S. states and Washington, DC. Alaska, Hawaii, U.S. territories and military addresses are outside this shipping area. Free Spring Valley pickup remains available.');
  return {id:cart.id,delivery:[...deliveries][0],destination,lines,native:[],drinkware:[],heldStock:false};
}
export function standardOrderResult(cart) {
  const pickup=cart.delivery!=='ship';
  return {state:pickup?'pickup':'estimated',delivery:cart.delivery,shippingCents:pickup?0:1995,
    markupBasisPoints:0,handlingCents:0,parcels:[],rateSource:'standard-order-rate'};
}
