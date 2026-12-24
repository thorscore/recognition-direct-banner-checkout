const $=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s)),id=k=>document.getElementById(k);
const show=(el,yes)=>el.hidden=!yes,write=(el,s)=>{el.textContent=s;show(el,!!s)},msg=s=>write(id('issue'),s);
const cash=n=>'$'+(n/100).toFixed(2),plural=(n,one,many=one+'s')=>n+' '+(n===1?one:many);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const errs={SIGN_IN_REQUIRED:'Please sign in again to access your layouts.',CODE_INVALID:'That code is incorrect or expired. Check the eight digits.',CODE_RATE_LIMIT:'Please wait before requesting another code.',DESIGN_NOT_FOUND:'That layout is unavailable.',DESIGN_STORAGE_FULL:'Remove an unused layout and try again.'};
let session=null,work=null,repeatTicket=null;
async function call(url,data,header={}){
 const opts={credentials:'same-origin',cache:'no-store',headers:header};
 if(data!==undefined){opts.method='POST';opts.headers={...header,'Content-Type':'application/json'};opts.body=JSON.stringify(data)}
 const response=await fetch(url,opts);const b=await response.json();
 if(!response.ok){if(response.status===401&&session){session=null;authState()}throw Error(errs[b.error]||b.error||'Reopen the nameplate designer.')}
 return b;
}
const act=(k,b={})=>call('./'+k,b,session?{'X-Badge-Session':session}:{});
const lib=(k,b={})=>call('./library/'+k,b,session?{'X-Badge-Session':session}:{});
const cfg=await call('./config').catch(e=>{write(id('loading'),'The team designer could not open. Try again or call (619) 465-0055.');throw e}),initial=new URLSearchParams(location.search),radio=()=>cfg.catalog.variants.find(v=>v.title.toLowerCase()===opt.mount);
const empty=()=>({name:'',title:'',copies:1});
let opt={...cfg.defaults,mount:cfg.catalog.variants.find(v=>v.id===initial.get('variant'))?.title.toLowerCase()||'desk'},people=[empty()],active=0;
let logo=null,logoKey=null,solid=false,online=false,version=0,timer,artEpoch=0,group=null,cartMode='ship',last=0,historyLayout=null;
const notice=()=>write(id('top-msg'),'');
function ask(title,detail,yes){
 const dlg=id('ask');id('ask-title').textContent=title;id('detail').textContent=detail;id('accept').textContent=yes;
 dlg.returnValue='';dlg.showModal();
 return new Promise(resolve=>dlg.addEventListener('close',()=>resolve(dlg.returnValue==='yes'),{once:true}));
}
function openStep(key){
 notice();
 for(const k of ['builder','proof'])show(id(k),k===key);
 show($('.topline'),key==='builder');show(id('reopen'),key==='builder');
 const heading=$('#'+key+' h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true})}
 window.scrollTo(0,0);
}
function count(){
 const named=people.filter(r=>r.name.trim()),n=named.reduce((total,r)=>total+(Number.isSafeInteger(r.copies)&&r.copies>0&&r.copies<=9999?r.copies:0),0);
 const ok=people.every(r=>!r.name.trim()||Number.isSafeInteger(r.copies)&&r.copies>0&&r.copies<=9999);
 id('count').textContent=plural(named.length,'name')+' · '+plural(n,'plate');
 id('sum').textContent=ok?cash(n*radio().price):'—';
 id('multiply').textContent=ok?n+' × '+cash(radio().price)+' · '+radio().title:'Check copies';
 id('to-cart').textContent=online?'Preparing…':n&&ok?'Add '+plural(n,'plate')+' to cart':'Add team to cart';
 if(editing&&!online)id('to-cart').textContent='Update team in cart';
 if(work?.paid)id('to-cart').textContent=online?'Updating…':'Create corrected proof'; id('to-cart').disabled=online||!radio().available;
}
function paint(){
 const x=++version;clearTimeout(timer);const r=people[active],name=r.name.trim();
 id('seq').textContent='Person '+(active+1)+' of '+people.length;
 id('view-label').textContent=name||'Your name';
 id('prev').disabled=active===0;id('next').disabled=active===people.length-1;
 const description=name?[name,r.title.trim()].filter(Boolean).join(' · '):'Your name';
 id('view').alt=description;id('view').style.opacity='.55';
 timer=setTimeout(async()=>{
  try{
   const data=await act('view',{options:opt,row:{name:name||'Your name',title:r.title.trim()||(!name?'Optional title':''),copies:1},logoKey});
   if(x!==version)return;
   id('view').src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(data.svg);
   id('view').style.opacity='1';show(id('view'),true);show(id('preview-error'),false);
   id('view-info').textContent=data.tiny?'Small text. Consider shortening this line or reducing the logo width.':data.fitted?'Lettering resized to fit the print area.':id('guide').checked?'8.24″ × 1.75″ print area. The dashed line won’t print.':'';
  }catch(e){if(x===version){show(id('view'),false);write(id('preview-error'),e.message)}}
 },85);
}
function highlight(){
 for(const [i,row] of all('.person').entries()){
  row.classList.toggle('active',active===i);
  const b=row.querySelector('.show');b.setAttribute('aria-pressed',String(i===active));b.textContent='Person '+(i+1)+(i===active?' · Viewing':'');
 }
}
function move(i,scroll=false){
 if(!people[i])return;
 active=i;highlight();paint();
 if(scroll)all('.person')[active]?.scrollIntoView({block:'nearest'});
}
function rows(focus=false){
 const frag=document.createDocumentFragment();
 for(const [i,r]of people.entries()){
  const el=id('row').content.firstElementChild.cloneNode(true);el.dataset.index=i;
  el.querySelector('legend').textContent='Person '+(i+1);
  for(const field of el.querySelectorAll('[data-key]')){field.value=r[field.dataset.key];field.setAttribute('aria-label',['Full name','Title','Copies'][['name','title','copies'].indexOf(field.dataset.key)]+' for person '+(i+1))}
  for(const button of el.querySelectorAll('[data-action]'))button.setAttribute('aria-label',({select:'Preview',duplicate:'Duplicate',remove:'Remove'})[button.dataset.action]+' person '+(i+1));
  frag.append(el);
 }
 id('rows').replaceChildren(frag);highlight();count();paint();
 if(focus){
  const row=all('.person')[active],field=row.querySelector('[data-key=name]');
  field.focus({preventScroll:true});field.select();row.scrollIntoView({block:'nearest'});
 }
}
function mount(){
 const desk=opt.mount==='desk';
 for(const v of cfg.catalog.variants){
  const m=v.title.toLowerCase(),b=$('[name=mount][value='+m+']');
  b.checked=(m===opt.mount);b.disabled=!v.available;id(m+'-rate').textContent=cash(v.price);
 }
 id('physical').className='physical '+opt.mount;
 id('mount-photo').src=photos[desk?0:2];
 id('mount-photo').alt=desk?'Example of the desk nameplate on a bent acrylic holder':'Wall nameplate mounted with two chrome standoffs';
 id('mount-head').textContent=desk?'Desk with holder':'Wall with standoffs';
 id('mount-desc').textContent=desk?'Two polished chrome standoffs and a clear bent acrylic holder with a rear foot.':'Two polished chrome standoffs. No holder. Use anchors suited to your wall.';
 show(id('more-photo'),desk);
 const url=new URL(location.href);url.searchParams.set('variant',radio().id);history.replaceState(null,'',url);
 count();paint();
}
function settings(){
 for(const field of all('[data-opt]')){
  const k=field.dataset.opt;
  if(field.type!=='range'&&field.value!==String(opt[k]))field.value=opt[k];
  if(field.type==='range'){
   field.value=opt[k];
   const unit=k==='tracking'?'%':'″';const out=field.closest('label').querySelector('output');out.textContent=opt[k]+unit;
   field.setAttribute('aria-valuetext',opt[k]+(k==='tracking'?' percent':' inches'));
  }
 }
 id('logo-desc').textContent=logo?.file||'Optional · PDF, EPS, SVG, PNG or JPEG · Up to 5 MB';
 show(id('clear-logo'),!!logo);
 write(id('art-note'),logo?(solid?'The logo has solid corners. Its background will print.':'Original file retained. Check that clear areas look right.'):'');
}
function refresh(){notice();msg('');settings();mount();rows()}
function disable(state){
 online=state;
 id('builder').inert=state;id('reopen').disabled=state;count();
}
async function setLogo(file){
 const epoch=++artEpoch;
 const result=file?await act('logo',{file:file.file,source:file.source}):null;
 if(epoch!==artEpoch)throw Error('Please select the logo again.');
 logo=file?{file:file.file,source:file.source,png:result.png}:null;logoKey=result?.key??null;solid=false;
 if(result)fileMode=result.kind;else fileMode='';
}
async function addLogo(file){
 if(!file||!/\.(pdf|eps|svg|jpg|jpeg|png)$/i.test(file.name)||/^RD-.+-(template|reference|planning)/i.test(file.name))throw Error('Choose your finished logo, without template guides.');
 if(file.size>5242880||!file.size)throw Error('Choose an artwork file up to 5 MB.');
 const source=await new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(Error('The file could not be read.'));r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(file)});
 await setLogo({file:file.name,source});
}

