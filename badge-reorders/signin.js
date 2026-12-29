'use strict';
(()=>{
 const staff=location.pathname.endsWith('/shop');
 const $=id=>document.getElementById(id);
 if(staff){
  $('title').textContent=document.title='Shop badge files';
  $('eyebrow').textContent='Recognition Direct staff';
  $('info').textContent='Use the shop email to check payment and retrieve the saved files.';
 }
 const intro=$('info').textContent,heading=$('title').textContent;
 let challenge,waiting=false,readyAt=0,timer;
 function reset(){
  $('title').textContent=heading;$('info').textContent=intro;
  $('code').value='';$('confirm').hidden=true;$('request').hidden=false;
  $('message').hidden=true;$('email').focus();tick();
 }
 function tick(){
  clearTimeout(timer);
  const seconds=Math.max(0,Math.ceil((readyAt-Date.now())/1000));
  $('resend').disabled=$('send').disabled=!!seconds||waiting;
  $('resend').textContent=seconds?'Resend in '+seconds+'s':'Send a new code';
  $('send').textContent=seconds?'New code in '+seconds+'s':'Email me a code';
  if(seconds)timer=setTimeout(tick,1000);
 }
 async function submit(task){
  if(waiting)return;
  waiting=true;$('message').hidden=true;
  for(const id of ['send','email','verify','change','resend','code'])$(id).disabled=true;
  const send=task==='code';
  let focus=send?'email':'code';
  try{
   const req=await fetch('./'+(staff?'staff/':'api/')+task,{method:'POST',cache:'no-store',
    headers:{'Content-Type':'application/json','X-RD-Badges':'1'},
    body:JSON.stringify(send?{email:$('email').value.trim()}:{challenge,code:$('code').value.trim()})});
   const data=await req.json();
   if(!req.ok)throw Error(data.error);
   if(!send){location.reload();return}
   challenge=data.challenge;readyAt=Date.now()+60000;
   $('title').textContent='Check your email';
   $('info').textContent='If this email is authorized, a code will arrive shortly. Enter it here within 10 minutes. Use the newest code and keep this tab open.';
   $('code').value='';$('request').hidden=true;$('confirm').hidden=false;focus='code';
  }catch(e){
   $('message').textContent=e instanceof TypeError||e instanceof SyntaxError?'Check your connection and try again.':e.message;
   $('message').hidden=false;
  }finally{
   waiting=false;
   for(const id of ['email','verify','change','code'])$(id).disabled=false;
   tick();if(!$(focus).closest('form').hidden)$(focus).focus();
  }
 }
 $('request').onsubmit=e=>{e.preventDefault();submit('code')};
 $('confirm').onsubmit=e=>{e.preventDefault();submit('verify')};
 $('resend').onclick=()=>submit('code');
 $('change').onclick=reset;
 addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
})();
