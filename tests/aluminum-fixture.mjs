// Exercise the actual catalog and custom-cart handlers with no disk writes,
// contact details, external network access, persisted orders or Shopify calls.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {aluminumOptions, isAluminum} from '../aluminum-options.mjs';
import {boardMagnetOptions,supported} from '../board-magnet-options.mjs';
import {assertCartDelivery,validateDeliveryMethod,SPRING_VALLEY_PICKUP_LABEL} from '../delivery-policy.mjs';
import {customCartReviewLines} from '../custom-cart-review.mjs';
import {normalizeStandardOrderCart,standardOrderResult} from '../shipping/standard-order-recovery.mjs';
import {bannerOrderSource} from '../banner-order-source.mjs';

const text=fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
const catalog=JSON.parse(fs.readFileSync(new URL('../catalog/catalog-inventory.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const panelProducts=new Map(catalog.products.filter(p=>isAluminum(p.url.slice(1))||supported(p.url.slice(1))).map(p=>[p.url.slice(1),p]));
const extract=(start,end)=>{
 const a=text.indexOf(start),b=text.indexOf(end,a+1);
 assert(a>=0&&b>a,start);
 return text.slice(a,b)+'\n';
};
const handlers=new vm.Script(
 extract('const CATALOG_PRICE_OVERRIDES =','const DEFAULT_NAME_BADGE_BASE_PRICE_BREAKS =')+
 extract('function cleanText(','function escapeHtml(')+
 extract('function field(','function premierAwardTier(')+
 extract('function productHandle(','async function handleNameBadgePrice(')+
 extract('const SHIPPING_GROUPS =','function classifyPremierAwardShipping(')+
 extract('async function handleCatalogCheckout(','async function handleNameBadgeCheckout(')
);
export function sandbox(form,each=16){
 const sink={quotes:0,uploads:0,writes:0,cartCalls:0};
 const c=vm.createContext({
   aluminumOptions,boardMagnetOptions,assertCartDelivery,validateDeliveryMethod,SPRING_VALLEY_PICKUP_LABEL,bannerOrderSource,
   requestFormData:async()=>form,catalogByHandle:panelProducts,ALLOWED_ORIGINS:new Set(),corsHeaders:()=>({}),
   json:(_r,status,body)=>({status,body}),
   saveUpload:async file=>{if(!file?.size)return '';sink.uploads++;return 'private-preview/'+file.name},
   writeFile:async(path,content)=>{sink.writes++;sink.record=JSON.parse(content)},
   buildBannerDesignAttributes:()=>[],buildYouthSportsBannerPrompt:()=>'',
   randomUUID:()=>'PRIVATE-SAMPLE',join:(...p)=>p.join('/'),ORDER_DIR:'memory-only',
   PICKUP_TAX_ADDRESS:{address1:'8680 Troy St.',city:'Spring Valley',zip:'91977',countryCode:'US',provinceCode:'CA',company:'Private sample'},
   addCustomOrderToCart:async(_req,_res,record,draftInput,summary)=>{
      sink.cartCalls++;
      sink.item=JSON.parse(JSON.stringify({id:'PRIVATE-ITEM',productHandle:record.productHandle,draftInput,summary}));
      return sink.item;
   }
 });
 handlers.runInContext(c);
 // Reuse the verified final unit price, never reprice or contact a live order endpoint.
 c.catalogUnitPrice=async(product,qty,input)=>{
   sink.quotes++;sink.toQuote={...input.values};
   if(!(each>0))throw Error('A verified price is required.');
   return each;
 };
 const req={headers:{}};
 return {sink,readProduct:async h=>(await c.handleCatalogProduct(req,{},{searchParams:new URLSearchParams({handle:h})})).body,
   price:()=>c.handleCatalogPrice(req,{}),checkout:()=>c.handleCatalogCheckout(req,{})};
}
export function reviewItems(items,state='CA'){
 const cart={id:'PRIVATE-CART',status:'open',items};
 const normalized=normalizeStandardOrderCart(cart,{countryCode:'US',provinceCode:state});
 return {lines:items.flatMap(customCartReviewLines),...standardOrderResult(normalized)};
}
export async function sample(fields, each, artName=''){
 const form=new FormData();
 for(const key of ['product_handle','order_quantity','width','height','units','catalog_options','delivery_method']){
   const v=fields.get(key); if(v!=null)form.set(key,v);
 }
 form.set('email','private@example.invalid');
 if(artName)form.set('artwork',new File(['attachment marker only'],artName,{type:'application/pdf'}));
 const s=sandbox(form,each),price=await s.price();
 const item=await s.checkout();
 return {price:price.body,cart:reviewItems([item]),sink:s.sink};
}
