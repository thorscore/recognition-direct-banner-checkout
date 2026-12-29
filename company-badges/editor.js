'use strict';
(()=>{
 const $=id=>document.getElementById(id),show=(id,state)=>$(id).hidden=!state;
 const element=(name,content,cls)=>{
  const e=document.createElement(name);if(content!==undefined)e.textContent=content;if(cls)e.className=cls;return e;
 };
 const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
 const count=(n,noun)=>n+' '+noun+(n===1?'':'s');
 const inputs=['location','attention','email','phone','address1','address2','city','provinceCode','zip'];
 let config,session,current=0,revision=0,timer,activeReview,reading=false,expires,closed=false;
 const rows=()=>[...$('people').children];
 function people(){
  return rows().map(r=>{
   const [name,title,copies]=r.querySelectorAll('input');
   return {name:name.value,title:title.value,copies:copies.valueAsNumber};
  });
 }
 const contact=()=>{
  const obj={shipTo:{countryCode:'US'}};
  inputs.forEach((k,i)=>(i<4?obj:obj.shipTo)[k]=$(k).value);
  return obj;
 };
 async function api(op,body={}){
  const hdr={'Content-Type':'application/json','X-RD-Badges':'1'};
  if(session)hdr['X-RD-Tab']=session;
  const response=await fetch('./api/'+op,{method:'POST',headers:hdr,cache:'no-store',credentials:'omit',body:JSON.stringify(body)});
  if(response.status===401){closePage();throw Error('Expired order session.')}
  if(op==='pdf'&&response.ok&&response.headers.get('content-type')==='application/pdf')return response.blob();
  const out=await response.json();
  if(!response.ok)throw Object.assign(Error(out.error),{field:out.field,index:out.index});
  return out;
 }
 function closePage(){
  if(closed)return;
  closed=true;clearTimeout(timer);clearTimeout(expires);revision++;
  if(session)api('end').catch(()=>{});
  session=null;activeReview=null;config=null;
  $('orderForm').reset();$('portal').replaceChildren();show('portal',false);show('fresh',false);
  $('loading').textContent='This order session has ended. Reopen the full link to start a new list.';show('loading',true);
 }
 function clear(){
  for(const id of ['addressError','rowError','failure'])show(id,false);
  document.querySelectorAll('input[aria-invalid],select[aria-invalid]').forEach(e=>{
   e.removeAttribute('aria-invalid');e.removeAttribute('aria-describedby');
  });
 }
 function message(e){return e instanceof TypeError?'We couldn’t reach the shop. Please check your connection and try again.':e.message}
 function error(e,focus=true){
  if(closed)return;
  const row=Number.isInteger(e.index)?rows()[e.index]:null;
  const input=row?.querySelector('[data-key="'+e.field+'"]')||(inputs.includes(e.field)?$(e.field):null);
  const id=row?'rowError':input?'addressError':'failure';
  $(id).textContent=(row?'Badge '+(e.index+1)+' — ':'')+message(e);show(id,true);
  if(input){input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',id)}
  if(focus){(input||$(id)).focus({preventScroll:true});(input||$(id)).scrollIntoView({block:'center'})}
 }
 function renderPrice(id,q){
  const target=$(id);target.replaceChildren();
  function pair(a,b,cls=''){const p=element('p',undefined,cls);p.append(element('span',a),element('b',b));target.append(p)}
  if(q)pair(count(q.quantity,'badge')+' × '+money(q.unit),money(q.subtotal));
  else pair('Per badge',money(config.unit));
  pair('Flat shipping per order',money(config.shipping));
  pair('Total before tax',q?money(q.beforeTax):'—','total');
  target.append(element('p',q?'Shopify calculates tax at checkout.':'Add a name to see your order total.','sample'));
 }
 function display(p,example=false){
  $('badge').src=p.src;$('badge').alt=example?'Layout example with sample lettering':[p.name,p.title].filter(Boolean).join(', ');
  show('badge',true);show('empty',false);show('fitted',!!p.fitted);
  $('label').textContent=example?'Example':'Badge '+(current+1)+' of '+rows().length;
 }
 function select(i){
  current=i;
  rows().forEach((r,j)=>{
   r.classList.toggle('chosen',i===j);r.querySelector('.see').setAttribute('aria-pressed',String(i===j));
   r.querySelector('.rowNo').textContent=j+1;
   r.querySelector('.see').setAttribute('aria-label','Preview badge '+(j+1));
   r.querySelector('.delete').disabled=rows().length===1;
   r.querySelector('.delete').setAttribute('aria-label','Remove badge '+(j+1));
   r.querySelectorAll('input').forEach((input,k)=>input.setAttribute('aria-label',['Name','Job title','Quantity'][k]+' for badge '+(j+1)));
  });
 }
 function update(delay=125){
  const change=++revision;clearTimeout(timer);clear();activeReview=null;
  const list=people(),p=list[current],sum=list.reduce((a,b)=>a+b.copies,0);
  const full=list.every(b=>b.name.trim()&&Number.isSafeInteger(b.copies)&&b.copies>0&&b.copies<=10000);
  $('add').disabled=list.length>=config.limit;
  $('count').textContent=count(list.length,'row')+(full?' · '+count(sum,'badge'):'');
  if(!p.name.trim())display(config.sample,true);
  renderPrice('quote',null);
  if(!full)$('quote').lastChild.textContent='Enter a name and quantity on each row.';
  else $('quote').lastChild.textContent='Checking your total…';
  timer=setTimeout(async()=>{
   if(change!==revision||closed)return;
   if(p.name.trim())api('image',{person:{...p,copies:1}}).then(img=>{
    if(change===revision)display(img);
   }).catch(e=>{
    if(change!==revision)return;
    show('badge',false);show('empty',true);$('empty').textContent=message(e);
   });
   if(!full)return;
   try{const q=await api('estimate',{people:list});if(change===revision)renderPrice('quote',q)}
   catch(e){if(change===revision){error(e,false);$('quote').lastChild.textContent='Check your badge list.'}}
  },delay);
 }
 function add(focus=true){
  const r=$('row').content.firstElementChild.cloneNode(true);
  $('people').append(r);select(rows().length-1);update(0);
  if(focus)r.querySelector('input').focus();
 }
 $('people').addEventListener('focusin',e=>{
  if(!e.target.matches('input'))return;
  const i=rows().indexOf(e.target.closest('.entry'));if(i!==current){select(i);update(0)}
 });
 $('people').addEventListener('input',e=>{select(rows().indexOf(e.target.closest('.entry')));update()});
 $('people').addEventListener('click',e=>{
  const b=e.target.closest('[data-op]');if(!b)return;
  const row=b.closest('.entry'),i=rows().indexOf(row);
  if(b.dataset.op==='see'){
   select(i);update(0);$('visualTitle').focus({preventScroll:true});$('visual').scrollIntoView({block:'nearest'});return;
  }
  if(rows().length<2)return;
  row.remove();select(Math.min(i,rows().length-1));update(0);
  rows()[current].querySelector('input').focus();
 });
 $('add').onclick=()=>add();
 $('fresh').onclick=()=>$('confirmReset').showModal();
 $('cancel').onclick=()=>$('confirmReset').close();
 $('reset').onclick=()=>{closePage();location.reload()};
 $('shipping').oninput=()=>{clear();activeReview=null};
 $('example').onclick=()=>{
  if(!config.preview)return;
  const sample=['Sample restaurant','Alex Taylor','example@example.invalid','', '123 Example St','','Cincinnati','OH','45202'];
  inputs.forEach((k,i)=>$(k).value=sample[i]);clear();
 };
 function step(review){
  show('orderForm',!review);show('checkout',review);
  $('headline').textContent=review?'Review your order':'Order name badges';
  $(review?'step1':'step2').removeAttribute('aria-current');
  $(review?'step2':'step1').setAttribute('aria-current','step');
  $('headline').focus({preventScroll:true});scrollTo(0,0);
 }
 function showReview(r){
  activeReview=r;
  $('allBadges').replaceChildren();$('copies').textContent=count(r.quote.quantity,'badge');$('reviewSpec').textContent=config.spec;
  for(const p of r.images){
   const t=element('div',undefined,'tile'),img=element('img',undefined,'proofimg');
   img.src=p.src;img.alt=[p.name,p.title].filter(Boolean).join(', ');
   const caption=element('div',undefined,'badgeInfo');caption.append(element('span',p.name),element('strong','Qty '+p.copies));
   t.append(img,caption);if(p.title)t.append(element('p',p.title,'muted'));$('allBadges').append(t);
  }
  const c=r.contact,s=c.shipTo;
  $('address').textContent=[c.location,c.attention,s.address1,s.address2,s.city+', '+s.provinceCode+' '+s.zip,c.phone].filter(Boolean).join('\n');
  $('proofNote').textContent=config.preview?'In a live order, the shop sends a proof to '+c.email+' after payment. No messages are sent in this preview.':'We’ll send a proof to '+c.email+' after payment. We’ll wait for your approval before printing.';
  $('ref').textContent='Artwork reference '+r.reference;
  renderPrice('final',r.quote);$('pay').disabled=config.preview;
  $('pay').textContent=config.preview?'Checkout disabled in preview':'Continue to secure checkout';
  $('payStatus').textContent=config.preview?'Review only. No order or payment will be created.':'Shopify calculates tax and takes payment.';
  $('pdfMessage').textContent='Print at 100% to check the size.';$('proof').disabled=false;
  step(true);
 }
 $('orderForm').onsubmit=async e=>{
  e.preventDefault();
  if(closed||reading)return;
  clear();reading=true;clearTimeout(timer);
  const id=++revision;
  $('review').disabled=true;
  try{
   const r=await api('review',{people:people(),contact:contact()});
   if(!closed&&id===revision)showReview(r);
  }catch(e){if(id===revision)error(e)}
  finally{reading=false;if(!closed)$('review').disabled=false}
 };
 function edit(){
  activeReview=null;$('allBadges').replaceChildren();step(false);update(0);api('reset').catch(()=>{});
 }
 $('back').onclick=edit;
 $('editDelivery').onclick=()=>{edit();$('location').focus()};
 $('proof').onclick=async()=>{
  const r=activeReview;if(!r||closed)return;
  $('proof').disabled=true;$('pdfMessage').textContent='Preparing PDF…';
  try{
   const pdf=await api('pdf',{key:r.key});if(r!==activeReview||closed)return;
   const a=element('a'),url=URL.createObjectURL(pdf);
   a.href=url;a.download='Badge-review-'+r.reference+'.pdf';document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
   $('pdfMessage').textContent='Preview ready. Print at 100% to check the size.';
  }catch(e){if(r===activeReview)$('pdfMessage').textContent=message(e)}
  finally{if(r===activeReview)$('proof').disabled=false}
 };
 $('pay').onclick=async()=>{
  const r=activeReview;
  if(!r||config.preview||closed||reading)return;
  const buttons=['pay','back','editDelivery','fresh','proof'];reading=true;
  for(const k of buttons)$(k).disabled=true;
  $('payStatus').textContent='Opening secure checkout…';
  try{
   const out=await api('checkout',{key:r.key});
   if(!closed&&r===activeReview)location.assign(out.checkoutUrl);
  }catch(e){
   if(closed)return;
   $('payStatus').textContent=message(e);
   for(const k of buttons)$(k).disabled=false;
   reading=false;
  }
 };
 addEventListener('pagehide',()=>{if(activeReview||session)closePage()});
 addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 addEventListener('hashchange',()=>{closePage();location.reload()});
 (async()=>{
  try{
   $('orderForm').reset();
   config=await api('open',{link:location.hash.slice(1)});
   session=config.session;expires=setTimeout(closePage,config.remainingMs);
   $('company').textContent=config.company;document.title=config.company+' badges | Recognition Direct';
   $('spec').textContent=config.spec;$('priceTag').textContent=money(config.unit)+' each';
   $('deliveryNote').textContent=money(config.shipping)+' flat shipping per order to the lower 48 states and DC.';
   config.states.forEach(s=>$('provinceCode').append(new Option(s,s)));
   show('previewMode',config.preview);show('example',config.preview);
   show('portal',true);show('loading',false);show('fresh',true);add(false);
  }catch(e){$('loading').textContent=message(e)}
 })();
})();
