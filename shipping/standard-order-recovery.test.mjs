import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createCheckoutShipping,DESTINATIONS} from './checkout-shipping.mjs';
import {RIGID_SIGN_HANDLES,CONTIGUOUS_US_STATES} from './standard-order-recovery.mjs';
const contact={name:'CHECKOUT TEST ONLY',email:'sample@example.com',company:'',phone:''};
const fixture=(handle='yard-sign-and-h-stake',delivery='ship',size='12 in x 18 in',quantity=1)=>({id:'test-'+handle,status:'open',version:1,items:[{id:handle,orderId:'original-'+handle,draftInput:{tags:[handle,'proof-required',delivery],lineItems:[{title:handle,quantity,requiresShipping:true,originalUnitPriceWithCurrency:{amount:'12.00',currencyCode:'USD'},customAttributes:[{key:'Size',value:size},{key:'Delivery Method',value:delivery==='ship'?'Ship':'Pickup'},{key:'Artwork',value:'https://example.com/original.pdf'},...(handle==='dry-erase-magnet'?[{key:'Corner Style',value:'Straight Corner'}]:[])]}]}}]});
const shipping=()=>createCheckoutShipping({restoreStandardOrders:true,key:'synthetic-standard-order-key-00000000000000000',now:()=>Date.parse('2026-12-02T20:00Z'),rateTable:[],nativeEvidence:[],buildDraftInput:c=>({lineItems:c.items.flatMap(i=>i.draftInput.lineItems),tags:c.items.flatMap(i=>i.draftInput.tags),customAttributes:c.items.map(i=>({key:'Configuration ID',value:i.orderId}))})});
test('all catalog product families get one $19.95 charge without rate snapshots or package mappings',()=>{
 const products=JSON.parse(fs.readFileSync(new URL('../catalog/catalog-inventory.json',import.meta.url),'utf8').replace(/^\uFEFF/,'' )).products;
 const s=shipping();for(const product of products){const c=fixture(product.url.slice(1));const q=s.quote(c,DESTINATIONS.newyork,contact);assert.equal(q.result.shippingCents,1995,product.url);assert.equal(q.result.handlingCents,0);assert.equal(q.result.markupBasisPoints,0);}
});
test('sign, non-sign, native and mixed carts retain artwork and proof references with one flat charge',()=>{
 const s=shipping();for(const h of ['yard-sign-and-h-stake','polar-camel','name-badges','photo-id-badges','solar-placards','premier-award']){
  const c=fixture(h);c.items.push({...fixture('foamcore').items[0],id:'mixed-sign'});c.items.push({...fixture('other-native').items[0],id:'native',draftInput:{tags:['regular-item','ship'],lineItems:[{variantId:'gid://shopify/ProductVariant/123',quantity:4,customAttributes:[{key:'Personalization',value:'FICTIONAL TEST'}]}]}});
  c.shippingEstimatePreview=s.quote(c,DESTINATIONS.newyork,contact);const p=s.prepare(c,c.shippingEstimatePreview.id);
  assert.equal(p.input.shippingLine.priceWithCurrency.amount,'19.95');assert.deepEqual(p.input.lineItems,c.items.flatMap(i=>i.draftInput.lineItems));assert.equal(p.input.customAttributes.filter(a=>a.key==='Configuration ID').length,3);assert.ok(p.input.tags.includes('proof-required'));
 }
});
test('48 by 36 is shippable at the standard charge; larger rigid signs remain free pickup only',()=>{
 const s=shipping();for(const h of RIGID_SIGN_HANDLES){assert.equal(s.quote(fixture(h,'ship','48 in x 36 in'),DESTINATIONS.newyork,contact).result.shippingCents,1995);assert.throws(()=>s.quote(fixture(h,'ship','96 in x 48 in'),DESTINATIONS.newyork,contact),e=>e.code==='RIGID_PICKUP_ONLY');assert.equal(s.quote(fixture(h,'pickup-spring-valley','96 in x 48 in'),DESTINATIONS.troy,contact).result.shippingCents,0);}
 for(const h of ['magnets','reflective-car-magnet','dry-erase-magnet'])assert.equal(s.quote(fixture(h,'ship','96 in x 48 in'),DESTINATIONS.newyork,contact).result.shippingCents,1995);
});
test('normal quantities, mixed families, native pickup and destinations never multiply the charge',()=>{
 const s=shipping();for(const q of [1,2,3,4,25,50,120,500])for(const d of [DESTINATIONS.newyork,DESTINATIONS.seattle,DESTINATIONS.troy,{...DESTINATIONS.newyork,provinceCode:'ME',zip:'04631',city:'Eastport'}])assert.equal(s.quote(fixture('yard-sign-and-h-stake','ship','12" x 18"',q),d,contact).result.shippingCents,1995);
 for(const h of ['polar-camel','name-badges','solar-placards','premier-award'])assert.equal(s.quote(fixture(h,'pickup-spring-valley'),DESTINATIONS.troy,contact).result.shippingCents,0);
});
test('invalid details, conflicting delivery and stale accepted quotes still require correction',()=>{
 const s=shipping(),c=fixture();assert.throws(()=>s.quote(c,{...DESTINATIONS.newyork,zip:'bad'},contact),e=>e.code==='ADDRESS_OUTSIDE_SCOPE');
 c.items.push(fixture('polar-camel','pickup-spring-valley').items[0]);assert.throws(()=>s.quote(c,DESTINATIONS.newyork,contact),/separate|different delivery/);
 const changed=fixture();changed.shippingEstimatePreview=s.quote(changed,DESTINATIONS.newyork,contact);changed.items[0].draftInput.lineItems[0].quantity=2;assert.throws(()=>s.checked(changed),e=>e.code==='CART_CHANGED');
});
test('standard shipping covers exactly the lower 48 plus DC; excluded destinations retain pickup',()=>{
 const s=shipping();assert.equal(CONTIGUOUS_US_STATES.size,49);
 for(const provinceCode of CONTIGUOUS_US_STATES)assert.equal(s.quote(fixture(),{...DESTINATIONS.newyork,provinceCode},contact).result.shippingCents,1995);
 for(const provinceCode of ['AK','HI','PR','VI','GU','AS','MP','AA','AE','AP','FM','MH','PW','XX']){
  const d={...DESTINATIONS.newyork,provinceCode};assert.throws(()=>s.quote(fixture(),d,contact),e=>e.code==='ADDRESS_OUTSIDE_SCOPE');
  assert.equal(s.quote(fixture('yard-sign-and-h-stake','pickup-spring-valley'),DESTINATIONS.troy,contact).result.shippingCents,0);
 }
});
