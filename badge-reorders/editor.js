'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const visible=(id,yes)=>{$(id).hidden=!yes};
 const fmt=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
 const cash=cents=>fmt.format(cents/100);
 const count=(n,s)=>n+' '+s+(n===1?'':'s');
 const el=(tag,txt,css)=>{
  const n=document.createElement(tag);
  if(txt!=null)n.textContent=txt;
  if(css)n.className=css;
  return n;
 };
 let company='Your',paying=false,tiers=[],active=0,roster=[],ticket=null,revision=0,picture=0,edited=false,reviewing=false,locked=false;
 let timer,pictureTimer,expires,sessionTimer,proofRequest=null;
 let home,shipTo,savingAddress=false,ownerPreview=false;
 function close(){
  if(locked)return;
  locked=true;
  for(const t of [timer,pictureTimer,expires,sessionTimer])clearTimeout(t);
  document.body.replaceChildren();location.replace('./');
 }
 async function api(op,data={}){
  const r=await fetch('./api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-RD-Badges':'1'},
   body:JSON.stringify(data),cache:'no-store'});
  if(r.status===401){close();throw Error('Session expired.')}
  if(op==='pdf'&&r.ok&&r.headers.get('content-type')==='application/pdf')return r.blob();
  const result=await r.json();
  if(!r.ok)throw Object.assign(new Error(result.error),{field:result.field,index:result.index});
  return result;
 }
 function failure(e){
  const text=e instanceof TypeError?'We couldn’t reach the shop. Check your connection and try again.':e.message;
  if(Number.isInteger(e.index)){
   $('rowMessage').textContent='Badge '+(e.index+1)+' — '+text;
   visible('rowMessage',true);
   const input=$('people').children[e.index]?.querySelector('[data-k="'+e.field+'"]');
   input?.setAttribute('aria-invalid','true');input?.setAttribute('aria-describedby','rowMessage');
  }else{
   $('failure').textContent=text;visible('failure',true);
  }
 }
 const cart=()=>({shipTo,people:roster.map(({name,title,copies})=>({name,title,copies:Number(copies)}))});
 const addressKeys=['address1','address2','city','provinceCode','zip'];
 const addressText=a=>[a.address1,a.address2,a.city+', '+a.provinceCode+' '+a.zip].filter(Boolean).join('\n');
 function displayAddress(){
  $('deliveryAddress').textContent=addressText(shipTo);
  $('addressLabel').textContent=addressKeys.every(k=>shipTo[k]===home[k])?'Default':'This order only';
 }
 function clearAddressError(){
  visible('addressError',false);
  for(const k of addressKeys){
   $(k).removeAttribute('aria-invalid');$(k).removeAttribute('aria-describedby');
  }
 }
 function loadFields(a){for(const k of addressKeys)$(k).value=a[k]}
 function syncDefault(){
  visible('restoreAddress',addressKeys.some(k=>$(k).value!==home[k]));
 }
 function openAddress(){
  clearAddressError();loadFields(shipTo);syncDefault();
  $('addressDialog').showModal();$('addressDialog').scrollTop=0;
 }
 $('editAddress').onclick=$('reviewAddress').onclick=openAddress;
 $('cancelAddress').onclick=$('closeAddress').onclick=()=>{if(!savingAddress)$('addressDialog').close()};
 $('addressDialog').oncancel=e=>{if(savingAddress)e.preventDefault()};
 $('addressDialog').onclose=()=>$('addressForm').reset();
 $('addressForm').oninput=()=>{clearAddressError();syncDefault()};
 $('restoreAddress').onclick=()=>{loadFields(home);$('addressForm').requestSubmit()};
 $('addressForm').onsubmit=async e=>{
  e.preventDefault();
  if(savingAddress||locked)return;
  savingAddress=true;clearAddressError();
  const change={countryCode:'US'};
  for(const k of addressKeys)change[k]=$(k).value;
  const controls=Array.from($('addressDialog').querySelectorAll('input,select,button'));
  controls.forEach(node=>node.disabled=true);
  let firstError;
  try{
   const validated=await api('address',{shipTo:change});
   if(locked)return;
   shipTo=validated.shipTo;displayAddress();
   $('addressDialog').close();
   if(reviewing){
    proofRequest=null;$('pay').disabled=true;$('proofFile').disabled=true;$('reviewAddress').disabled=true;
    $('reviewStreet').textContent=addressText(shipTo);
    $('finalNumbers').textContent='Checking shipping…';
    const version=++revision;
    const next=await api('estimate',cart());
    if(locked||!reviewing||version!==revision)return;
    const refreshed=await api('review',{...cart(),ticket:next.ticket});
    if(locked||!reviewing||version!==revision)return;
    showReview(refreshed);
    $('reviewStreet').scrollIntoView({block:'center'});
   }else update();
  }catch(err){
   if(locked)return;
   if($('addressDialog').open){
    $('addressError').textContent=err instanceof TypeError?'Could not check the address. Please try again.':err.message;
    visible('addressError',true);
    firstError=addressKeys.includes(err.field)?$(err.field):$('address1');
    firstError.setAttribute('aria-invalid','true');firstError.setAttribute('aria-describedby','addressError');
   }else{
    step(false);update();failure(err);
   }
  }finally{
   savingAddress=false;
   if(!locked){
    controls.forEach(node=>node.disabled=false);$('reviewAddress').disabled=false;
    if(firstError){firstError.focus();$('addressError').scrollIntoView({block:'nearest'})}
   }
  }
 };
 function labelRow(row,i){
  row.dataset.index=i;
  row.querySelector('.rowNo').textContent=i+1;
  const see=row.querySelector('.see');
  see.setAttribute('aria-label','Preview badge '+(i+1));
  row.querySelector('.delete').setAttribute('aria-label','Remove badge '+(i+1));
  row.querySelector('.delete').disabled=roster.length===1;
  for(const item of row.querySelectorAll('input')){
   const k=item.dataset.k;
   item.setAttribute('aria-label',({name:'Name',title:'Optional title',copies:'Quantity'})[k]+' for badge '+(i+1));
   item.value=roster[i][k];
  }
 }
 function paintRows(){
  const fragment=document.createDocumentFragment();
  roster.forEach((_,i)=>{
   const row=$('person').content.firstElementChild.cloneNode(true);
   labelRow(row,i);fragment.append(row);
  });
  $('people').replaceChildren(fragment);
  $('add').disabled=roster.length>=100;
  mark();
 }
 function mark(){
  [...$('people').children].forEach((el,i)=>{
   el.classList.toggle('chosen',i===active);
   el.querySelector('.see').setAttribute('aria-pressed',String(i===active));
  });
  $('position').textContent=(active+1)+' of '+roster.length;
 }
 function pauseArt(message){
  $('art').removeAttribute('aria-busy');
  visible('badge',false);$('badge').removeAttribute('src');
  $('empty').textContent=message;visible('empty',true);visible('fitted',false);
 }
 function draw(wait=0){
  const id=++picture,person={...roster[active],copies:1};clearTimeout(pictureTimer);
  if(!person.name.trim()){pauseArt('Enter a name to see the badge.');return}
  $('art').setAttribute('aria-busy','true');
  pictureTimer=setTimeout(async()=>{
   try{
    const image=await api('image',{person});
    if(id!==picture||locked)return;
    $('badge').alt=[image.name,image.title,company+' badge'].filter(Boolean).join(', ');
    $('badge').src=image.src;visible('empty',false);visible('badge',true);visible('fitted',image.fitted);
   }catch(e){if(id===picture&&!locked)pauseArt(e.message)}
   finally{if(id===picture&&!locked)$('art').removeAttribute('aria-busy')}
  },wait);
 }
 function choose(i,scroll=false){
  if(active!==i){active=i;mark();pauseArt('Updating preview…');draw()}
  if(scroll){$('viewTitle').focus({preventScroll:true});$('previewPanel').scrollIntoView({block:'nearest'})}
 }
 function pair(where,a,b,cls=''){
  const item=el('p',null,cls);item.append(el('span',a),el('b',b));where.append(item);
 }
 function prices(q,where){
  const root=$(where);root.replaceChildren();
  for(const item of $('tiers').children)item.classList.toggle('current',q.quantity>=Number(item.dataset.min)&&q.quantity<=Number(item.dataset.max));
  if(q.mode==='quote'){
   root.append(el('p','For 1,500 or more badges the shop needs to quote the order. Please call (619) 465-0055.'));return;
  }
  pair(root,count(q.quantity,'badge')+' × '+cash(q.unit),cash(q.subtotal));
  pair(root,'Standard shipping',cash(q.shipping));
  pair(root,'Total before tax',cash(q.beforeTax),'total');
  root.append(el('p','Shopify calculates tax at checkout.','sample'));
 }
 function resizeCount(){
  const badges=roster.reduce((n,p)=>n+Number(p.copies),0);
  $('count').textContent=Number.isSafeInteger(badges)&&badges>=roster.length?count(roster.length,'name')+' · '+count(badges,'badge'):count(roster.length,'name');
 }
 function update(delay=0){
  ticket=null;$('review').disabled=true;
  clearTimeout(timer);clearTimeout(expires);
  const version=++revision;
  visible('rowMessage',false);visible('failure',false);
  $('people').querySelectorAll('input[aria-invalid]').forEach(n=>{n.removeAttribute('aria-invalid');n.removeAttribute('aria-describedby')});
  resizeCount();
  $('quote').textContent='Checking current prices…';
  if(!roster[active].name.trim()){
   $('quote').textContent='Enter a name for badge '+(active+1)+' to see the total.';
   api('cancel').catch(()=>{});return;
  }
  timer=setTimeout(async()=>{
   try{
    const result=await api('estimate',cart());
    if(version!==revision||locked||reviewing)return;
    prices(result.quote,'quote');
    ticket=result.ticket;$('review').disabled=!ticket;
    if(ticket)expires=setTimeout(()=>{if(version===revision&&!reviewing&&!locked)update()},285000);
   }catch(e){
    if(version!==revision||locked)return;
    $('quote').textContent='Check the list above to see the total.';failure(e);
   }
  },delay);
 }
 function startList(){
  active=0;edited=false;
  roster=[{name:'',title:'',copies:1}];
  $('restart').textContent='New list';
  $('sampleText').textContent='Select a row to preview it. Names print in uppercase.';
  paintRows();pauseArt('Updating preview…');draw();update();
 }
 function refresh(){
  edited=true;paintRows();pauseArt('Updating preview…');draw();update();
  $('people').children[active].querySelector('[data-k="name"]').focus();
 }
 $('people').addEventListener('focusin',e=>{
  if(e.target.matches('input'))choose(Number(e.target.closest('.entry').dataset.index));
 });
 $('people').addEventListener('input',e=>{
  const node=e.target;if(!node.matches('input'))return;
  const i=Number(node.closest('.entry').dataset.index),key=node.dataset.k;
  roster[i][key]=node.value;edited=true;active=i;mark();
  if(key!=='copies')draw(100);
  update(170);
 });
 $('people').addEventListener('click',e=>{
  const btn=e.target.closest('[data-op]');if(!btn)return;
  const i=Number(btn.closest('.entry').dataset.index);
  if(btn.dataset.op==='see'){choose(i,true);return}
  if(roster.length<=1)return;
  roster.splice(i,1);active=Math.min(i,roster.length-1);refresh();
 });
 $('add').onclick=()=>{
  if(roster.length>=100)return;
  active=roster.push({name:'',title:'',copies:1})-1;refresh();
 };
 function replaceList(){
  $('resetBox').close();startList();
  $('people').querySelector('[data-k="name"]').focus();
 }
 $('restart').onclick=()=>{
  $('replace').textContent=$('restart').textContent;
  if(edited)$('resetBox').showModal();else replaceList();
 };
 $('replace').onclick=replaceList;$('keep').onclick=()=>$('resetBox').close();
 document.addEventListener('click',e=>{if(!e.target.closest('details'))$('priceList').open=false});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')$('priceList').open=false});
 function step(isReview){
  reviewing=isReview;
  visible('workspace',!isReview);visible('checkout',isReview);
  $('heading').textContent=isReview?'Review your badges':company+' badges';
  $(isReview?'lastStep':'firstStep').setAttribute('aria-current','step');
  $(isReview?'firstStep':'lastStep').removeAttribute('aria-current');
  $('heading').focus({preventScroll:true});scrollTo(0,0);
 }
 function showReview({checkout:q,previews,proof}){
  proofRequest={data:{key:proof.key,people:q.people},ref:proof.revision.slice(0,10).toUpperCase()};
  $('pay').disabled=ownerPreview;
  $('payStatus').textContent=ownerPreview?'Owner preview ends here. Only the buyer can continue to Shopify.':'Shopify calculates tax and takes payment.';
  $('proofFile').disabled=false;
  $('proofStatus').textContent='Print at 100% to check the badge size.';
  $('reviewCount').textContent=count(q.quantity,'badge');
  $('allBadges').replaceChildren();
  previews.forEach((x,i)=>{
   const div=el('div',null,'tile'),img=el('img',null,'proofimg');
   img.src=x.src;img.alt=[x.name,x.title].filter(Boolean).join(', ');
   const detail=el('div',null,'badgeInfo');
   detail.append(el('span',x.name),el('strong','Qty '+q.people[i].copies));
   div.append(img,detail);if(x.title)div.append(el('p',x.title,'muted'));
   $('allBadges').append(div);
  });
  $('reviewStreet').textContent=addressText(q.shipTo);
  $('rev').textContent='Artwork reference '+proof.revision.slice(0,10).toUpperCase();
  prices(q,'finalNumbers');step(true);
 }
 $('review').onclick=async()=>{
  if(!ticket||reviewing)return;
  const id=ticket,version=revision;ticket=null;clearTimeout(expires);
  $('review').disabled=true;
  try{
   const response=await api('review',{...cart(),ticket:id});
   if(version===revision&&!locked)showReview(response);
  }catch(e){
   if(version!==revision||locked)return;
   update();failure(e);
  }
 };
 $('pay').onclick=async()=>{
  const current=proofRequest;
  if(ownerPreview||!current||!reviewing||locked||savingAddress||paying)return;
  const controls=['pay','reviewAddress','finish','back','logout'].map($);
  paying=true;controls.forEach(el=>el.disabled=true);
  $('payStatus').textContent='Opening secure checkout…';
  try{
   const result=await api('checkout',{key:current.data.key});
   if(locked||proofRequest!==current)return;
   location.assign(result.checkoutUrl);
  }catch(e){
   if(locked)return;
   paying=false;controls.forEach(el=>el.disabled=false);
   $('payStatus').textContent=e instanceof TypeError?'Check your connection and try again with this same review.':e.message;
  }
 };
 $('proofFile').onclick=async()=>{
  const current=proofRequest;
  if(!current||!reviewing||locked)return;
  $('proofFile').disabled=true;$('proofStatus').textContent='Preparing the preview…';
  try{
   const file=await api('pdf',current.data);
   if(locked||proofRequest!==current)return;
   const a=document.createElement('a'),url=URL.createObjectURL(file);
   a.href=url;a.download='Badge-review-'+current.ref+'.pdf';document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
   $('proofStatus').textContent='Preview '+current.ref+' is ready. Print at 100% to check the size.';
  }catch(e){if(!locked&&current===proofRequest)$('proofStatus').textContent=e.message}
  finally{if(!locked&&current===proofRequest)$('proofFile').disabled=false}
 };
 $('back').onclick=$('finish').onclick=()=>{
  proofRequest=null;step(false);$('allBadges').replaceChildren();update();
 };
 $('logout').onclick=async()=>{
  try{await api('logout');close()}catch(e){if(!locked)failure(e)}
 };
 addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
 (async()=>{
  try{
   const data=await api('start');
   ownerPreview=data.ownerPreview===true;
   if(ownerPreview)document.querySelector('.headline .kicker').textContent='Owner preview';
   company=data.company;document.title=company+' badges | Recognition Direct';$('heading').textContent=company+' badges';
   sessionTimer=setTimeout(()=>close(),Math.max(0,data.remainingMs||0));
   tiers=data.tiers;
   home=data.defaultShipTo;shipTo={...home};
   for(const state of data.states)$('provinceCode').append(new Option(state,state));
   displayAddress();
   for(const t of tiers){
    const item=el('div',null,'tier');item.dataset.min=t.min;item.dataset.max=t.max;
    item.append(el('span',t.min+'–'+t.max),el('strong',cash(t.unit)+' each'));$('tiers').append(item);
   }
   $('tiers').append(el('div','1,500+ by quote','tier'));
   visible('workspace',true);startList();
  }catch(e){if(!locked)failure(e)}
  finally{if(!locked)visible('loading',false)}
 })();
})();
