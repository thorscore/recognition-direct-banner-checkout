'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const id=location.hash.slice(1);
 let revision;
 function fail(e){
  $('failure').hidden=false;
  $('failure').textContent=e instanceof TypeError||e instanceof SyntaxError?'Check your connection and try again.':e.message;
 }
 async function api(cmd,data){
  const r=await fetch('./staff/'+cmd,{method:'POST',cache:'no-store',headers:{'X-RD-Badges':'1','Content-Type':'application/json'},body:JSON.stringify(data)});
  if(r.status===401){document.body.replaceChildren();location.reload();throw Error('Please sign in again.')}
  if(!r.ok)throw Error((await r.json()).error);
  if(cmd==='details'||cmd==='logout')return r.json();
  const url=URL.createObjectURL(await r.blob()),link=document.createElement('a');
  link.href=url;link.download=r.headers.get('Content-Disposition').split('"')[1];document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 $('out').onclick=async()=>{try{await api('logout',{});document.body.replaceChildren();location.reload()}catch(e){fail(e)}};
 $('proof').onclick=async()=>{
  $('proof').disabled=true;$('approved').disabled=true;$('approved').checked=false;$('files').disabled=true;
  $('failure').hidden=true;$('status').textContent='Checking payment and preparing the proof…';
  try{await api('proof',{id});$('approved').disabled=false;$('status').textContent='Check each page and copy count before sending the proof.'}
  catch(e){fail(e);$('status').textContent=''}finally{$('proof').disabled=false}
 };
 $('approved').onchange=()=>{$('files').disabled=!$('approved').checked};
 $('files').onclick=async()=>{
  if(!$('approved').checked)return;
  $('proof').disabled=$('files').disabled=$('approved').disabled=true;
  $('failure').hidden=true;$('status').textContent='Verifying the order…';
  try{
   await api('files',{id,revision,approval:true});
   $('status').textContent='Use either trim or bleed. Each PDF has one page per name. Follow Quantities.txt.';
  }catch(e){fail(e);$('status').textContent=''}
  finally{$('files').disabled=$('approved').disabled=$('proof').disabled=false}
 };
 async function load(){
  try{
   if(!/^[0-9a-f-]{36}$/.test(id))throw Error('Open the full shop link in the Shopify order note.');
   const data=await api('details',{id});
   revision=data.revision;
   if($('jobSpec'))$('jobSpec').textContent=data.spec;
   $('order').textContent='Paid order '+data.order+' · '+data.quantity+' total · '+data.ref;
   for(const person of data.people){
    const li=document.createElement('li');li.textContent=[person.name,person.title].filter(Boolean).join(' · ')+' × '+person.copies;
    $('people').append(li);
   }
   $('sendTo').textContent='Proof recipient · '+data.email;
   $('details').hidden=false;
  }catch(e){fail(e)}finally{$('loading').hidden=true}
 }
 addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 setTimeout(()=>{document.body.replaceChildren();location.reload()},30*60*1000);
 load();
})();
