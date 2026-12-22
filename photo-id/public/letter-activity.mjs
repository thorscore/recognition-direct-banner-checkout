const $=id=>document.getElementById(id);
const date=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
const api='/photo-id/api/',signIn='/photo-id/staff?view=letters';
let list=[];
function draw(){
  const mode=$('view').value;
  $('rows').replaceChildren();
  for(const item of list){
    if((mode==='opened'&&!item.visits)||(mode==='waiting'&&item.visits))continue;
    const tr=document.createElement('tr');
    if(item.visits)tr.className='seen';
    const company=document.createElement('th');
    company.scope='row';company.textContent=item.company;
    tr.append(company);
    tr.insertCell().textContent=item.industry==='dental'?'Name badges':'Photo IDs';
    const n=tr.insertCell();n.textContent=item.visits;n.dataset.unit=item.visits===1?' visit':' visits';
    for(const value of [item.first,item.last])tr.insertCell().textContent=value?date.format(value):'—';
    $('rows').append(tr);
  }
  $('empty').hidden=$('rows').childElementCount>0;
  $('empty').textContent=mode==='opened'?'No company links have opened yet.':'All ten company links have opened.';
}
function clear(){
  list=[];$('rows').replaceChildren();$('activity').hidden=true;
}
async function load(){
  $('refresh').disabled=true;
  try{
    const res=await fetch(api+'letter-activity',{cache:'no-store'});
    if(res.status===401){location.replace(signIn);return;}
    $('out').hidden=false;
    if(res.status===403){
      const info=await (await fetch(api+'session',{cache:'no-store'})).json();
      if(info.guest){location.replace(signIn);return;}
      clear();$('status').textContent='Staff access required. Sign out, then use your staff email.';return;
    }
    if(!res.ok)throw Error();
    list=(await res.json()).letters;
    list.sort((a,b)=>(b.last||0)-(a.last||0)||a.slot-b.slot);
    const reach=list.filter(item=>item.visits).length,visits=list.reduce((sum,v)=>sum+v.visits,0);
    $('reach').textContent=reach+' of '+list.length;
    $('visits').textContent=visits;$('repeat').textContent=visits-reach;
    $('pending').hidden=!list.some(v=>v.pending);
    $('pending').textContent='Email delivery is pending for one or more visits. The site will retry automatically.';
    $('status').textContent='Updated '+date.format(Date.now())+' Pacific';
    draw();$('activity').hidden=false;
  }catch{clear();$('status').textContent='The activity report is temporarily unavailable. Try refreshing.';}
  finally{$('refresh').disabled=false;}
}
$('out').onclick=async()=>{
  clear();
  try{
    const info=await (await fetch(api+'session',{cache:'no-store'})).json();
    const response=await fetch(api+'sign-out',{method:'POST',headers:{'Content-Type':'application/json','X-Photo-Session':info.session},body:'{}'});
    if(!response.ok&&response.status!==401)throw Error();
    location.replace(signIn);
  }catch{$('status').textContent='Unable to confirm sign-out. Please retry.';}
};
$('view').onchange=draw;$('refresh').onclick=load;
window.addEventListener('pagehide',clear);
window.addEventListener('pageshow',event=>{if(event.persisted)void load();});
void load();
