(()=>{
  const root=document.querySelector('[data-rd-store-cart]'),frame=root?.querySelector('[data-rd-cart-frame]');
  if(!frame||frame.dataset.connected)return;
  frame.dataset.connected='true';
  const validId=id=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id??'');
  const page=new URL(location.href),url=new URL(frame.dataset.src),key='rdCustomOrderCartId';
  let id=page.searchParams.get('cart');
  try{if(!id)id=localStorage.getItem(key);}catch{}
  if(validId(id))url.searchParams.set('cart',id);
  for(const key of ['added','removed'])if(page.searchParams.get(key)==='1')url.searchParams.set(key,'1');
  frame.src=url.href;
  const container=root.closest('.page-width');
  if(container)container.style.maxWidth='120rem';
  if(!document.querySelector('meta[name="robots"]')){const meta=document.createElement('meta');meta.name='robots';meta.content='noindex, follow';document.head.append(meta);}
  // Passive receipt handling: no form interception, cart mutation, delay or checkout routing.
  const receiptKey='rdSignCartReceiptsV1', pendingReceipts=new Set();
  const signIds=new Set(['10299147190568','10299147026728']);
  const diagnose=message=>{if(page.searchParams.get('rd_tracking_debug')==='1')console.info('RD sign tracking: '+message);};
  let privacyLoading;
  function privacyReady(){
    const ready=()=>typeof window.Shopify?.customerPrivacy?.analyticsProcessingAllowed==='function'&&typeof window.Shopify?.customerPrivacy?.saleOfDataAllowed==='function';
    if(ready())return Promise.resolve(true);
    if(typeof window.Shopify?.loadFeatures!=='function')return Promise.resolve(false);
    if(!privacyLoading)privacyLoading=new Promise(resolve=>{
      try{window.Shopify.loadFeatures([{name:'consent-tracking-api',version:'1.0'}],error=>resolve(!error&&ready()));}
      catch{resolve(false);}
    });
    return privacyLoading;
  }
  diagnose('listener ready');
  async function publishConfirmedSignAddition(data){
    try{
      diagnose('saved-sign receipt received');
      if(page.pathname!=='/pages/custom-order-cart'||page.searchParams.get('added')!=='1'){diagnose('not a confirmed-add page; event skipped');return;}
      if(window.Shopify?.designMode||['preview_theme_id','preview_key','rd_analytics_test'].some(key=>page.searchParams.has(key))){diagnose('theme preview or test excluded');return;}
      if(!validId(id)||data.cartId!==id||!validId(data.receiptId)){diagnose('receipt/cart reference mismatch; event skipped');return;}
      const item=data.item;
      if(!item||!signIds.has(item.item_id)||item.currency!=='USD'||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>100000){diagnose('product or quantity validation failed');return;}
      if(!Number.isFinite(item.price)||item.price<=0||item.price>100000||!Number.isFinite(item.value)||item.value<=0||item.value>10000000){diagnose('merchandise amount validation failed');return;}
      if(Math.abs(Math.round(item.price*item.quantity*100)-Math.round(item.value*100))>1){diagnose('merchandise arithmetic validation failed');return;}
      if(!await privacyReady()){diagnose('privacy API unavailable; event skipped');return;}
      const shopify=window.Shopify, privacy=shopify?.customerPrivacy;
      if(privacy?.analyticsProcessingAllowed?.()!==true||privacy?.saleOfDataAllowed?.()!==true){diagnose('permission not granted; event skipped');return;}
      if(typeof shopify.analytics?.publish!=='function'){diagnose('publisher unavailable; event skipped');return;}
      const key=data.cartId+':'+data.receiptId;
      const stored=JSON.parse(sessionStorage.getItem(receiptKey)||'[]');
      if(!Array.isArray(stored)||stored.some(value=>typeof value!=='string'))return;
      const seen=stored.slice(-100);
      if(seen.includes(key)||pendingReceipts.has(key))return;
      // Fail closed when session storage is unavailable; ordering still works.
      sessionStorage.setItem(receiptKey,JSON.stringify(seen));
      pendingReceipts.add(key);
      try{
        const published=await shopify.analytics.publish('rd_custom_item_added',{
          ordering_surface:'custom_catalog_cart',confirmation_source:'saved_sign_cart_v1',item_id:item.item_id,
          quantity:item.quantity,price:item.price,value:item.value,currency:item.currency
        });
        diagnose(published===false?'publisher did not dispatch':'event dispatched to Shopify');
        // Treat a non-rejected void return as dispatched too; Shopify receipt is not GA4 delivery proof.
        if(published!==false){
          const latest=JSON.parse(sessionStorage.getItem(receiptKey)||'[]');
          if(Array.isArray(latest)&&latest.every(value=>typeof value==='string'))sessionStorage.setItem(receiptKey,JSON.stringify([...new Set([...latest,key])].slice(-100)));
        }
      }finally{pendingReceipts.delete(key);}
    }catch{diagnose('analytics unavailable; cart continues');} // Analytics failures must never interrupt the cart or its existing bridge.
  }
  window.addEventListener('message',event=>{
    if(event.origin!=='https://checkout.recognition-direct.com'||event.source!==frame.contentWindow)return;
    const data=event.data;if(!data||typeof data!=='object')return;
    if(data.type==='rd-sign-cart-added')void publishConfirmedSignAddition(data);
    if(data.type==='rd-custom-cart-height'&&validId(data.cartId)&&Number.isFinite(data.height)&&data.height>=0&&data.height<=24000){
      frame.height=String(Math.max(280,Math.ceil(data.height)));
      root.querySelector('[data-rd-cart-loading]')?.remove();
      try{localStorage.setItem(key,data.cartId);}catch{}
      if(page.searchParams.get('cart')!==data.cartId){page.searchParams.set('cart',data.cartId);history.replaceState(null,'',page.href);}
    }
    if(data.type==='rd-custom-cart-checkout'){
      let target;try{target=new URL(data.url);}catch{return;}
      if(target.protocol!=='https:'||target.username||target.password||!['recognition-direct.com','f375fe-2d.myshopify.com'].includes(target.hostname)||!/^\/(?:\d+\/)?invoices\/[a-z0-9_-]+\/?$/i.test(target.pathname))return;
      window.location.assign(target.href);
    }
  });
})();

