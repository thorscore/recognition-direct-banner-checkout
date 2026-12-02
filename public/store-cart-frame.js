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
  window.addEventListener('message',event=>{
    if(event.origin!=='https://checkout.recognition-direct.com'||event.source!==frame.contentWindow)return;
    const data=event.data;if(!data||typeof data!=='object')return;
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
