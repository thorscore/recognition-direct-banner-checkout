import test from "node:test";
import assert from "node:assert/strict";
import {products, boardMagnetOptions, inches, readPlacement} from "../board-magnet-options.mjs";
import {sample, sandbox, reviewItems} from "./aluminum-fixture.mjs";

function order(handle, options = {}, width = 24, height = 18, units = "inches", delivery = "ship") {
  const fd = new FormData();
  for (const [k,v] of Object.entries({
    product_handle: handle, width, height, units, order_quantity: 1, delivery_method: delivery,
    email: "sample@example.invalid", catalog_options: JSON.stringify(options)
  })) fd.set(k,String(v));
  return fd;
}
const pickup = "pickup-spring-valley";
async function invalid(f) {
  const {sink,price,checkout} = sandbox(f);
  await assert.rejects(price);
  await assert.rejects(checkout);
  assert.deepEqual(sink,{quotes:0,uploads:0,writes:0,cartCalls:0});
}
function assertPrice(result,shipping) {
  assert.equal(result.cart.shippingCents,shipping);
  assert.equal(result.cart.markupBasisPoints,0);
  assert.equal(result.cart.handlingCents,0);
  assert.equal(result.sink.cartCalls,1);
  assert.equal(result.sink.writes,1);
  assert.equal(result.sink.record.totalPrice,result.price.totalPrice);
}
test("the feature applies only to the three new products",()=>{
  assert.deepEqual(Object.keys(products).sort(),["foamcore","magnets","pvc-board"]);
  for (const h of ["dry-erase-magnet","aluminum-sign","coroplast","yard-sign-and-h-stake","foam-core","toString"]) {
    assert.deepEqual(boardMagnetOptions(h,{},3,1,"inches"),{});
  }
});
for (const handle of Object.keys(products)) {
  const short = handle === "magnets" ? 36 : 48;
  test(handle+" enforces both dimensions in the quote and cart handlers",async()=>{
    for(const [w,h,u] of [[5.99,6],[6,5.99],[0,6],[6,-1],[1,6],[5.75,8],[6,5.75],[0.49,1,"feet"],[1,.25,"feet"],[12,12,"cm"],[short+.25,80],[80,short+.25],[96.25,6],[6,97],[8.1,2,"feet"],[1,8.1,"feet"]]){
      await invalid(order(handle,{},w,h,u));
    }
    for(const [w,h,u] of [[6,6],[6,6.25],[.5,.5,"feet"],[4,3,"feet"],[3,4,"feet"],[48,36],[36,48]]) {
      const result=await sample(order(handle,{},w,h,u),16,"sample.pdf");
      assertPrice(result,1995);
      const factor=u==="feet"?12:1;
      assert.equal(result.sink.toQuote._size,(w*factor)+"x"+(h*factor));
      assert.equal(result.cart.lines[0].details.find(r=>r.label==="Artwork").value,"Attached");
      assert.equal(result.sink.uploads,1);
    }
    for(const [w,h] of [[short,96],[96,short]]) assert.deepEqual(inches(handle,w,h,"inches"),[w,h]);
  });
  test(handle+" keeps pickup free and applies the rigid limit only to boards",async()=>{
    const flexible=handle==="magnets";
    for(const [w,h] of [[24,18],[36,48],[48,36],[49,36],[36,49],[36,96],[96,36],...(flexible?[]:[[36.25,48],[48,36.25],[37,37],[96,48],[48,96]])]){
      const result=await sample(order(handle,{},w,h,"inches",pickup),20);
      assertPrice(result,0);
      assert.match(result.cart.lines[0].delivery,/Spring Valley/);
      const ship=sample(order(handle,{},w,h),20);
      if (!flexible&&(Math.max(w,h)>48||Math.min(w,h)>36))await assert.rejects(ship,{code:"RIGID_PICKUP_ONLY"});
      else assertPrice(await ship,1995);
    }
  });
  test(handle+" rejects wrong materials, finish and unsupported options",async()=>{
    const opts=handle==="magnets"?[{sides:"2"},{cornerstyle:"1/4"},{grommet:"C"}]:[{sides:"3"},{cornerstyle:"S"}];
    if(handle==="foamcore")opts.push({grommet:"C"},{grommet_CUSTOM_VALUE:"TM1,BMS,G"});
    for(const v of [...opts,{material:"wood"},{print:"latex"}])await invalid(order(handle,v));
  });
}
test("PVC lists all four priced choices and carries exact positions to the shop",async()=>{
  const handle="pvc-board";
  const c=await sandbox(order(handle)).readProduct(handle);
  const keys=Array.from(c.attrs.find(a=>a.key==="grommet").options,o=>o.key);
  assert.deepEqual(keys.sort(),["0","C","CT","custom_grommets"].sort());
  for (const side of ["1","2"]) {
    for (const grommet of ["0","C","CT"]) {
      const r=await sample(order(handle,{sides:side,grommet}),23.1,"sample.pdf");
      assertPrice(r,1995);
      assert(!r.sink.record.pvcMounting);
      assert.equal(r.sink.toQuote.grommet,grommet);
      assert.equal(r.sink.toQuote.sides,side);
    }
    for (const [code,count,top,bottom] of [["TM0,TC,BM0,G",1,0,0],["TM1.25,BM0,BC,G",3,1.25,0],["TM2,TC,BMS,G",5,2,2],["TM1.5,TC,BM1.75,BC,G",6,1.5,1.75],["TM0,BM0,BC,G",1,0,0]]) {
      const opts={sides:side,grommet:"custom_grommets",grommet_CUSTOM_VALUE:code};
      const result=await sample(order(handle,opts,2,1.5,"feet"),24.2,"custom.pdf");
      const {sink,cart}=result,record=sink.record.pvcMounting;
      assertPrice(result,1995);
      assert.equal(record.code,code);assert.equal(sink.toQuote.grommet_CUSTOM_VALUE,code);
      assert.equal(record.type,"grommet");assert.equal(record.count,count);
      assert.equal(record.top.insetInches,top);assert.equal(record.bottom.insetInches,bottom);
      assert.deepEqual(cart.lines[0].details.filter(d=>d.label==="Grommets"),[{label:"Grommets",value:record.label}]);
      assert.equal(sink.item.draftInput.lineItems[0].customAttributes.find(x=>x.key==="Grommets").value,record.label);
    }
  }
});
test("PVC rejects incomplete patterns, unsupported holes and stale or impossible placements",async()=>{
  const make=(grommet,grommet_CUSTOM_VALUE)=>order("pvc-board",{grommet,grommet_CUSTOM_VALUE});
  for(const code of [undefined,null,"","TM0,BM0,G","TM0,BMS,G","TM0.75,BMS,G","TM1.1,BMS,G","TM2.567,BMS,G","TM22,BM1,G","TM2,BM12,G","TM1,BM2,P","TM1,BMS,G,TC","TM1,TC,TC,BMS,G",12,["TM1,BMS,G"]]){
    await invalid(make("custom_grommets",code));
  }
  for (const type of ["0","CT","C","custom_hole_punch","holes"])await invalid(make(type,"TM1,BMS,G"));
  await invalid(make("custom_hole_punch","TM1,BMS,P"));
  assert.throws(()=>readPlacement("pvc-board",{grommet:"custom_grommets",grommet_CUSTOM_VALUE:"TM2.25,BMS,G"},6));
});
test("car magnet straight or half-inch round finish stays visible on the saved item",async()=>{
  for(const cornerstyle of ["R","S"]){
    const r=await sample(order("magnets",{cornerstyle}),23.94,"sample.pdf");
    assertPrice(r,1995);
    assert.equal(r.sink.toQuote.cornerstyle,cornerstyle);
    assert.match(r.cart.lines[0].details.find(d=>d.label==="Corner Style").value,cornerstyle==="S"?/Straight/:/1\/2.*Round/);
  }
});
test("mixed cart charges one $19.95 fee with no markup, or zero for pickup",async()=>{
  for(const delivery of ["ship",pickup]){
    const list=[];
    for (const h of [...Object.keys(products),"aluminum-sign"]) list.push((await sample(order(h,{},24,18,"inches",delivery),24)).sink.item);
    for(const region of ["CA","NY","DC"]){
      const result=reviewItems(list,region);
      assert.equal(result.shippingCents,delivery==="ship"?1995:0);
      assert.equal(result.markupBasisPoints+result.handlingCents,0);
    }
    if (delivery==="ship")for(const state of ["AK","HI"])assert.throws(()=>reviewItems(list,state),{code:"ADDRESS_OUTSIDE_SCOPE"});
  }
});