function displayError(e){msg(e.message);id('issue').scrollIntoView({block:'nearest'})}
id('choose-logo').onclick=()=>{id('logo').value='';id('logo').click()};
id('logo').onchange=async()=>{
 const f=id('logo').files[0];if(!f)return;
 disable(true);
 try{write(id('art-note'),'Preparing your logo…');await addLogo(f);settings();paint();msg('')}
 catch(e){write(id('art-note'),e.message+' The previous layout is unchanged.')}
 finally{disable(false)}
};
id('clear-logo').onclick=async()=>{await setLogo(null);settings();paint()};
id('mounts').onchange=e=>{opt.mount=e.target.value;mount();msg('')};
id('more-photo').onclick=()=>{id('mount-photo').src=id('mount-photo').src===photos[0]?photos[1]:photos[0]};
for(const field of all('[data-opt]'))field.oninput=()=>{
 opt[field.dataset.opt]=field.type==='range'?field.valueAsNumber:field.value;
 settings();paint();msg('');
};
id('guide').onchange=()=>{show(id('safe'),id('guide').checked);paint()};
id('prev').onclick=()=>move(active-1,true);id('next').onclick=()=>move(active+1,true);
const getIndex=target=>Number(target.closest('.person').dataset.index);
id('rows').addEventListener('focusin',e=>{if(e.target.matches('[data-key]')&&active!==getIndex(e.target))move(getIndex(e.target))});
id('rows').oninput=e=>{
 if(!e.target.matches('[data-key]'))return;
 const i=getIndex(e.target),k=e.target.dataset.key;
 people[i][k]=k==='copies'?e.target.valueAsNumber:e.target.value;
 if(i!==active)move(i);else if(k!=='copies')paint();
 count();msg('');
};
id('rows').onclick=e=>{
 const b=e.target.closest('[data-action]'),item=e.target.closest('.person');if(!item)return;
 const i=getIndex(item);
 if(!b||b.dataset.action==='select'){if(active!==i)move(i);return}
 if(b.dataset.action==='duplicate'){people.splice(i+1,0,{...people[i]});active=i+1}
 if(b.dataset.action==='remove'){people.splice(i,1);if(!people.length)people.push(empty());active=Math.min(i,people.length-1)}
 msg('');rows(true);
};
id('add').onclick=()=>{active=people.length;people.push(empty());msg('');rows(true)};
id('paste').onclick=()=>{show(id('paste-box'),true);id('pasted').focus()};
id('cancel-paste').onclick=()=>{show(id('paste-box'),false);id('pasted').value=''};
id('import-names').onclick=()=>{
 try{
  const result=id('pasted').value.split(/\r?\n/).filter(row=>row.trim()).map((line,i)=>{
   const cells=line.split('\t').map(v=>v.trim());
   const [name,title='',n]=cells;
   if(!name||name.length>180||title.length>180||cells.length>3||n&&!/^[1-9]\d{0,3}$/.test(n))throw Error('Check pasted line '+(i+1)+'. Use up to three columns and whole copies.');
   return {name,title,copies:n?Number(n):1};
  });
  if(!result.length)throw Error('Paste at least one name.');
  if(people.length===1&&!people[0].name.trim()&&!people[0].title.trim())people=[];
  active=people.length;people=people.concat(result);show(id('paste-box'),false);id('pasted').value='';msg('');rows();move(active,true);
 }catch(e){displayError(e)}
};
let fileMode='',lock=false,nonce=crypto.randomUUID();
const keysFor=g=>({team:g.id,rev:g.rev}),proofFor=g=>({...keysFor(g),proofHash:g.proofHash});
const mint=()=>crypto.randomUUID();
const btn=(id,label,cls='outline')=>'<button type="button" id="'+id+'" class="'+cls+'">'+label+'</button>';
const message=(id='err')=>'<p class="warning" role="alert" id="'+id+'" hidden></p>';
function names(g){
 return g.people.map((p,i)=>'<div class="summary-row"><div><b>'+esc(p.name)+'</b>'+(p.title?'<small>'+esc(p.title)+'</small>':'')+(g.fit[i].tiny?'<small>Check small text on the proof.</small>':g.fit[i].fitted?'<small>Resized to fit.</small>':'')+'</div><span>'+plural(p.copies,'copy','copies')+' · '+cash(p.copies*g.unit)+'</span></div>').join('');
}
const line=(a,b)=>'<div class="price-line"><b>'+a+'</b><strong>'+b+'</strong></div>';
function feedback(text,node='err'){
 const p=id(node)||id('top-msg');write(p,text);if(text)p.scrollIntoView({block:'nearest'});
}
function on(k,task,node='err'){
 const b=id(k);if(!b)return;
 b.onclick=async()=>{
  if(lock)return;
  lock=true;b.disabled=true;
  try{await task()}catch(e){feedback(e.message,node)}
  finally{lock=false;if(b.isConnected&&!b.dataset.keep)b.disabled=false}
 };
}
function resetReference(){
 work=repeatTicket=group=editing=null;pendingReview=false;nonce=mint();
 show(id('context'),false);id('context').replaceChildren();
 id('save').hidden=false;
 id('mounts').inert=false;
}
function clearPrivate(){
 for(const name of ['proof','roster-review'])id(name).replaceChildren();
}
function resetAll(){
 resetReference();clearPrivate();historyLayout=null;people=[empty()];opt={...cfg.defaults};active=0;
 logo=logoKey=null;solid=false;fileMode='';id('pasted').value='';id('logo').value='';id('layout-name').value='';
 show(id('paste-box'),false);refresh();openStep('builder');
}
const photos=["https://cdn.shopify.com/s/files/1/0865/5762/2568/files/rd-acrylic-desk-blue.webp?v=1798050764&width=760","https://cdn.shopify.com/s/files/1/0865/5762/2568/files/rd-acrylic-desk-burgundy.webp?v=1798050764&width=760","https://cdn.shopify.com/s/files/1/0865/5762/2568/files/rd-acrylic-wall-green.webp?v=1798050764&width=760"];
const route=new URLSearchParams(location.search);
const requested=route.get('proof'),editId=route.get('edit');
let editing=null,pendingReview=!!(requested||editId);
function tell(type,body={}){
 if(window.parent!==window)window.parent.postMessage({type:'rd-team-'+type,...body},cfg.site);
}
async function transfer(saved){
 if(window.parent===window)throw Error('Open the team designer on the Recognition Direct product page to add this group.');
 const token=crypto.randomUUID();
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>finish('Please check your cart before trying again.'),35000);
  const receive=e=>{
   if(e.origin!==cfg.site||e.source!==window.parent||e.data?.type!=='rd-team-result'||e.data.token!==token)return;
   finish(e.data.error);
  };
  function finish(error){
   window.removeEventListener('message',receive);clearTimeout(timer);
   if(error)reject(Error(error));else resolve();
  }
  window.addEventListener('message',receive);
  tell('add',{token,item:saved.item,replace:editing});
 });
}
async function resume(){
 if(!pendingReview)return;
 if(requested){
  if(!session)return;
  const [team,rev]=requested.split('.');
  const g=await act('proof-open',{team,rev:Number(rev)});
  pendingReview=false;library.close();showProof(g);return;
 }
 if(editId){
  const saved=await act('edit',{team:editId,rev:1});
  if(saved.paid)throw Error('Open the current proof under Saved layouts & proofs.');
  if(saved.logo)await setLogo(saved.logo);
  opt=saved.options;people=saved.people;active=0;editing=editId;pendingReview=false;nonce=mint();
  refresh();library.close();
  write(id('context'),'Editing team '+editId.slice(0,8).toUpperCase()+'. The existing team stays in your cart until you update it.');
 }
}
async function begin(){
 try{
  const s=await lib('session');session=s.session;authState();
  refresh();show(id('loading'),false);show(id('workspace'),true);tell('ready');
  if(pendingReview){
   try{
    if(requested&&!session){await showLibrary();say('Sign in with the email you used at checkout to review your proof.');return}
    await resume();
   }catch(e){await showLibrary();say(session?e.message:'Use the original browser or sign in with the email used to create this team.')}
  }else if(route.get('library'))await showLibrary();
 }catch(e){write(id('loading'),e.message)}
}
const formRowsValid=()=>{
 for(const [i,r]of people.entries()){
  const k=!r.name.trim()?'name':!Number.isInteger(r.copies)||r.copies<1||r.copies>9999?'copies':'';
  if(!k)continue;
  move(i);const f=all('.person')[i].querySelector('[data-key='+k+']');
  const error=k==='name'?'Enter a name or remove this row.':'Enter a whole number of copies from 1 to 9,999.';
  msg('Person '+(i+1)+' · '+error);f.focus();f.setCustomValidity(error);f.reportValidity();f.setCustomValidity('');return false;
 }
 return true;
};
const touch=()=>{if(!online)nonce=mint()};
id('builder').addEventListener('input',touch);
id('builder').addEventListener('click',e=>{if(e.target.closest('button'))touch()});
id('to-cart').onclick=async()=>{
 if(online||lock||!formRowsValid())return;
 lock=true;msg('');
 try{
  const duplicate=new Set(people.map(p=>[p.name,p.title].map(v=>v.toLowerCase().trim().replace(/\s+/g,' ')).join('\n'))).size!==people.length;
  if(duplicate&&!await ask('Two rows have the same name and title','Review the list to avoid printing the same plate twice. Keep separate rows only if you want both.','Keep both rows'))return;
  if(work?.paid&&!await ask('Replace the previous proof?','This will withdraw the old approval and shop files. You’ll review a new proof for the same order.','Create corrected proof'))return;
  disable(true);
  const saved=await act('cart',{options:opt,rows:people,logoKey,repeat:repeatTicket,request:nonce,confirmsDuplicates:duplicate,...(work?{team:work.team,rev:work.rev}:{})});
  repeatTicket=null;
  if(['APPROVED','PROOF'].includes(saved.status)){
   nonce=mint();work=null;showProof(saved);
  }else{
   await transfer(saved);msg('Team added. Opening your cart…');
  }
 }catch(e){displayError(e)}finally{disable(false);lock=false}
};
async function pdfFile(g){
 const r=await fetch('./proof-pdf',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',...(session?{'X-Badge-Session':session}:{})},body:JSON.stringify(keysFor(g))});
 if(!r.ok)throw Error((await r.json()).error);
 const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=url;a.download='RD-Team-proof-r'+g.rev+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function showProof(g){
 group=g;const box=id('proof'),approved=g.status==='APPROVED',request=mint(),seen=new Set();
 box.innerHTML='<p class="eyebrow">Team proof · Revision '+g.rev+' · '+g.mount+'</p><h2>'+(approved?'Proof approved':'Check your team proof')+'</h2>'+
 '<p>'+plural(g.people.length,'name')+' · '+plural(g.copies,'plate')+' · 10″ × 2″ each. Check spelling, title, colors and copies. The artwork reads from the front.</p>'+
 btn('pdf','Download full proof PDF')+'<p class="muted" id="progress" role="status"></p><div id="proof-list"></div>'+
 (approved?'<p class="confirm">Your approval was recorded. The shop can now review this revision for production.</p>':'<label class="choice"><input id="ok" type="checkbox" disabled><span>I checked all names, titles, artwork and copies on revision '+g.rev+'.</span></label>')+message()+
 '<div class="actions">'+btn('correction','Make corrections','link')+(approved?btn('done','Start a new team','primary'):btn('approve','Approve this proof','primary'))+'</div>'+
 '<p class="muted">You can find past proofs in Saved layouts after signing in with your checkout email.</p>';
 on('pdf',()=>pdfFile(g));
 if(!approved){id('approve').disabled=true;id('ok').onchange=e=>{id('approve').disabled=!e.target.checked||seen.size!==g.people.length}}
 const update=()=>{
  if(approved)return;
  id('progress').textContent=seen.size+' of '+g.people.length+' designs opened. Check each one before approval.';
  id('ok').disabled=seen.size!==g.people.length;
 };
 const tasks=[];
 for(const [i,r] of g.people.entries()){
  const s=document.createElement('section');
  s.innerHTML='<h3>'+esc(r.name)+' · '+plural(r.copies,'copy','copies')+'</h3>'+(r.title?'<p>'+esc(r.title)+'</p>':'')+'<img hidden alt="Nameplate '+(i+1)+'"><button type="button" class="link">Check plate '+(i+1)+'</button>';
  const b=s.querySelector('button');
  b.onclick=async()=>{
   if(b.disabled)return;b.disabled=true;
   try{
    const p=await act('proof-seen',{...proofFor(g),index:i}),img=s.querySelector('img');
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(p.svg);await img.decode();
    if(!s.isConnected)return;img.hidden=false;seen.add(i);b.textContent='✓ Plate '+(i+1)+' shown';update();
   }catch(e){if(s.isConnected){feedback(e.message);b.disabled=false}}
  };
  id('proof-list').append(s);tasks.push(b);
 }
 update();tasks[0].click();
 if(tasks.length>4){
  const display=document.createElement('button');display.className='outline';display.textContent='Open all designs for review';display.type='button';
  id('progress').before(display);display.onclick=async()=>{display.disabled=true;for(const b of tasks){if(!b.isConnected)break;if(!b.disabled)await b.onclick()}display.disabled=false};
 }
 on('approve',async()=>{
  if(seen.size!==g.people.length||!id('ok').checked)return;
  await act('approve',{...proofFor(g),request,confirm:true});showProof({...g,status:'APPROVED'});
 });
 on('correction',async()=>{
  const saved=await act('edit',keysFor(g));disable(true);
  try{
   if(!logoKey||logo?.source!==saved.logo?.source)await setLogo(saved.logo);
   opt={...saved.options};people=saved.people;active=0;repeatTicket=null;nonce=mint();
   work={paid:true,...keysFor(g)};refresh();
   id('mounts').inert=true;id('save').hidden=true;
   write(id('context'),'Correcting revision '+g.rev+'. Keep the same mounting style and '+plural(g.copies,'plate')+'. Saving replaces the previous approval.');
   const back=document.createElement('button');back.type='button';back.className='link';back.textContent='Discard changes and return to proof';
   back.onclick=()=>{showProof(g)};id('context').append(' ',back);openStep('builder');
  }finally{disable(false)}
 });
 on('done',()=>resetAll());openStep('proof');
}
async function showHistory(){
 const h=id('history');h.replaceChildren();
 const data=await lib('history');
 if(!data.groups.length){h.textContent='No previous teams for this address.';return}
 for(const record of data.groups){
  const block=document.createElement('article');block.className='past';
  if(record.missing){block.textContent='Previous artwork unavailable. Ask the shop for help or upload a new file.';h.append(block);continue}
  const ref={team:record.id,rev:record.current};
  block.innerHTML='<strong>'+(record.mount==='wall'?'Wall':'Desk')+' · '+plural(record.count,'name')+' · '+plural(record.copies,'plate')+'</strong><small>Revision '+record.current+' · '+(record.status==='APPROVED'?'Approved':'Needs your review')+' · '+esc(record.order+' · '+record.id.slice(0,8).toUpperCase())+'</small>';
  const open=document.createElement('button');open.type='button';open.className='link';open.textContent='View proof';
  open.onclick=async()=>{try{const g=await act('proof-open',ref);library.close();showProof(g)}catch(e){say(e.message)}};
  block.append(open);
  if(record.status==='APPROVED'){
   const repeat=document.createElement('button');repeat.className='link';repeat.type='button';repeat.textContent='Review & repeat this team';
   repeat.onclick=async()=>{try{const g=await lib('review-past',ref);reviewOld(g)}catch(e){say(e.message)}};block.append(repeat);
  }
  h.append(block);
 }
}
function reviewOld(g){
 const p=id('roster-review');
 p.innerHTML='<p class="eyebrow">Previous approval · Revision '+g.rev+'</p><h2 id="old-title">Review the previous roster</h2>'+
 '<p>These names will be used again. For new employees, open a saved layout with a blank list instead.</p>'+
 names(g)+line(plural(g.copies,'plate')+' · '+g.mount,cash(g.copies*g.price))+
 '<label class="choice"><input type="checkbox" id="again"><span>I reviewed this entire list and want to reuse these names and copy counts.</span></label>'+
 '<p class="muted">This replaces your draft. You can edit the names before adding them to a new cart. A new proof is required.</p>'+message('past-error')+
 '<div class="actions">'+btn('no-repeat','Go back','link')+btn('yes-repeat','Use reviewed roster','primary')+'</div>';
 p.showModal();id('yes-repeat').disabled=true;id('again').onchange=e=>{id('yes-repeat').disabled=!e.target.checked};
 id('no-repeat').onclick=()=>p.close();
 on('yes-repeat',async()=>{
  const x=await lib('confirm-past',{token:g.token,copies:g.copies,confirm:id('again').checked,proofHash:g.proofHash});
  await setLogo(x.logo);
  p.close();library.close();resetReference();clearPrivate();
  people=x.people;opt={...x.options};repeatTicket=x.token;active=0;refresh();openStep('builder');
  write(id('context'),'Reviewed team · Edit anything that has changed. Your previous order stays intact.');
 },'past-error');
}

// Only the layout and the shared logo belong in the saved-design library.
const library=id('library'),say=s=>write(id('library-msg'),s);
async function list(){
 await showHistory(); const r=await lib('list');const el=id('library-list');el.replaceChildren();
 if(!r.designs.length)el.textContent='No saved layouts yet.';
 for(const d of r.designs){
  const row=document.createElement('div');row.className='saved-row';
  const title=document.createElement('span');title.textContent=d.label;
  const open=document.createElement('button');open.className='link';open.dataset.open='';open.textContent='Use layout';
  const remove=document.createElement('button');remove.className='link';remove.textContent='Delete';
  row.append(title,open,remove);el.append(row);
  open.onclick=async()=>{
   try{
    if(!await ask('Use this saved layout?','This replaces your current draft with the saved logo and layout. You’ll start with a blank employee list.','Use layout'))return;
    const saved=await lib('open',{id:d.id});await setLogo(saved.logo);
    resetReference();opt={...saved.options};people=[empty()];active=0;historyLayout=d.id;
    id('pasted').value='';id('logo').value='';show(id('paste-box'),false);
    id('layout-name').value=saved.label;library.close();refresh();id('issue').textContent='';
    write(id('top-msg'),'Opened “'+saved.label+'”. Add new names below. Prices use the current mount.');window.scrollTo(0,0);
   }catch(e){say(e.message)}
  };
  remove.onclick=async()=>{
   try{if(await ask('Delete saved layout?','Only this saved layout will be removed. It won’t change the current draft.','Delete')){await lib('remove',{id:d.id});await list();say('Saved layout removed.')}}
   catch(e){say(e.message)}
  };
 }
}
function authState(){show(id('saved'),!!session);show(id('auth'),!session)}
async function showLibrary(){
 if(online)return;
 say('');library.showModal();
 try{
  session=(await lib('session')).session;authState();if(session)await list();
 }catch(e){say(e.message)}
}
id('email').onkeydown=e=>{if(e.key==='Enter')id('code').click()};
id('close').onclick=()=>{pendingReview=false;library.close()};id('save').onclick=showLibrary;id('reopen').onclick=showLibrary;
function blankCode(){
 id('code-help').textContent='';id('pass').value='';show(id('verify'),false);last=null;
}
id('code').onclick=async()=>{
 say('');id('code').disabled=true;
 try{
  const challenge=await lib('code',{email:id('email').value.trim()});
  last=challenge.challenge;id('code').textContent='Request a new code';
  show(id('verify'),true);id('code-help').textContent='Check your email for the newest eight-digit code.';id('pass').value='';id('pass').focus();
 }catch(e){say(e.message)}finally{id('code').disabled=false}
};
id('signin').onclick=async()=>{
 try{session=(await lib('verify',{challenge:last,code:id('pass').value.trim()})).session;
  blankCode();authState();await list();say('Email verified. Save a layout or open one below.');
  if(pendingReview)await resume();else id('layout-name').focus();
 }catch(e){say(e.message)}
};
id('store').onclick=async()=>{
 const label=id('layout-name').value.trim();if(!label){say('Give this layout a name.');id('layout-name').focus();return}
 id('store').disabled=true;
 try{
  await lib('save',{schema:'rd-plate-layout.v1',requestKey:crypto.randomUUID(),label,options:opt,logo});
  await list();say('Saved your layout without employee details.');
 }catch(e){say(e.message)}finally{id('store').disabled=false}
};
id('signout').onclick=async()=>{
 if(!await ask('Sign out and clear the designer?','Unsaved changes and this employee list will be cleared. Saved layouts remain in your account.','Sign out'))return;
 try{
  await lib('sign-out');session=null;blankCode();authState();
  id('email').value='';resetReference();version++;artEpoch++;people=[empty()];active=0;opt={...cfg.defaults};group=null;historyLayout=null;
  clearPrivate();id('history').replaceChildren(); id('layout-name').value='';id('pasted').value='';id('logo').value='';id('library-list').replaceChildren();id('view').removeAttribute('src');show(id('view'),false);show(id('paste-box'),false);
  await setLogo(null);refresh();library.close();

  write(id('top-msg'),'Signed out. This workspace is clear.');
 }catch(e){say(e.message)}
};
id('pass').onkeydown=e=>{if(e.key==='Enter')id('signin').click()};
id('layout-name').onkeydown=e=>{if(e.key==='Enter')id('store').click()};
window.addEventListener('message',e=>{
 if(e.source!==window.parent||e.origin!==cfg.site||e.data?.type!=='rd-team-library'||library.open||online)return;
 showLibrary();
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
await begin();
