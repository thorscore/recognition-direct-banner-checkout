import {limits,templates,paint,validStudio,logoStyle} from './layout.js';
import {badgeLogoPreview,orderVectorPreview} from '/badge-preview/logo-preview.js';
import {attachments,optionLabel,lanyardColors,colorLabel} from './attachments.js';
import {checkoutClient,price} from './orders.js';
const $=id=>document.getElementById(id), usd=cents=>'$'+(cents/100).toFixed(2);
const by=(id,event,fn)=>$(id).addEventListener(event,fn);
const person=(name='',title='')=>({id:crypto.randomUUID(),name,title,copies:1,photo:null,crop:{x:.5,y:.5,zoom:1}});
const bytes=raw=>Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt());
let s,template,original,portrait,active=0,reviewing=false,busy=false,quoted=false;
const client=checkoutClient(),current=()=>s.people[active];
async function image(url){const img=new Image();img.src=url;await img.decode();return img;}
const vectors=new Map([['eps','application/postscript'],['svg','image/svg+xml'],['pdf','application/pdf']]);
async function asset(file,logo=false){
  if(!file.size||file.size>5*1024*1024)throw Error('Choose a nonempty file up to 5 MB.');
  const ext=file.name.split('.').pop().toLowerCase();
  const type=vectors.get(ext);
  if(type&&!logo)throw Error('Use a PNG, JPG or WebP for staff photos.');
  // Windows frequently supplies blank or generic MIME types for EPS and SVG.
  if(type&&file.type!==type)file=new File([file],file.name,{type});
  if(!type&&!['image/png','image/jpeg','image/webp'].includes(file.type)){
    throw Error(logo?'Use an EPS, SVG, PDF, PNG, JPG or WebP logo.':'Use a PNG, JPG or WebP for staff photos.');
  }
  let preview=file;
  if(type){
    // Only a rendered image reaches the canvas. Keep the source for checkout.
    preview=await (s.id?orderVectorPreview(file):badgeLogoPreview(file,{selfContained:true}));
  }
  const url=URL.createObjectURL(preview);
  try{
    const img=await image(url);
    if(img.width*img.height>32000000)throw Error('Choose a smaller image, up to 32 megapixels.');
    if(type){
      const sample=document.createElement('canvas');
      sample.width=sample.height=128;
      const ctx=sample.getContext('2d');
      ctx.drawImage(img,0,0,128,128);
      if(!ctx.getImageData(0,0,128,128).data.some((v,i)=>i%4===3&&v)){
        throw Error('No visible artwork was found. Check your logo file and try again.');
      }
    }
    const base64=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=no;r.readAsDataURL(file);});
    return {file,img,base64,vector:Boolean(type),id:crypto.randomUUID()};
  }finally{URL.revokeObjectURL(url);}
}
// Only a visible, working letter design qualifies. Staff review links and
// manual codes never receive the tagged sample response. No visitor IDs.
let letterIndustry;
async function notifyOpen(){
  if(!letterIndustry||document.visibilityState!=='visible')return;
  const industry=letterIndustry;letterIndustry=null;
  document.removeEventListener('visibilitychange',onVisible);
  // A different company's link may only change the URL fragment. The editor
  // reloads for that change, so suppress refreshes of this history entry only.
  if(history.state?.letterShown)return;
  try{history.replaceState({...history.state,letterShown:true},'');}catch{}
  const input=new TextEncoder().encode('rd-letter-open-v1:'+location.hash.slice(1));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',input));
  const token=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
  // No design code, logo, company name, person or contact details in this request.
  const options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({industry,token}),
    credentials:'same-origin',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',keepalive:true};
  const report=()=>fetch('/photo-id/api/letter-open',options);
  try{const response=await report();if(response.status<500)return;}catch{}
  setTimeout(()=>{void report().catch(()=>{});},5000);
}
function onVisible(){void notifyOpen().catch(()=>{});}
async function openTemplate(){
  const key=location.hash.slice(1);
  if(!/^[a-zA-Z0-9_-]{22}$/.test(key))throw Error();
  const raw=bytes(key);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',raw));
  const tag=Array.from(hash.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
  const url=new URL('./samples/'+tag+'.txt',location.href);
  const tracking=new URLSearchParams(location.search);
  if(tracking.get('utm_source')==='direct_mail'&&tracking.get('utm_medium')==='print'&&tracking.get('utm_campaign')==='new_year_new_badges_2027'&&['home_care','dental'].includes(tracking.get('utm_content'))){
    for(const k of ['utm_source','utm_medium','utm_campaign','utm_content'])url.searchParams.set(k,tracking.get(k));
  }
  const res=await fetch(url,{cache:'no-store',credentials:'omit'});if(!res.ok)throw Error();
  const data=new Uint8Array(await res.arrayBuffer()),secret=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  const obj=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12)},secret,data.slice(12))));
  if(!validStudio(obj.style,obj.photo))throw Error();
  const industry=res.headers.get('X-Badge-Letter');
  if(industry&&industry===tracking.get('utm_content'))letterIndustry=industry;
  return obj;
}
function invalidate(){
  quoted=false;$('checkout').hidden=true;$('quote').hidden=false;$('summary').textContent='';$('error').textContent='';
  const ship=$('delivery').value==='ship';
  $('pickup').hidden=ship;$('address').hidden=!ship;$('address').querySelectorAll('input').forEach(el=>el.disabled=!ship);
  $('quote').textContent=ship?'Calculate shipping':'Confirm free pickup';
}
function trouble(msg){
  $('error').textContent=msg;$('error').focus();$('error').scrollIntoView({block:'center'});
}
function draw(canvas,p){
  return paint(canvas,logoStyle(s.style,s.logo),p,s.logo?.img,p.photo?.img||portrait,300,s.id&&attachments[s.fastener].slot);
}
// The compact preview never changes the size of the form or its scroll position.
const dock=document.createElement('div'),mini=document.createElement('canvas'),indicator=document.createElement('span');
dock.id='dock';mini.setAttribute('aria-hidden','true');
const step=(id,label,symbol)=>{
  const button=document.createElement('button');button.type='button';button.className='link';
  button.setAttribute('aria-label',label);button.textContent=symbol;button.onclick=()=>$(id).click();return button;
};
const left=step('prev','Previous badge','‹'),right=step('next','Next badge','›');
dock.append(left,mini,right,indicator);$('studio').append(dock);
function follow(){
  const visible=!reviewing&&!$('app').hidden&&$('face').getBoundingClientRect().bottom<5;
  document.body.classList.toggle('editing',visible);
}
function updateMount(){
  if(!s.id)return;
  const isLanyard=s.fastener==='lanyard',option=attachments[s.fastener];
  $('colorField').hidden=!isLanyard;
  $('lanyardColor').disabled=!isLanyard;
  $('attachmentHelp').hidden=false;
  $('attachmentHelp').textContent=option.slot
    ?'Each ID includes a free slot at the top. The dashed outline shows where it will be punched.'
    :'This choice applies to every ID in your order. The cards will be unpunched.';
  $('mountSummary').hidden=false;
  $('mountSummary').textContent=option.name+(isLanyard?' in '+s.lanyardColor:'')+
    (option.slot?' · Free punched slot':' · Unpunched')+' · '+usd(price(s).cents)+' per ID';
}
function render(){
  const p=current(),n=s.people.length,{qty,cents,total}=price(s);
  updateMount();
  const plan=draw($('face'),p);
  $('face').setAttribute('aria-label',[s.id?'Photo ID':'Name badge',p.name,p.title].join(', '));
  $('who').textContent=p.name.trim()||'New team member';
  $('count').textContent='Person '+(active+1)+' of '+n;
  $('prev').disabled=active===0;$('next').disabled=active>=n-1;$('remove').disabled=n===1;$('add').disabled=n>=(s.id?50:100);
  mini.width=$('face').width;mini.height=$('face').height;mini.getContext('2d').drawImage($('face'),0,0);
  left.disabled=$('prev').disabled;right.disabled=$('next').disabled;
  indicator.textContent='Person '+(active+1)+' of '+n+' · '+(qty>(s.id?50:1499)?'By quote':usd(total)+' subtotal');
  $('breakdown').textContent=qty+' × '+usd(cents)+' each';
  const tooMany=qty>(s.id?50:1499);
  $('total').textContent=tooMany?'By quote':usd(total);
  $('notice').textContent=tooMany?'Please email us for a larger order.':plan.warnings[0]||(!p.name.trim()||sampleName(p)?'Replace the sample name with a team member’s name.':s.id&&!p.photo?'Add a staff photo to replace the sample.':'');
  if(!s.logo||s.logo===original)$('logo').value='';
  $('logoStatus').textContent=!s.logo?'Logo removed.':s.logo===original?'':'Current logo: '+s.logo.file.name;
  const r=plan.logoRect;
  const low=r&&Math.min(s.logo.img.width*72/r.w,s.logo.img.height*72/r.h)<300;
  $('quality').textContent=low?'This logo may look soft when printed. Replace it with a high-resolution file or email us the original before printing.':'';
}
function sampleName(p){return p.name.trim().replace(/\s+/g,' ').toLowerCase()===template.name.toLowerCase();}
function fill(){
  const p=current();
  for(const [key,val] of Object.entries({person:p.name,title:p.title,copies:p.copies,...s.style}))$(key).value=val;
  $('image').value='';$('crop').hidden=!p.photo;
  for(const k of ['zoom','x','y'])$(k).value=p.crop[k];
  for(const el of document.querySelectorAll('input[type=range]'))el.previousElementSibling.value=el.value;
  render();
}
function change(){invalidate();render();}
function addTools(){
  for(const [k,label] of Object.entries({primary:'Main',accent:'Accent',ink:'Name',sub:'Title',paper:'Background'})){
    const el=document.createElement('input'),wrap=document.createElement('label');el.id=k;el.type='color';
    wrap.append(label,el);$('colors').append(wrap);
    el.oninput=()=>{s.style[k]=el.value;change();};
  }
  const ranges={...limits,zoom:[1,3],x:[0,1],y:[0,1]};
  for(const [k,[min,max]] of Object.entries(ranges)){
    const crop=k.length<=4,part=crop?'crop':k.replace(/[XY]$|Size$/,'');
    const label=document.createElement('label'),el=document.createElement('input'),out=document.createElement('output');
    const what=crop?{zoom:'Photo zoom',x:'Photo left / right',y:'Photo up / down'}[k]:part[0].toUpperCase()+part.slice(1)+(k.endsWith('Size')?' size (%)':k.endsWith('X')?' left / right':' up / down');
    el.id=k;el.type='range';el.min=min;el.max=max;el.step=crop?.01:1;label.append(what,out,el);$(crop?'crop':part+'Tools').append(label);
    el.oninput=()=>{(crop?current().crop:s.style)[k]=+el.value;out.value=el.value;change();};
  }
}
function selectPerson(index){active=index;fill();}
function review(on){
  reviewing=on;invalidate();$('consent').checked=false;
  $('order').hidden=!on;$('design').hidden=on;
  if(on){
    $('team').replaceChildren();
    for(const [index,p] of s.people.entries()){
      const li=document.createElement('li'),canvas=document.createElement('canvas'),text=document.createElement('span');
      const plan=draw(canvas,p);
      const problem=!p.name.trim()||sampleName(p)?'Enter a team member’s name to replace the sample.':s.id&&!p.photo?'Choose a staff photo for '+p.name+'.':!(Number.isInteger(p.copies)&&p.copies>=1)?'Enter a whole number of copies.':plan.warnings[0];
      if(problem){review(false);selectPerson(index);trouble(problem);return;}
      text.textContent=p.name+' × '+p.copies+(p.title?'\n'+p.title:'');li.append(canvas,text);$('team').append(li);
    }
    if(price(s).qty>(s.id?50:1499)){review(false);trouble('Please email us for a quote for this many badges.');return;}
  }
  follow();
  (on?$('order'):$('studio')).scrollIntoView({block:'start'});
}
function wire(){
  for(const [id,key] of [['person','name'],['title','title'],['copies','copies']])by(id,'input',()=>{current()[key]=id==='copies'?Number($(id).value):$(id).value;change();});
  by('layout','change',()=>{
    const l=$('layout').value;
    if(l==='band')s.style.sub='#ffffff';else if(s.style.layout==='band')s.style.sub='#142033';
    s.style.layout=l;invalidate();fill();
  });
  by('lanyardColor','change',()=>{s.lanyardColor=$('lanyardColor').value;change();});
  by('fastener','change',()=>{s.fastener=$('fastener').value;change();});
  by('add','click',()=>{s.people.push(person('',current().title));selectPerson(s.people.length-1);$('person').focus();});
  by('remove','click',()=>{if(s.people.length>1&&(!current().name||confirm('Remove this person and their copies?'))){s.people.splice(active,1);selectPerson(Math.min(active,s.people.length-1));}});
  by('prev','click',()=>selectPerson(active-1));by('next','click',()=>selectPerson(active+1));
  for(const id of ['image','logo'])by(id,'change',async()=>{
    const file=$(id).files[0],p=current();if(!file||busy)return;
    busy=true;$('studio').inert=true;
    try{
      if(id==='logo')$('logoStatus').textContent='Preparing your logo preview…';
      const art=await asset(file,id==='logo');
      if(id==='logo')s.logo=art;else{p.photo=art;p.crop={x:.5,y:.5,zoom:1};}
      invalidate();fill();
    }catch(e){
      $(id).value='';$('studio').inert=false;render();
      trouble(e instanceof TypeError||e instanceof DOMException?'We couldn’t preview this file. Please try again or choose another file.':e.message);
    }
    finally{busy=false;$('studio').inert=false;}
  });
  by('restore','click',()=>{s.logo=original;change();});by('clear','click',()=>{s.logo=null;change();});
  by('reset','click',()=>{s.style={...template.style};s.logo=original;invalidate();fill();});
  by('review','click',()=>review(true));by('back','click',()=>review(false));
  by('order','input',invalidate);by('delivery','change',invalidate);
  by('studio','keydown',e=>{if(!reviewing&&e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault();});
  by('studio','submit',async e=>{
    e.preventDefault();if(!reviewing||busy||!$('consent').checked)return;
    const val=k=>$(k).value.trim();
    if(!val('org')||!val('buyer')){trouble('Please enter your name and company.');return;}
    const delivery=val('delivery'),destination={address1:val('street'),address2:val('unit'),city:val('city'),provinceCode:val('state').toUpperCase(),zip:val('zip'),countryCode:'US'};
    if(delivery==='troy')Object.assign(destination,{address1:'',address2:'',city:'',provinceCode:'',zip:''});
    const contact={company:val('org'),name:val('buyer'),phone:val('phone')};
    const details={destination,delivery,contact,email:val('email').toLowerCase(),notes:val('notes')};
    busy=true;$('studio').inert=true;$('error').textContent='';
    $('summary').textContent=quoted?'Opening your Shopify checkout…':'Checking your order and delivery…';
    try{
      if(quoted){location.assign(await client.submit());return;}
      const shipping=await client.prepare(s,details);
      $('summary').textContent=(delivery==='ship'?'Shipping '+usd(shipping):'Free pickup')+' · '+usd(price(s).total+shipping)+' before tax';
      quoted=true;$('quote').hidden=true;$('checkout').hidden=false;
    }catch(err){invalidate();$('studio').inert=false;trouble(err.message);}
    finally{busy=false;$('studio').inert=false;}
  });
  window.addEventListener('scroll',follow,{passive:true});
  window.addEventListener('resize',follow,{passive:true});
  window.addEventListener('pageshow',e=>{if(e.persisted){$('studio').inert=false;invalidate();}});
}
by('find','submit',e=>{e.preventDefault();location.hash=$('key').value.trim();location.reload();});
window.addEventListener('hashchange',()=>location.reload());
async function start(){
  template=await openTemplate();
  original=await asset(new File([bytes(template.logo)],'logo.png',{type:'image/png'}));
  const id=template.photo;
  if(id){
    portrait=await image('./portrait.jpg');
    await Promise.all([document.fonts.load('700 18px Studio'),document.fonts.load('400 14px Studio')]);
  }
  s={id,logo:original,people:[person(template.name,template.title)],style:{...template.style},fastener:id?'none':'magnetic',lanyardColor:'blue'};
  $('company').textContent=template.company;$('org').value=template.company;
  $('intro').textContent='We started with your logo. Edit the sample, add your team and review each badge before checkout.';
  $('type').textContent=id?'Team ordering · Photo IDs':'Team ordering · Name badges';
  $('headshot').hidden=!id;$('size').textContent=id?'3⅜ × 2⅛ in · Front only':'3 × 1½ in · Full color';
  $('copies').max=id?50:1499;
  for(const [k,v] of Object.entries(id?templates.id:templates.name))$('layout').add(new Option(v,k));
  if(id){
    $('fastenerLabel').textContent='Attachment';
    for(const key of Object.keys(attachments))$('fastener').add(new Option(optionLabel(key),key));
    for(const color of lanyardColors)$('lanyardColor').add(new Option(colorLabel(color),color));
    $('lanyardColor').value=s.lanyardColor;
  }else{
    $('fastener').add(new Option('Magnetic back','magnetic'));
    $('fastener').add(new Option('Pin back','pin'));
  }
  $('fastener').value=s.fastener;
  addTools();wire();fill();$('app').hidden=false;$('gate').hidden=true;
  if(letterIndustry){
    document.addEventListener('visibilitychange',onVisible);
    onVisible();
  }
}
start().catch(()=>{$('loading').textContent=location.hash?'We couldn’t open this sample. Scan your letter again or email us for help.':'Scan the QR code on your letter or enter your design code below.';});
