import test from 'node:test';
import assert from 'node:assert/strict';
import {createCheckoutShipping,DESTINATIONS} from './checkout-shipping.mjs';
import {STANDARD_SIGN_HANDLES} from './sign-standard-recovery.mjs';
const contact={name:'CHECKOUT TEST ONLY',email:'checkout-test@example.invalid',company:'',phone:''};
function fixture(handle='coroplast',size='12 in x 18 in',quantity=1,delivery='ship') {
  return {id:'test-sign-cart',version:1,status:'open',items:[{id:'test-sign',orderId:'original-config',draftInput:{tags:['catalog-configuration','proof-required',handle,delivery],lineItems:[{title:handle,quantity,requiresShipping:true,originalUnitPriceWithCurrency:{amount:'13.98',currencyCode:'USD'},customAttributes:[{key:'Product Size',value:size},{key:'Delivery Method',value:delivery==='ship'?'Ship':'Pickup at 8680 Troy St.'},{key:'Artwork',value:'https://example.invalid/original.pdf'},{key:'Notes',value:'Do not produce; fictional test'}]}]}}]};
}
function shipping(restoreStandardSigns=true) {return createCheckoutShipping({restoreStandardSigns,key:'test-standard-sign-recovery-key-0000000000000',rateTable:[],nativeEvidence:[],now:()=>Date.parse('2026-12-02T20:00Z'),buildDraftInput:c=>({tags:c.items.flatMap(i=>i.draftInput.tags),lineItems:c.items.flatMap(i=>i.draftInput.lineItems),customAttributes:[{key:'Configuration ID',value:'original-config'},{key:'Proof Required',value:'Yes'}]})});}
test('all 19 sign families and normal quantities get the retained $19.95, with no expired-rate gate',()=>{
  const s=shipping();for(const h of STANDARD_SIGN_HANDLES)for(const size of ['12 in x 18 in','18 in x 24 in','24 in x 36 in','36 in x 24 in'])for(const quantity of [1,2,12,25,50,120]){
    const c=fixture(h,size,quantity),q=s.quote(c,DESTINATIONS.newyork,contact);assert.equal(q.result.shippingCents,1995);assert.equal(q.result.handlingCents,0);assert.equal(q.result.markupBasisPoints,0);c.shippingEstimatePreview=q;
    const prepared=s.prepare(c,q.id);assert.equal(prepared.input.shippingLine.priceWithCurrency.amount,'19.95');assert.deepEqual(prepared.input.lineItems,c.items[0].draftInput.lineItems);assert.equal(prepared.input.customAttributes.find(a=>a.key==='Configuration ID').value,'original-config');assert.ok(prepared.input.tags.includes('proof-required'));
  }
});
test('mixed sign configurations share one flat fallback and free Troy pickup includes oversized signs',()=>{
  const s=shipping(),c=fixture();const second=fixture('reflective-aluminum-sign','18 in x 24 in',3).items[0];second.id='second';c.items.push(second);assert.equal(s.quote(c,DESTINATIONS.newyork,contact).result.shippingCents,1995);
  for(const h of STANDARD_SIGN_HANDLES)for(const size of ['12 in x 18 in','48 in x 36 in','96 in x 48 in'])assert.equal(s.quote(fixture(h,size,2,'pickup-spring-valley'),DESTINATIONS.troy,contact).result.shippingCents,0);
});
test('maximum-size packing holds, oversized shipping, bad details, changed carts and quote tampering remain protected',()=>{
  const s=shipping();assert.throws(()=>s.quote(fixture('coroplast','48 in x 36 in'),DESTINATIONS.newyork,contact),e=>e.code==='SHIPPING_QUOTE_REQUIRED');
  assert.throws(()=>s.quote(fixture('coroplast','60 in x 40 in'),DESTINATIONS.newyork,contact),e=>e.code==='RIGID_PICKUP_ONLY');
  assert.throws(()=>s.quote(fixture(),{...DESTINATIONS.newyork,zip:'bad'},contact),e=>e.code==='ADDRESS_OUTSIDE_SCOPE');
  const c=fixture();c.shippingEstimatePreview=s.quote(c,DESTINATIONS.newyork,contact);c.items[0].draftInput.lineItems[0].quantity=2;assert.throws(()=>s.checked(c),e=>e.code==='CART_CHANGED');
  c.shippingEstimatePreview=s.quote(c,DESTINATIONS.newyork,contact);c.shippingEstimatePreview.result.shippingCents=0;assert.throws(()=>s.checked(c),e=>e.code==='SHIPPING_INVALID');
});
test('rollback switch and unrelated/mixed-product carts retain original quote policy',()=>{
  assert.throws(()=>shipping(false).quote(fixture(),DESTINATIONS.newyork,contact),e=>e.code==='SHIPPING_QUOTE_REQUIRED');
  const c=fixture();const banner=fixture('13oz-vinyl-banner','24 in x 36 in').items[0];banner.id='banner';c.items.push(banner);
  assert.throws(()=>shipping().quote(c,DESTINATIONS.newyork,contact),e=>e.code==='SHIPPING_QUOTE_REQUIRED');
  assert.throws(()=>shipping().quote(fixture('unknown-product'),DESTINATIONS.newyork,contact),e=>e.code==='FAMILY_UNSUPPORTED');
});
