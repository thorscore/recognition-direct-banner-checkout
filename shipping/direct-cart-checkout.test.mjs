import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {gzipSync} from 'node:zlib';
import {cartCheckout} from './cart-checkout.mjs';
import {DESTINATIONS,localDate} from './checkout-shipping.mjs';

test('standard carts reach secure checkout in one submission and keep old quote requests out of the flow',async t=>{
  const carts=new Map(),sent=[];let service,counter=0;
  const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1');await service.checkout(req,res,u);}catch(e){res.writeHead(e.status??500);res.end(e.code??e.message);}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  const base='http://127.0.0.1:'+server.address().port;
  const before={file:process.env.SHIPPING_RATE_SNAPSHOT_FILE,gzip:process.env.SHIPPING_RATE_SNAPSHOT_GZIP},date=localDate(Date.now());
  delete process.env.SHIPPING_RATE_SNAPSHOT_FILE;
  process.env.SHIPPING_RATE_SNAPSHOT_GZIP=gzipSync(JSON.stringify({schema:'rd-shopify-shipping-snapshot.v1',id:'synthetic-only',nativeEvidence:[],observations:[{id:'synthetic-observation',originZip:'91977',observedOn:date,packageIn:[32,22,4],packedWeightLb:8,sourceReference:'synthetic-test-fixture',destinationZip:'10018',rates:[{carrier:'UPS',service:'Ground',cents:1200}]}],rateTable:[{id:'synthetic-rate',origin:'rd-troy',originAddress:{zip:'91977'},rateSource:'Shopify Shipping',currency:'USD',validation:'passed',baseCents:1200,evidenceIds:['synthetic-observation'],observedOn:date,expiresOn:date,packageIn:[32,22,4],maxWeightLb:8,region:'east',packageKey:'panel-small'}]})).toString('base64');
  service=cartCheckout({base,key:'synthetic-direct-checkout-test-key-000000000000',restoreStandardOrders:true,
    read:async id=>structuredClone(carts.get(id)),write:async c=>carts.set(c.id,structuredClone(c)),
    buildDraftInput:c=>({tags:['proof-required'],customAttributes:c.items.map(i=>({key:'Configuration ID',value:i.id})),lineItems:c.items.flatMap(i=>i.draftInput.lineItems)}),
    transport:async input=>{sent.push(structuredClone(input));return {id:'gid://shopify/DraftOrder/'+(1000+sent.length),invoiceUrl:'https://recognition-direct.com/invoices/synthetic-test-'+sent.length};}});
  for(const [name,value] of [['SHIPPING_RATE_SNAPSHOT_FILE',before.file],['SHIPPING_RATE_SNAPSHOT_GZIP',before.gzip]])if(value===undefined)delete process.env[name];else process.env[name]=value;
  const fixture=(delivery='ship',size='12 in x 18 in')=>{
    const c={id:'synthetic-cart-'+(++counter),status:'open',version:1,shippingReview:{id:'old-request',code:'SHIPPING_REVIEW_PENDING',message:'Old quote requested'},items:[{id:'sign',draftInput:{tags:['yard-sign-and-h-stake',delivery],lineItems:[{title:'Synthetic sign',quantity:1,requiresShipping:true,originalUnitPriceWithCurrency:{amount:'12.00',currencyCode:'USD'},customAttributes:[{key:'Size',value:size},{key:'Artwork',value:'https://example.com/synthetic-original.pdf'}]}]}}]};carts.set(c.id,c);return c;
  };
  async function submit(c,extra={}){
    const p=service.panel(c,{embedded:true}),csrf=p.match(/name="shipping_csrf" value="([a-f0-9]+)"/)[1];
    return fetch(base+'/api/custom-order-cart/checkout?cart='+c.id,{method:'POST',redirect:'manual',headers:{origin:base,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...DESTINATIONS.newyork,name:'SYNTHETIC TEST ONLY',email:'sample@example.com',shipping_csrf:csrf,checkout_details:'1',store_frame:'1',...extra})});
  }
  await t.test('a stale request does not block a sign or show a quote calculation button',async()=>{
    const c=fixture(),p=service.panel(c);
    assert.doesNotMatch(p,/Shipping quote requested|Recheck shipping quote|>Calculate shipping</);
    assert.equal((p.match(/Continue to secure checkout/g)||[]).length,1);
    assert.equal(service.line(c).priceWithCurrency.amount,'19.95');
    const r=await submit(c);assert.equal(r.status,200);assert.match(await r.text(),/rd-custom-cart-checkout/);
    assert.equal(sent.at(-1).shippingLine.priceWithCurrency.amount,'19.95');assert.deepEqual(sent.at(-1).lineItems,c.items[0].draftInput.lineItems);assert.ok(sent.at(-1).tags.includes('proof-required'));
    assert.equal(carts.get(c.id).shippingReview,undefined);
  });
  await t.test('mixed quantities still charge $19.95 once',async()=>{
    const c=fixture();c.items.push({id:'award',draftInput:{tags:['premier-award','ship'],lineItems:[{title:'Synthetic award',quantity:4,requiresShipping:true,originalUnitPriceWithCurrency:{amount:'10.00',currencyCode:'USD'}}]}});carts.set(c.id,c);
    assert.equal((await submit(c)).status,200);assert.equal(sent.at(-1).shippingLine.priceWithCurrency.amount,'19.95');assert.equal(sent.at(-1).lineItems.length,2);assert.equal(sent.at(-1).customAttributes.filter(a=>a.key==='Configuration ID').length,2);
  });
  await t.test('Spring Valley and existing banner pickup remain free',async()=>{
    for(const delivery of ['pickup-spring-valley','pickup-la-mesa','pickup-pine-valley']){
      const c=fixture(delivery,delivery==='pickup-spring-valley'?'60 in x 40 in':'12 in x 18 in');
      if(delivery!=='pickup-spring-valley')c.items[0].draftInput.tags=['13oz-vinyl-banner',delivery];
      carts.set(c.id,c);assert.equal((await submit(c)).status,200);assert.equal(sent.at(-1).shippingLine.priceWithCurrency.amount,'0.00');assert.ok(sent.at(-1).customAttributes.some(a=>a.key==='Shipping Delivery'&&a.value===delivery));
    }
  });
  await t.test('oversize and excluded destinations return to the same embedded cart without creating a draft',async()=>{
    for(const [size,extra,code] of [['60 in x 40 in',{},'RIGID_PICKUP_ONLY'],['12 in x 18 in',{provinceCode:'HI',zip:'96813'},'ADDRESS_OUTSIDE_SCOPE'],['12 in x 18 in',{zip:'bad'},'ADDRESS_OUTSIDE_SCOPE']]){
      const c=fixture('ship',size),before=sent.length,r=await submit(c,extra);assert.equal(r.status,303);assert.match(r.headers.get('location'),/&embed=1#rd-shipping-result$/);assert.equal(carts.get(c.id).shippingReview.code,code);assert.equal(sent.length,before);
    }
  });
  await t.test('duplicate submissions resume the same checkout and do not create two drafts',async()=>{
    const c=fixture(),before=sent.length;
    assert.equal((await submit(c)).status,200);assert.equal((await submit(c)).status,200);assert.equal(sent.length,before+1);
  });
  await t.test('empty carts never display contacts, checkout or old shipping requests',()=>{
    const c=fixture();c.items=[];assert.equal(service.panel(c),'');assert.equal(service.line(c),null);
  });
});
