import {createHmac,timingSafeEqual} from 'node:crypto';
import {shippingRuntime} from './runtime.mjs';
import {checkoutCoordinator} from './checkout-state.mjs';
import {normalizeStandardOrderCart,standardOrderResult} from './standard-order-recovery.mjs';
import {DESTINATIONS} from './checkout-shipping.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>'$'+(c/100).toFixed(2);
const recoverableShippingErrors=new Set(['SHIPPING_REVIEW_PENDING','ADDRESS_REQUIRED','ADDRESS_OUTSIDE_SCOPE','CONTACT_REQUIRED','CONTACT_INVALID','FAMILY_UNSUPPORTED','NATIVE_PACKAGE_UNSUPPORTED','PRODUCT_SIZE_UNVERIFIED','PRODUCT_AMBIGUOUS','DELIVERY_REQUIRED','DELIVERY_CONFLICT','MIXED_DELIVERY','PICKUP_LOCATION_INVALID','HELD_STOCK_RELEASE_REQUIRED','RIGID_PICKUP_ONLY','CART_INVALID']);
function shippingResult(review,q,pickup){
  const start=(state,role)=>`<div id="rd-shipping-result" class="shipping-result" data-shipping-state="${state}" role="${role}" tabindex="-1" aria-live="polite">`;
  if(review?.id)return start('review','status')+'<h3>Shipping quote requested</h3><p>We need to confirm shipping for this cart before you pay.</p><p>Your cart and shipping request are saved. After the shipping amount is confirmed, select <strong>Recheck shipping quote</strong>.</p><p>Questions? <a href="tel:+16194650055">Call (619) 465-0055</a>.</p></div>';
  if(review){const title=review.code==='RIGID_PICKUP_ONLY'?'Pickup required':/^(CONTACT_|ADDRESS_REQUIRED)/.test(review.code??'')?'Check delivery details':'Shipping confirmation needed';return start('error','alert')+`<h3>${title}</h3><p>${esc(review.message)}</p><p>Check the order and delivery details above, or contact us for help. <a href="tel:+16194650055">Call (619) 465-0055</a>.</p></div>`;}
  if(q)return start('ready','status')+`<h3>${pickup?'Pickup confirmed':'Shipping calculated'}</h3><p><strong>${pickup?'Pickup':'Standard shipping'}: ${money(q.result.shippingCents)}</strong></p><p>You can continue to secure checkout. Review shipping again if you change your cart or delivery details.</p></div>`;
  return '<p id="rd-shipping-result" tabindex="-1">Confirm shipping or pickup before continuing to secure checkout.</p>';
}
const panelScript=`<script>document.addEventListener('DOMContentLoaded',()=>{
  const form=document.getElementById('rd-shipping-form');if(!form)return;
  const direct=form.dataset?.directCheckout==='true';
  let submitting=false;const button=form.querySelector('button[type="submit"]');
  const reset=()=>{submitting=false;form.removeAttribute('aria-busy');if(button){button.disabled=false;button.textContent=button.dataset.idleLabel;}};
  if(button)button.dataset.idleLabel=button.textContent;
  const invalidate=()=>{if(direct)return;for(const checkout of document.querySelectorAll('form[action*="/api/custom-order-cart/checkout"]')){const quote=checkout.querySelector('[name="quote_id"]');if(quote)quote.value='';for(const b of checkout.querySelectorAll('button[type="submit"]'))b.disabled=true;}const result=document.getElementById('rd-shipping-result');if(result?.dataset.shippingState){result.dataset.shippingState='changed';result.setAttribute('role','status');result.textContent='Delivery details changed. Calculate shipping again before continuing.';}};
  form.addEventListener('input',invalidate);form.addEventListener('change',invalidate);
  form.addEventListener('submit',event=>{if(submitting){event.preventDefault();return;}submitting=true;form.setAttribute('aria-busy','true');if(button){button.disabled=true;button.textContent=direct?'Opening checkout…':'Checking shipping…';}});
  window.addEventListener('pageshow',reset);
  if(location.hash==='#rd-shipping-result'){const result=document.getElementById('rd-shipping-result');result?.focus({preventScroll:true});result?.scrollIntoView({block:'center',behavior:'instant'});}
});</script>`;
export function cartCheckout({base,key,read,write,buildDraftInput,transport,verifyPrepared,onReady,previewOnly=false,now=Date.now,opsPath,restoreStandardSigns=false,restoreStandardOrders=false}){
  const shipping=shippingRuntime({key,now,buildDraftInput,opsPath,restoreStandardSigns,restoreStandardOrders}),coordinator=checkoutCoordinator({read,write,shipping,transport,verifyPrepared,now});
  const csrf=id=>createHmac('sha256',key).update('cart-shipping:'+id).digest('hex');
  const equal=(a,b)=>typeof a==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
  const origins=new Set([new URL(base).origin,'https://recognition-direct.com','https://www.recognition-direct.com']);
  function checked(c){try{return shipping.checked(c);}catch{return null;}}
  function panel(c,{embedded=false}={}){
    if(!c?.items?.length)return '';
    if(c.checkoutAttempt&&['creating','needs-review','ready'].includes(c.checkoutAttempt.state))return '<section class="shipping-panel"><h2>Checkout status</h2><p>A checkout attempt is already saved. Check its status before trying again. Your cart is preserved.</p></section>';
    const q=checked(c),d=q?.destination??c.shippingAddressEntry??{},contact=q?.contact??c.shippingContactEntry??{email:c.items[0]?.draftInput?.email??''};
    const pickup=c.items.every(i=>i.draftInput.tags?.some(t=>t.startsWith('pickup-')));
    const field=(label,k,value,required=false,type='text')=>`<label>${label}<input name="${k}" type="${type}" value="${esc(value)}" ${required?'required':''} maxlength="200"></label>`;
    const buttonLabel=restoreStandardOrders?'Continue to secure checkout':pickup?'Confirm pickup details':c.shippingReview?.id?'Recheck shipping quote':'Calculate shipping';
    const review=restoreStandardOrders?(c.shippingReview?.id||['SHIPPING_REVIEW_PENDING','FAMILY_UNSUPPORTED','NATIVE_PACKAGE_UNSUPPORTED','PRODUCT_AMBIGUOUS'].includes(c.shippingReview?.code)?null:c.shippingReview):c.shippingReview;
    const result=restoreStandardOrders?(review?shippingResult(review,null,pickup):''):shippingResult(review,q,pickup);
    const action=restoreStandardOrders?'checkout':'shipping-estimate';
    return `<section class="shipping-panel"><h2>Contact and delivery</h2><p>Order as a guest. Company and phone are optional.</p><form id="rd-shipping-form" data-direct-checkout="${restoreStandardOrders}" method="post" action="${base}/api/custom-order-cart/${action}?cart=${c.id}"><input type="hidden" name="shipping_csrf" value="${csrf(c.id)}">${restoreStandardOrders?'<input type="hidden" name="checkout_details" value="1">':''}${embedded?'<input type="hidden" name="store_frame" value="1">':''}<div class="shipping-fields">${field('Contact name','name',contact.name,true)}${field('Email for your order and PDF proof','email',contact.email,true,'email')}${field('Company (optional)','company',contact.company)}${field('Phone (optional)','phone',contact.phone,false,'tel')}${pickup?'<p>Free pickup selected. Confirm your contact details below.</p>':field('Street address','address1',d.address1,true)+field('Apartment / suite (optional)','address2',d.address2)+field('City','city',d.city,true)+field('State','provinceCode',d.provinceCode,true)+field('ZIP code','zip',d.zip,true)}<input type="hidden" name="countryCode" value="US"></div>${restoreStandardOrders?result:''}<p class="small">${restoreStandardOrders?'Standard shipping is $19.95 once per order within the 48 contiguous U.S. states and Washington, DC, or free pickup.':q?.result.rateSource==='temporary-standard-sign-rate'?'Temporary standard sign shipping.':'Shipping estimates use Shopify rates from Spring Valley.'} No added markup or handling fee. Tax is calculated in Shopify.</p><button class="button primary" type="submit">${buttonLabel}</button></form>${restoreStandardOrders?'':result}</section>${panelScript}`;
  }
  const css='.shipping-panel{border:1px solid #d8deea;border-radius:8px;padding:20px;margin:24px 0}.shipping-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:18px 0}.shipping-fields label{display:flex;flex-direction:column;gap:7px;font-weight:600}.shipping-fields input{font:inherit;padding:12px;border:1px solid #aabbce;border-radius:4px;min-width:0}.shipping-panel .small{font-size:13px}.shipping-result{margin:18px 0;padding:18px;border:2px solid #d29e27;border-radius:8px;background:#fff7df;scroll-margin:24px}.shipping-result h3{margin:0 0 10px;font-size:20px}.shipping-result p{margin:8px 0}.shipping-result[data-shipping-state="ready"]{border-color:#42835b;background:#eef8f1}.shipping-result[data-shipping-state="error"]{border-color:#b74836;background:#fff1ed}.shipping-result:focus{outline:3px solid #3354c7;outline-offset:3px}@media(max-width:700px){.shipping-fields{grid-template-columns:1fr}}';
  function fields(c){const q=checked(c);return `<input type="hidden" name="shipping_csrf" value="${csrf(c.id)}"><input type="hidden" name="quote_id" value="${q?.id??''}">`;}
  async function form(req,id){
    if(!origins.has(req.headers.origin)||!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))throw Object.assign(new Error('Reload the cart and try again.'),{code:'SHIPPING_ORIGIN_REQUIRED',status:403});
    let text='';for await(const chunk of req){text+=chunk;if(text.length>16384)throw Object.assign(new Error('Form too large.'),{status:413});}
    const f=new URLSearchParams(text);if(!equal(f.get('shipping_csrf'),csrf(id)))throw Object.assign(new Error('Reload the cart before continuing.'),{code:'SHIPPING_CSRF_REQUIRED',status:403});return f;
  }
  async function saveDetails(id,f){
    return coordinator.exclusive(id,async()=>{const c=await read(id);if(!c)throw Object.assign(new Error('Reopen this cart.'),{status:409});
      if(c.checkoutAttempt?.state==='ready')return {id:c.checkoutAttempt.quote?.id};
      if(c.status!=='open'||c.checkoutAttempt&&['creating','needs-review'].includes(c.checkoutAttempt.state))throw Object.assign(new Error('Check the saved checkout status before trying again.'),{status:409});
      const pickup=c.items.every(i=>i.draftInput.tags?.some(t=>t.startsWith('pickup-')));
      c.shippingContactEntry=Object.fromEntries(['name','email','company','phone'].map(k=>[k,f.get(k)??'']));c.shippingAddressEntry=pickup?{address1:'8680 Troy St.',city:'Spring Valley',provinceCode:'CA',zip:'91977',countryCode:'US'}:Object.fromEntries(['address1','address2','city','provinceCode','zip','countryCode'].map(k=>[k,f.get(k)??'']));
      delete c.shippingEstimatePreview;delete c.shippingReview;await write(c);try{c.shippingEstimatePreview=shipping.quote(c,c.shippingAddressEntry,c.shippingContactEntry);}catch(e){if(!recoverableShippingErrors.has(e.code))throw e;c.shippingReview={...(e.reviewId?{id:e.reviewId}:{}),message:e.message,code:e.code};}await write(c);return c.shippingEstimatePreview;
    });
  }
  function returnToCart(res,id,f){res.writeHead(303,{Location:base+'/custom-order-cart?cart='+encodeURIComponent(id)+(f.get('store_frame')==='1'?'&embed=1':'')+'#rd-shipping-result','Cache-Control':'no-store'});res.end();}
  async function estimate(req,res,url){
    const id=url.searchParams.get('cart'),f=await form(req,id);await saveDetails(id,f);returnToCart(res,id,f);
  }
  async function checkout(req,res,url){
    const id=url.searchParams.get('cart'),f=await form(req,id);
    let quoteId=f.get('quote_id');
    if(restoreStandardOrders&&f.get('checkout_details')==='1'){
      const q=await saveDetails(id,f);if(!q)return returnToCart(res,id,f);quoteId=q.id;
    }
    const result=await coordinator.checkout(id,quoteId,{previewOnly});
    if(previewOnly){
      if(f.get('format')==='json'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(result));return;}
      const q=result.snapshot;res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'});res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Private integrated checkout review</title><main style="font:16px/1.6 Arial;max-width:800px;margin:40px auto;padding:20px"><h1>Integrated checkout review</h1><p>Private test: no Shopify draft, order or payment was created.</p><p>Shipping: <b>${money(q.result.shippingCents)}</b></p><p>${esc(q.destination.city)}, ${esc(q.destination.provinceCode)} ${esc(q.destination.zip)}</p><ul>${result.input.lineItems.map(l=>`<li>${l.quantity} × ${esc(l.title)}</li>`).join('')}</ul><p>PDF proof approval is required before production.</p><a href="/custom-order-cart?cart=${id}">Back to your cart</a></main>`);return;
    }
    if(onReady)await onReady(id,result.result);
    if(f.get('store_frame')==='1'){
      const target=JSON.stringify(result.result.invoiceUrl).replace(/</g,'\\u003c');
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'});
      res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Opening secure checkout</title><p style="font:16px Arial">Opening your secure Recognition Direct checkout… <a target="_top" href="${esc(result.result.invoiceUrl)}">Continue to checkout</a></p><script>parent.postMessage({type:'rd-custom-cart-checkout',url:${target}},'https://recognition-direct.com');parent.postMessage({type:'rd-custom-cart-checkout',url:${target}},'https://www.recognition-direct.com');</script>`);return;
    }
    res.writeHead(303,{Location:result.result.invoiceUrl,'Cache-Control':'no-store'});res.end();
  }
  return {shipping,coordinator,checked,panel,fields,css,estimate,checkout,usesDirectCheckout:restoreStandardOrders,line(c){try{if(restoreStandardOrders){const result=standardOrderResult(normalizeStandardOrderCart(c,DESTINATIONS.troy));return {title:result.delivery==='ship'?'Standard shipping':'Pickup',priceWithCurrency:{amount:(result.shippingCents/100).toFixed(2),currencyCode:'USD'}};}return shipping.shippingLine(c);}catch{return null;}}};
}
