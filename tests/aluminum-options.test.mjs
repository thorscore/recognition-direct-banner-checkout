import test from 'node:test';
import assert from 'node:assert/strict';
import {assertAluminumCartSizes,isBoard,parseMount,GLOSS_LABEL} from '../aluminum-options.mjs';
import {sandbox,reviewItems,sample} from './aluminum-fixture.mjs';

const products = {
 'aluminum-sign':['custom'],
 'reflective-aluminum-sign':['custom'],
 'aluminum-sandwich-board':['custom1','custom2'],
 'reflective-aluminum-sandwich-board':['custom_holes','custom_grommets'],
 'dry-erase-aluminum-sandwich-board':['custom1','custom2']
};
const fields=(h,options={},w=24,t=18,u='inches',delivery='ship')=>{
 const f=new FormData();
 for(const [k,v] of Object.entries({product_handle:h,order_quantity:1,width:w,height:t,units:u,catalog_options:JSON.stringify(options),delivery_method:delivery,email:'sample@example.invalid'}))f.set(k,v);
 return f;
};
const rejectBeforeQuote=async f=>{
 const {sink,price,checkout}=sandbox(f);
 await assert.rejects(price);await assert.rejects(checkout);
 assert.deepEqual(sink,{quotes:0,uploads:0,writes:0,cartCalls:0});
};
for(const [h,custom] of Object.entries(products)){
 test(h+' defaults and standard mounting patterns',async()=>{
   const p=await sandbox(fields(h)).readProduct(h);
   assert.equal(p.hasCustomSize,isBoard(h));
   assert.deepEqual(Array.from(p.attrs.find(a=>a.key==='holespunch').options.filter(o=>o.key.startsWith('custom')),o=>o.key),custom);
   if(h==='aluminum-sign')assert.equal(p.attrs.find(a=>a.key==='lamination').options[0].label,GLOSS_LABEL);
   for(const choice of ['0','TL;TR','TL;TR;BL;BR','TC;BC']){
     const saved=await sample(fields(h,{holespunch:choice}),25);
     assert(!saved.sink.record.aluminumMounting);
     assert.equal(saved.cart.shippingCents,1995);
     assert.equal(saved.cart.markupBasisPoints+saved.cart.handlingCents,0);
   }
   await rejectBeforeQuote(fields(h,{holespunch:'0',holespunch_CUSTOM_VALUE:'TM1,BMS,P'}));
   await rejectBeforeQuote(fields(h,{holespunch:'_v1'}));
   if(!isBoard(h))await rejectBeforeQuote(fields(h,{size:'6x6'}));
 });
 for(const choice of custom){
   const kind=['custom2','custom_grommets'].includes(choice)?'G':'P';
   test(h+' '+choice+' precise in quote, shop record, cart and pickup',async()=>{
     for(const [code,count,top,bottom] of [['TM0,TC,BM0',1,0,0],['TM1.25,BM0,BC',3,1.25,0],['TM2,TC,BMS',5,2,2],['TM1.5,TC,BM1.75,BC',6,1.5,1.75],['TM0,BM0,BC',1,0,0]]){
      const pattern=code+','+kind;
      const selection={holespunch:choice,holespunch_CUSTOM_VALUE:pattern};
      const saved=await sample(fields(h,selection),19,'sample.pdf');
      const a=saved.sink.record.aluminumMounting;
      assert.equal(a.count,count);assert.equal(a.top.insetInches,top);assert.equal(a.bottom.insetInches,bottom);
      assert.equal(a.code,pattern);assert.equal(saved.sink.toQuote.holespunch_CUSTOM_VALUE,pattern);
      assert.equal(a.type,kind==='G'?'grommet':'hole');
      assert.deepEqual(saved.cart.lines[0].details.filter(d=>d.label==='Holes Punch'),[{label:'Holes Punch',value:a.label}]);
      assert.equal(saved.cart.lines[0].details.find(d=>d.label==='Artwork').value,'Attached');
      assert.equal(saved.cart.shippingCents,1995);assert.equal(saved.sink.record.totalPrice,19);
      const pickup=await sample(fields(h,selection,24,18,'inches','pickup-spring-valley'),19);
      assert.equal(pickup.cart.shippingCents,0);assert.match(pickup.cart.lines[0].delivery,/Spring Valley/);
     }
   });
   test(h+' '+choice+' malformed, mismatched, stale, incomplete or impossible data',async()=>{
    for(const code of [undefined,null,'','TM0,BM0,'+kind,'TM0,BMS,'+kind,'TM0.75,BMS,'+kind,'TM1.1,BMS,'+kind,'TM2.567,BMS,'+kind,'TM22,BM1,'+kind,'TM2,BM15,'+kind,'TM1,BM2,'+(kind==='G'?'P':'G'),'TM1,BMS,'+kind+',TC','TM1,TC,TC,BMS,'+kind,12,['TM1,BMS,'+kind]]){
      await rejectBeforeQuote(fields(h,{holespunch:choice,holespunch_CUSTOM_VALUE:code}));
    }
    const invalidKey=h.startsWith('reflective-aluminum-sandwich')?'custom1':'custom_holes';
    await rejectBeforeQuote(fields(h,{holespunch:invalidKey,holespunch_CUSTOM_VALUE:'TM1,BMS,P'}));
    assert(parseMount(h,choice,'TM2,BMS,'+kind,6));
    assert.throws(()=>parseMount(h,choice,'TM2.25,BMS,'+kind,6));
    assert(parseMount(h,choice,'TM2.25,BMS,'+kind,6.5));
   });
 }
 if(!isBoard(h))continue;
 test(h+' enforces minimum at price, add, saved cart and delivery',async()=>{
   for(const [w,t,u] of [[3,4],[6,5.99],[5.99,6],[5.75,48],[12,5.75],[0.499,1,'feet'],[.5,.25,'feet'],[6,6,'cm']]){
    await rejectBeforeQuote(fields(h,{},w,t,u));
    if(u==='cm')continue;
    const unit=u==='feet'?'ft':'in';
    const size=w+' '+unit+' x '+t+' '+unit;
    const item={id:'old',draftInput:{tags:[h,'ship'],lineItems:[{quantity:1,customAttributes:[{key:'Product Size',value:size}]}]}};
    assert.throws(()=>reviewItems([item]),/Minimum size/);
    item.draftInput.tags=['pickup-spring-valley'];item.draftInput.lineItems[0].customAttributes.push({key:'Original Catalog URL',value:'https://recognition-direct.bs.run/'+h});
    assert.throws(()=>reviewItems([item]),/Minimum size/);
   }
   for(const [w,t,u] of [[.5,.5,'feet'],[6,6],[6,6.25],[36,48],[48,36]]){
     const f=fields(h,{},w,t,u);
     const saved=await sample(f,16);assert.equal(saved.cart.shippingCents,1995);
     const inches=u==='feet'?12:1;assert.equal(saved.sink.toQuote._size,w*inches+'x'+t*inches);
   }
   for(const [w,t] of [[36,48.25],[49,36],[37,37],[96,48],[48,96]]){
     await assert.rejects(sample(fields(h,{},w,t),16),{code:'RIGID_PICKUP_ONLY'});
     assert.equal((await sample(fields(h,{},w,t,'inches','pickup-spring-valley'),16)).cart.shippingCents,0);
   }
 });
}
test('does not disturb other saved items or add shipping twice',async()=>{
 assert.doesNotThrow(()=>assertAluminumCartSizes([{productHandle:'coroplast',draftInput:{lineItems:[{customAttributes:[{key:'Size',value:'3 x 4'}]}]}}]));
 const items=[];
 for(const h of Object.keys(products))items.push((await sample(fields(h),25)).sink.item);
 for(const state of ['CA','NY','DC'])assert.equal(reviewItems(items,state).shippingCents,1995);
 for(const state of ['AK','HI'])assert.throws(()=>reviewItems(items,state),{code:'ADDRESS_OUTSIDE_SCOPE'});
});
