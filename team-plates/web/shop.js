const $=id=>document.getElementById(id);
let session=null;
const view=()=>{$('locked').hidden=!!session;$('unlocked').hidden=$('out').hidden=!session;$('jobs').replaceChildren()};
const say=text=>{$('issue').hidden=!text;$('issue').textContent=text};
async function action(path,b={}){
 const r=await fetch('./operator/'+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json',...(session?{'X-Badge-Session':session}:{})},body:JSON.stringify(b)});
 if(r.status===401){session=null;view()}
 if(!r.ok)throw Error((await r.json()).error);
 return path==='files'?r.blob():r.json();
}
async function list(){
 if(!session)return;
 say('');$('jobs').replaceChildren();$('info').textContent='Checking approvals…';
 try{
  const {jobs}=await action('list');
  $('info').textContent=jobs.length?'Only approved, uncancelled teams are listed.':'No approved teams yet.';
  for(const j of jobs){
   const card=document.createElement('article'),title=document.createElement('h2'),content=document.createElement('p'),b=document.createElement('button'),ticket=document.createElement('small');
   if(j.missing){
    title.textContent='Artwork on hold · '+j.team.slice(0,8)+' · Revision '+j.rev;
    content.textContent='Retrieve and verify the approved artwork or request a fresh upload and proof. No files can be released.';
    card.append(title,content);$('jobs').append(card);continue;
   }
   title.textContent=j.order+' · '+(j.mount==='desk'?'Desk':'Wall')+' · '+j.team.slice(0,8)+' · Revision '+j.rev;
   content.textContent=j.count+' PDF'+(j.count===1?'':'s')+' for '+j.copies+' plate'+(j.copies===1?'':'s')+' · '+(j.art==='mixed'?'Vector and image':j.art)+' · '+new Date(j.updated).toLocaleString();
   ticket.className='ticket';ticket.textContent='Proof SHA-256 · '+j.proofHash;
   b.className='primary';b.textContent='Download shop ZIP';
   b.onclick=async()=>{
    b.disabled=true;
    try{
     const blob=await action('files',{team:j.team,rev:j.rev,proofHash:j.proofHash});
     const a=document.createElement('a'),url=URL.createObjectURL(blob);
     a.href=url;a.download='RD-Team-'+j.team.slice(0,8)+'-r'+j.rev+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
     $('info').textContent='Downloaded revision '+j.rev+'. Check the packing list for copy counts.';
    }catch(e){await list();say(e.message)}finally{b.disabled=false}
   };
   card.append(title,content,ticket,b);$('jobs').append(card);
  }
 }catch(e){say(e.message)}
}
$('out').onclick=async()=>{try{await action('sign-out')}catch(e){say(e.message)}session=null;view()};
$('reload').onclick=list;
let challenge;
$('send').onclick=async()=>{
 $('send').disabled=true;try{
  const sent=await action('code',{email:$('email').value});challenge=sent.challenge;
  $('verify').hidden=false;$('code').focus();say('Use the newest code within 10 minutes.');
 }catch(e){say(e.message)}finally{$('send').disabled=false}
};
$('sign').onclick=async()=>{
 try{
  session=(await action('verify',{challenge,code:$('code').value.trim()})).session;
  $('code').value='';$('email').value='';$('verify').hidden=true;view();await list();
 }catch(e){say(e.message)}
};
$('code').onkeydown=e=>{if(e.key==='Enter')$('sign').click()};
try{session=(await action('session')).session;view();await list()}catch(e){say(e.message)}
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
