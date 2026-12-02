import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {storefrontCartUrl} from '../storefront-cart.mjs';

test('cart links keep the saved cart on the store domain',()=>{
  const u=new URL(storefrontCartUrl('a-synthetic-id',{added:1}));assert.equal(u.origin,'https://recognition-direct.com');assert.equal(u.pathname,'/pages/custom-order-cart');assert.equal(u.searchParams.get('cart'),'a-synthetic-id');
});
test('store cart frame preserves its cart, resizes on mobile and permits only verified checkout handoffs',async()=>{
  const id='33333333-3333-4333-8333-333333333333',handlers={},assigned=[],storage=new Map(),frame={dataset:{src:'https://checkout.recognition-direct.com/custom-order-cart?embed=1'},contentWindow:{},height:480};
  let loadingRemoved=false;
  const root={querySelector:s=>s==='[data-rd-cart-frame]'?frame:{remove(){loadingRemoved=true;}},closest:()=>({style:{}})};
  const document={querySelector:s=>s==='[data-rd-store-cart]'?root:null,createElement:()=>({}),head:{append(){}}};
  runInNewContext(await fs.readFile(new URL('../public/store-cart-frame.js',import.meta.url),'utf8'),{URL,document,location:{href:'https://recognition-direct.com/pages/custom-order-cart?cart='+id},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},history:{replaceState(){}},window:{addEventListener:(e,f)=>handlers[e]=f,location:{assign:u=>assigned.push(u)}}});
  assert.equal(new URL(frame.src).searchParams.get('cart'),id);
  const message=(data,origin='https://checkout.recognition-direct.com',source=frame.contentWindow)=>handlers.message({data,origin,source});
  message({type:'rd-custom-cart-height',cartId:id,height:1200},'https://unrelated.example');assert.equal(frame.height,480);
  message({type:'rd-custom-cart-height',cartId:id,height:1200});assert.equal(frame.height,'1200');assert.equal(storage.get('rdCustomOrderCartId'),id);assert.ok(loadingRemoved);
  message({type:'rd-custom-cart-checkout',url:'https://unrelated.example/invoices/token'});message({type:'rd-custom-cart-checkout',url:'https://recognition-direct.com/pages/unrelated'});assert.equal(assigned.length,0);
  message({type:'rd-custom-cart-checkout',url:'https://recognition-direct.com/invoices/synthetic-123'});assert.deepEqual(assigned,['https://recognition-direct.com/invoices/synthetic-123']);
});
