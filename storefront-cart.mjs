export const STOREFRONT_CART_URL='https://recognition-direct.com/pages/custom-order-cart';
export function storefrontCartUrl(cartId='',params={}){
  const url=new URL(STOREFRONT_CART_URL);
  if(cartId)url.searchParams.set('cart',cartId);
  for(const [key,value] of Object.entries(params))if(value!==undefined&&value!==null&&value!=='')url.searchParams.set(key,String(value));
  return url.href;
}

// The frame supplies content only; Shopify continues to render the site's real header and footer.
export function cartFrameBridge(cartId, confirmedAddition=null){
  return `<script>if(window.parent!==window){
    const cartId=${JSON.stringify(cartId).replace(/</g,'\\u003c')};
    const confirmedAddition=${JSON.stringify(confirmedAddition).replace(/</g,'\\u003c')};
    const send=()=>{const wrap=document.querySelector('.wrap');if(!wrap)return;const message={type:'rd-custom-cart-height',cartId,height:Math.ceil(wrap.getBoundingClientRect().height)+24};for(const origin of ['https://recognition-direct.com','https://www.recognition-direct.com'])parent.postMessage(message,origin);};
    document.querySelectorAll('a[href]').forEach(a=>{try{if(new URL(a.href).hostname==='recognition-direct.com')a.target='_top';}catch{}});
    new ResizeObserver(send).observe(document.querySelector('.wrap'));
    window.addEventListener('load',send);send();
    const receipt=confirmedAddition;
    if(receipt){const message={type:'rd-sign-cart-added',...receipt};for(const origin of ['https://recognition-direct.com','https://www.recognition-direct.com'])parent.postMessage(message,origin);}
  }</script>`;
}

export const storefrontCartPageBody=`<div data-rd-store-cart>
  <p data-rd-cart-loading role="status">Loading your cart…</p>
  <iframe title="Your custom order cart" data-rd-cart-frame data-src="https://checkout.recognition-direct.com/custom-order-cart?embed=1" style="display:block;width:100%;min-height:280px;border:0" height="480" loading="eager"></iframe>
  <noscript><p><a href="https://checkout.recognition-direct.com/custom-order-cart?standalone=1">Open your cart</a></p></noscript>
</div>
<script src="https://checkout.recognition-direct.com/store-cart-frame.js?v=20261202" defer></script>`;

