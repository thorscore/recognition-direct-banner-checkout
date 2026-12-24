// Only the verified Shopify receiver can enqueue a payment. Always re-read the order.
import {check,catalog} from '../model.mjs';
import {cents} from '../../tumbler-private/shopify.mjs';
import {bind,variantId} from './shop.mjs';
import {version} from './art.mjs';
import {address} from './identity.mjs';
import {eq} from './vault.mjs';
const ensure=ok=>check(ok,'This order needs a check by Recognition Direct. Please contact the shop.',409);
const variants=new Set(catalog.variants.map(v=>v.id));
const groupKey='_RD_plate_group';
const amount=m=>{ensure(m?.shopMoney?.currencyCode==='USD');return cents(m.shopMoney.amount)};
const groups=o=>o.lineItems.nodes.filter(l=>l.customAttributes?.some(a=>a.key===groupKey));
const property=(l,key)=>l.customAttributes.find(x=>x.key===key)?.value;
const paid=o=>o&&!o.test&&o.fullyPaid===true&&o.displayFinancialStatus==='PAID'&&!o.cancelledAt&&!o.refunds.length&&amount(o.totalOutstandingSet)===0&&amount(o.totalRefundedSet)===0;
export function payments(v,shop){
 const {row,all,run,tx,now,log,deliver,voidJobs}=v;
 const receipt=id=>row('SELECT * FROM receipts WHERE id=?',id);
 const closed=id=>row('SELECT * FROM closed_orders WHERE id=?',id);
 function matched(t){
  const r=receipt(t.order_id);
  ensure(r&&r.status==='PAID'&&eq(r.owner,t.owner)&&!closed(r.id));
  const f=v.open('paid:'+r.id,r.facts),l=f.lines.find(x=>x.team===t.id);
  ensure(l&&l.slot===t.slot);
  return {id:r.id,name:f.name,line:l.line,originalRev:l.rev};
 }
 function stop(id,reason){
  run('INSERT OR IGNORE INTO closed_orders VALUES(?,?)',id,reason);
  run('UPDATE receipts SET status=? WHERE id=?',reason,id);
  for(const t of all('SELECT id,current FROM teams WHERE order_id=?',id)){
   voidJobs(t.id);run('UPDATE teams SET status=?,updated=? WHERE id=?',reason,now(),t.id);
   log('order-closed',t.id,t.current);
  }
 }
 // Called only after raw body, HMAC and topic verification by the existing receiver.
 function enqueue(topic,event,id){
  if(!['orders/paid','orders/cancelled','refunds/create'].includes(topic)||event.test===true)return;
  const order=String(topic==='refunds/create'?event.order_id:event.id);
  if(!/^\d{1,16}$/.test(order))return;
  const tagged=event.line_items?.some(l=>variants.has(String(l.variant_id))&&l.properties?.some(p=>p.name===groupKey));
  if(!tagged&&!receipt(order)&&!row('SELECT 1 FROM notices WHERE order_id=?',order))return;
  ensure(typeof id==='string'&&id.length>0&&id.length<=128);
  tx(()=>{
   if(topic!=='orders/paid'){stop(order,topic==='orders/cancelled'?'CANCELLED':'REFUNDED');return}
   if(tagged&&!closed(order))run('INSERT OR IGNORE INTO notices(id,order_id,topic,received) VALUES(?,?,?,?)',id,order,topic,now());
  });
 }
 function verifyLine(t,l,rev){
  const data=version(v,t.id,rev,true),{plan,proofHash,recipeHash}=data;
  const a=bind(v,plan,proofHash,recipeHash,t.slot),attrs=l.customAttributes;
  ensure(l.id&&/^gid:\/\/shopify\/LineItem\/\d+$/.test(l.id)&&l.variant?.id===variantId(a.id));
  ensure(amount(l.originalUnitPriceSet)===plan.unit&&a.quantity===l.quantity&&l.currentQuantity===a.quantity);
  for(const [key,value] of Object.entries(a.properties)){
   const matches=attrs.filter(p=>p.key===key);
   ensure(matches.length===1&&eq(matches[0].value,value));
  }
  return data;
 }
 async function current(id,production=false){
  const o=await shop.read(id),r=receipt(id);
  ensure(r?.status==='PAID'&&!closed(id));
  if(!paid(o)){tx(()=>stop(id,o.cancelledAt?'CANCELLED':'PAYMENT_REVIEW'));ensure(false)}
  ensure(!o.lineItems.pageInfo.hasNextPage&&eq(r.owner,v.identity(address(o.email))));
  const {lines}=v.open('paid:'+id,r.facts);
  ensure(groups(o).length===lines.length);
  for(const item of lines){
   const x=o.lineItems.nodes.find(l=>l.id===item.line);
   const t=row('SELECT * FROM teams WHERE id=? AND order_id=?',item.team,id);
   ensure(x&&t&&t.slot===item.slot);verifyLine(t,x,item.rev);
  }
  if(production)ensure(['UNFULFILLED','PARTIALLY_FULFILLED'].includes(o.displayFulfillmentStatus));
  return o;
 }
 async function reconcile(id,designKey){
  if(closed(id)||receipt(id))return;
  const o=await shop.read(id);
  if(o.test)return;
  if(o.cancelledAt||o.refunds.length)return tx(()=>stop(id,o.cancelledAt?'CANCELLED':'REFUNDED'));
  ensure(paid(o)&&!o.lineItems.pageInfo.hasNextPage);
  const email=address(o.email),owner=v.identity(email);
  tx(()=>{
   if(closed(id)||receipt(id))return;
   const lines=[];
   for(const l of groups(o)){
    const team=property(l,groupKey);
    const t=row('SELECT * FROM teams WHERE id=?',team);
    ensure(t?.status==='IN_CART'&&!t.order_id&&t.slot&&t.current===1);
    // A layout already associated with a verified email cannot be transferred by a cart link.
    if(row('SELECT 1 FROM restricted WHERE team=?',team))ensure(eq(owner,t.owner));
    const d=verifyLine(t,l,t.current);
    lines.push({team,line:l.id,rev:t.current,slot:t.slot});
    run("UPDATE teams SET order_id=?,status='PROOF',owner=?,updated=?,expires=NULL WHERE id=?",id,owner,now(),team);
    run('INSERT OR IGNORE INTO restricted VALUES(?)',team);
    run('UPDATE design_keys SET design=? WHERE team=? AND rev=?',designKey(owner,d.r),team,t.current);
    deliver(team,t.current,'CUSTOMER_PROOF');
    log('shopify-paid',team,t.current,owner);
   }
   ensure(lines.length>0);
   run("INSERT INTO receipts VALUES(?,?,'PAID',?)",id,owner,v.seal('paid:'+id,{email,lines,name:o.name}));
  });
 }
 async function drain(designKey){
  for(const r of all('SELECT * FROM notices WHERE done IS NULL AND due<=? ORDER BY received LIMIT 5',now())){
   try{
    await reconcile(r.order_id,designKey);
    run('UPDATE notices SET done=? WHERE id=?',now(),r.id);
   }catch{
    const tries=r.attempts+1;
    run('UPDATE notices SET attempts=?,due=? WHERE id=?',tries,now()+Math.min(3600000,10000*2**Math.min(tries,9)),r.id);
    if(tries===3){deliver(r.order_id,0,'PAYMENT_REVIEW');log('payment-needs-manual-review',r.order_id)}
   }
  }
 }
 return {matched,current,enqueue,drain};
}
