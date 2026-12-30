// Scoped proof notification listener. Only the native verified callback can
// enqueue a receipt. The separate signed checkout operation is private only.
import {join} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {storage,vault,eq} from './team-plates/integration/vault.mjs';
import {address} from './team-plates/integration/identity.mjs';
import {SHOP} from './tumbler-private/shopify.mjs';
import {channel,marker,checkoutPath,proofPath} from './sign-channel.mjs';
import {recentQuery,routesQuery} from './sign-queries.mjs';

const topics=['ORDERS_PAID','ORDERS_CANCELLED','REFUNDS_CREATE'];
const digits=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x);
const ref=(type,id)=>'gid://shopify/'+type+'/'+id;
const check=x=>{if(!x)throw Error('Private receipt check required')};
const hash=s=>createHash('sha256').update(s).digest('hex');
const emailTag=x=>hash('sign-buyer-v2\0'+address(x));
const identifier=x=>typeof x==='string'&&digits(x)||Number.isSafeInteger(x)&&digits(String(x));
const number=x=>typeof x==='string'&&/^#?\d+DTF$/.test(x)?x:null;
const route='https://checkout.recognition-direct.com/private-tumbler/webhooks';

// Minimize data before anything is stored or relayed. The review service only
// needs a pseudonymous customer match and the signed line references.
function identify(event){
 try{
  const c=event.customer,id=String(event.id),cid=String(c.id);
  check(event.test===false&&identifier(event.id)&&event.admin_graphql_api_id===ref('Order',id)&&
    c.verified_email===true&&identifier(c.id)&&c.admin_graphql_api_id===ref('Customer',cid));
  const buyer=emailTag(event.email);
  check(eq(buyer,emailTag(c.email))&&(!event.contact_email||eq(buyer,emailTag(event.contact_email))));
  return {id,buyer,customer:hash(['rd-sign-v1',SHOP,'customer',cid].join('|'))};
 }catch{return null}
}
function snapshot(ch,event,lines,id){
 return {id,name:number(event.name),test:event.test===false?false:null,identity:identify(event),
   financial_status:event.financial_status==='paid'?'paid':'unknown',currency:event.currency==='USD'?'USD':null,
   cancelled_at:!!event.cancelled_at,refunds:event.refunds?.length?[1]:[],
   line_items:lines.map(l=>({quantity:Number.isSafeInteger(l.quantity)?l.quantity:0,properties:
    (Array.isArray(l.properties)?l.properties:[]).filter(p=>p?.name===marker).map(p=>({name:marker,value:ch.matches(p.value)?p.value:null}))}))};
}
function project(ch,data,id){
 const o=data?.order;
 check(data?.shop?.myshopifyDomain===SHOP&&o?.id===ref('Order',id)&&number(o.name)&&!ch.held(o.name)&&o.email);
 const rows=o.lineItems.nodes;
 check(rows.length&&rows.length<=10&&rows.every(l=>l.customAttributes.some(a=>a.key===marker&&ch.matches(a.value))));
 const d=o.shippingAddress;
 const pickup=d&&/^8680 troy (st\.?|street)$/i.test((d.address1||'').trim())&&
   (d.city||'').trim().toLowerCase()==='spring valley'&&d.zip==='91977';
 const projected={};
 for(const key of ['id','name','test','createdAt','updatedAt','fullyPaid','cancelledAt','displayFinancialStatus',
   'currentSubtotalPriceSet','currentShippingPriceSet','currentTotalTaxSet','currentTotalPriceSet','totalReceivedSet',
   'totalOutstandingSet','totalRefundedSet','currentTotalDiscountsSet','transactionsCount','transactions','refunds','events'])projected[key]=o[key];
 projected.buyer=emailTag(o.email);
 projected.shippingLine={title:['Standard shipping','Pickup'].includes(o.shippingLine?.title)?o.shippingLine.title:null};
 projected.shippingAddress=d?{destination:ch.destination(d),pickup:!!pickup}:null;
 projected.lineItems={pageInfo:o.lineItems.pageInfo,nodes:rows.map(l=>({
   id:l.id,quantity:l.quantity,currentQuantity:l.currentQuantity,originalUnitPriceSet:l.originalUnitPriceSet,
   customAttributes:l.customAttributes.filter(a=>[marker,'Saved design','Proof Required'].includes(a.key)).map(a=>({
     key:a.key,value:a.key==='Saved design'?ch.desc(a.value):a.key===marker?(ch.matches(a.value)?a.value:null):a.value==='Yes'?'Yes':null
   }))
 }))};
 return {shop:{myshopifyDomain:SHOP},order:projected};
}
export function signReceipts({dataDir,config,graphql,fetcher=fetch,report=()=>console.error('Sign receipt requires private review.')}){
 const ch=channel(config),v=vault(storage(join(dataDir,'private-sign-notices')));
 const key=id=>v.mac('native-sign-order',id);
 v.run('CREATE TABLE IF NOT EXISTS accepted_signs(ord TEXT PRIMARY KEY,active INTEGER NOT NULL,source INTEGER NOT NULL)');
 v.run('CREATE TABLE IF NOT EXISTS sign_outbox(event TEXT PRIMARY KEY,ord TEXT NOT NULL,stamp TEXT NOT NULL,data BLOB,due INTEGER,tries INTEGER NOT NULL,state TEXT NOT NULL)');
 const accepted=ord=>v.row('SELECT active,source FROM accepted_signs WHERE ord=?',ord);
 const pending=() =>v.row("SELECT MIN(due) due FROM sign_outbox WHERE state='WAITING'").due;
 let busy=null,timer=null,closed=false;
 function schedule(){
   if(busy||closed)return;
   clearTimeout(timer);
   const due=pending();
   if(due!==null)timer=setTimeout(()=>{void flush().catch(()=>report())},Math.max(1,due-Date.now())).unref();
 }
 async function work(){
   for(let i=0;i<12;i++){
     const r=v.row("SELECT * FROM sign_outbox WHERE state='WAITING' AND due<=? ORDER BY due,rowid LIMIT 1",Date.now());
     if(!r)return;
     try{
       const msg=v.open('native-sign:'+r.event,r.data);
       if(msg.topic==='orders/paid'&&!accepted(r.ord)?.active){
         v.run("UPDATE sign_outbox SET state='CLOSED',data=NULL WHERE event=?",r.event);continue;
       }
       const a=await ch.rpc(fetcher,proofPath,msg);
       if(a?.received===msg.delivery&&a.result==='PENDING'&&r.tries>=6)a.result='HELD';
       check(a?.received===msg.delivery&&['ACCEPTED','HELD','CLOSED'].includes(a.result));
       v.run("UPDATE sign_outbox SET data=NULL,state=? WHERE event=?",a.result,r.event);
       if(a.result==='HELD')report();
     }catch{
       const time=Date.now()+Math.min(900000,5000*(2**Math.min(r.tries,8)));
       v.run('UPDATE sign_outbox SET tries=tries+1,due=? WHERE event=?',time,r.event);
       if([0,4,12].includes(r.tries))report();
     }
   }
 }
 function flush(){
   if(closed)return Promise.resolve();
   if(!busy)busy=work().finally(()=>{busy=null;schedule()});
   return busy;
 }
 function receive(topic,event,delivery){
   if(!['orders/paid','refunds/create','orders/cancelled'].includes(topic)||!event||event.test===true||
      typeof delivery!=='string'||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(delivery))return;
   const paid=topic==='orders/paid',raw=topic==='refunds/create'?event.order_id:event.id;
   if(!identifier(raw))return;
   const id=String(raw),lines=Array.isArray(event.line_items)?event.line_items:[];
   if(paid&&!lines.some(l=>Array.isArray(l?.properties)&&l.properties.some(p=>p?.name===marker&&ch.matches(p.value))))return;
   const original=ch.original(id);
   if(paid&&(original||ch.held(event.name)))return;
   const ord=key(id),existing=accepted(ord);
   if((!paid&&!original&&!existing)||(paid&&existing&&!existing.active))return;
   const msg={op:'notice',topic,delivery,event:paid?snapshot(ch,event,lines,id):topic==='refunds/create'?{order_id:id}:{id}};
   const token=v.mac('sign-delivery',delivery),stamp=v.fingerprint(msg);
   v.tx(()=>{
     const prior=v.row('SELECT stamp FROM sign_outbox WHERE event=?',token);
     if(prior){check(eq(prior.stamp,stamp));return}
     v.run('INSERT OR IGNORE INTO accepted_signs VALUES(?,?,?)',ord,paid?1:0,original?1:0);
     if(!paid)v.run('UPDATE accepted_signs SET active=0 WHERE ord=?',ord);
     v.run("INSERT INTO sign_outbox VALUES(?,?,?,?,?,0,'WAITING')",token,ord,stamp,v.seal('native-sign:'+token,msg),Date.now());
   });
   schedule();
 }
 async function status(){
   const {shop,webhookSubscriptions:r}=await graphql(routesQuery,{uri:route});
   check(shop?.myshopifyDomain===SHOP&&!r.pageInfo.hasNextPage);
   const subscriptions=topics.map(t=>{
     const items=r.nodes.filter(x=>x.topic===t&&x.uri===route);
     return {topic:t,count:items.length,full:items.length===1&&items[0].format==='JSON'&&
      !items[0].filter&&Array.isArray(items[0].includeFields)&&!items[0].includeFields.length};
   });
   const nonce=randomBytes(32).toString('hex');
   const ping=await ch.rpc(fetcher,proofPath,{op:'probe',nonce,slot:ch.slot(nonce)});
   check(eq(nonce,ping?.nonce)&&ping?.pinned===true);
   return {subscriptions,roundTrip:true,waiting:v.row("SELECT COUNT(*) n FROM sign_outbox WHERE state='WAITING'").n,
     held:v.row("SELECT COUNT(*) n FROM sign_outbox WHERE state='HELD'").n,version:1};
 }
 let writer;
 async function request(msg){
   if(msg?.op==='repeat-checkout-v1'){
     // Never initialize or call the draft adapter on an ordinary checkout or webhook.
     writer??=import('./sign-draft-checkout.mjs').then(({checkoutWriter})=>checkoutWriter({
       ch,v,graphql,fetcher,held:id=>accepted(key(id))?.active===0,
       // Bind the display label to the exact order already pinned by the private channel.
       sourcePair:(id,label)=>digits(id)&&!!number(label)&&hash('reorder-source-v1/'+id+'/'+label)===
         '202ec70f60a7a12eb503697d0c260519'+'ce3468d88b4388e53e0529693552ab25',
       policy:{buyer:false,privateDrafts:true}
     }));
     try{return await (await writer)(msg)}catch{return {status:'HOLD'}}
   }
   if(msg.op==='status'&&Object.keys(msg).length===1)return status();
   const {id}=msg;
   check(msg.op==='read'&&digits(id)&&Object.keys(msg).length===2&&!ch.original(id));
   const ord=key(id),active=()=>accepted(ord)?.active===1;
   check(active());
   let data;
   try{data=await graphql(recentQuery,{id:ref('Order',id)})}catch{return {retry:true}}
   check(active());
   try{
     const result=project(ch,data,id);
     if(result.order.fullyPaid&&Date.parse(result.order.createdAt)>Date.now()-90000&&
       !result.order.events?.nodes?.some(e=>['capture_success','sale_success'].includes(e?.action)))return {retry:true};
     return result;
   }catch{return {denied:true}}
 }
 schedule();
 return {receive,handle:(req,res)=>ch.serve(req,res,checkoutPath,request),
   flush,async close(){closed=true;clearTimeout(timer);if(busy)await busy;v.close()}};
}
