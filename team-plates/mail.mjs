import nodemailer from 'nodemailer';
import {alertConfig} from '../express-one-alerts.mjs';
import {PILOT_OWNER as operatorEmail} from '../tumbler-private/auth.mjs';
import {product} from './integration/shop.mjs';
import {address} from './integration/identity.mjs';

const brand='Recognition Direct';
const signature='\n\nRecognition Direct\n8680 Troy St., Spring Valley, CA 91977\n(619) 465-0055';
export function messages(v,base,deliverLocal){
 const settings=alertConfig({...process.env,EXPRESS_ONE_EMAIL_ENABLED:'true'},false);
 if(!settings.enabled&&!deliverLocal)throw Error('Nameplate mail is not configured');
 const transport=deliverLocal?null:nodemailer.createTransport(settings.smtp);
 const send=async(recipient,subject,body,id)=>{
  const to=address(recipient);
  const note={to,subject:brand+' | '+subject,text:body+signature};
  if(deliverLocal)return deliverLocal(note);
  const result=await transport.sendMail({...note,from:{name:brand,address:settings.from},envelope:{from:settings.from,to:[to]},
   ...(id?{messageId:'<nameplate-'+id+'@recognition-direct.com>'}:{})});
  if(!result?.accepted?.length||result.rejected?.length)throw Error('Message could not be sent');
 };
 const sendCode=(email,code,role)=>send(email,role==='buyer'?'Nameplate sign-in code':'Shop nameplate sign-in code',
  'Your one-time code is '+code+'.\n\nEnter it on the '+(role==='buyer'?'nameplate page':'shop dashboard')+' where you requested it. It expires in 10 minutes. Never send this code to anyone. If you did not request a code, you can ignore this message.');
 const staff=new URL('/team-plates/shop',base).href;
 function build(q){
  if(q.kind==='PAYMENT_REVIEW'){
   if(!v.row('SELECT 1 FROM notices WHERE order_id=? AND done IS NULL',q.team)||v.row('SELECT 1 FROM closed_orders WHERE id=?',q.team))return;
   return [operatorEmail,'Team nameplate order needs review','Check the payment, roster reference, checkout email and copy count before any work. Automatic release is on hold.\nhttps://admin.shopify.com/store/f375fe-2d/orders/'+q.team];
  }
  const team=v.row('SELECT * FROM teams WHERE id=?',q.team);
  if(!team||team.current!==q.rev)return;
  const r=v.row("SELECT * FROM receipts WHERE id=? AND status='PAID'",team.order_id);
  if(!r)return;
  const f=v.open('paid:'+r.id,r.facts),ref=q.team.slice(0,8).toUpperCase();
  if(q.kind==='CUSTOMER_PROOF'&&team.status==='PROOF')return [
   f.email,'Review your acrylic nameplates · '+f.name,
   'Your nameplate proof is ready for order '+f.name+', team '+ref+', revision '+q.rev+'.\n\n'+
   'Open your proof and sign in with the email used at checkout.\n'+product+'#team-proof='+q.team+'.'+q.rev+
   '\n\nCheck each name, title, logo and copy count. You can correct the design before approval. We will wait for approval before printing.'];
  if(q.kind==='SHOP_REVIEW'&&team.status==='APPROVED')return [
   operatorEmail,'Nameplate proof approved · '+f.name,
   'Review team '+ref+' for '+f.name+', revision '+q.rev+'. Sign in to retrieve the approved production package.\n'+staff+
   '\n\nThe print files read from the front. Mirror once at the RIP. White goes behind the artwork only.'];
  if(q.kind==='DELIVERY_REVIEW')return [operatorEmail,'Check nameplate proof delivery · '+f.name,'We could not confirm proof delivery for team '+ref+'. Please contact the buyer before production.\nhttps://admin.shopify.com/store/f375fe-2d/orders/'+r.id];
 }
 async function drain(){
  const due=v.all("SELECT q.* FROM outbox q LEFT JOIN deliveries d ON q.id=d.id WHERE q.status='HELD' AND d.sent IS NULL AND COALESCE(d.due,0)<=? ORDER BY q.created LIMIT 6",v.now());
  for(const q of due){
   v.run('INSERT OR IGNORE INTO deliveries(id) VALUES(?)',q.id);
   const attempts=v.row('SELECT attempts FROM deliveries WHERE id=?',q.id).attempts+1;
   v.run('UPDATE deliveries SET attempts=?,due=? WHERE id=?',attempts,v.now()+Math.min(3600000,15000*2**Math.min(8,attempts)),q.id);
   try{
    if(!v.row("SELECT 1 FROM outbox WHERE id=? AND status='HELD'",q.id))continue;
    const m=build(q);
    if(!m){v.run("UPDATE outbox SET status='VOID' WHERE id=?",q.id);continue}
    await send(...m,q.id);
    v.run('UPDATE deliveries SET sent=? WHERE id=?',v.now(),q.id);
    v.log('email-sent',q.team,q.rev);
   }catch{
    if(attempts===3&&q.kind==='CUSTOMER_PROOF')v.deliver(q.team,q.rev,'DELIVERY_REVIEW');
    console.error('Team nameplate notification pending');
   }
  }
 }
 return {sendCode,operatorEmail,drain,verify:()=>transport?transport.verify():Promise.resolve(true)};
}
