import {randomUUID} from 'node:crypto';
import {zipSync} from 'fflate';
import {uid,eq,valid} from '../team-plates/integration/vault.mjs';
import {problem} from '../badge-reorders/shipping.mjs';
import {fields} from '../badge-reorders/product.mjs';
import {reviewPdf} from '../badge-reorders/proof.mjs';
import {contactFor,destination} from './product.mjs';
export const CREATE='mutation TeamBadgeCheckout($input: DraftOrderInput!) { draftOrderCreate(input:$input){draftOrder{id} userErrors{field message}} }';
const addressFields='address1 address2 city provinceCode countryCodeV2 zip';
const money='shopMoney{amount currencyCode}';
const line='title quantity requiresShipping taxable customAttributes{key value} originalUnitPriceSet{'+money+'}';
export const DRAFT='query TeamBadgeDraft($id:ID!){draftOrder(id:$id){id status email invoiceUrl shippingLine{custom title deliveryCategory} subtotalPriceSet{'+money+'} totalShippingPriceSet{'+money+'} shippingAddress{'+addressFields+'} lineItems(first:2){nodes{'+line+'} pageInfo{hasNextPage}}}}';
export const PAID='query TeamBadgePaid($id:ID!){draftOrder(id:$id){id status order{id name email test cancelledAt fullyPaid displayFinancialStatus totalShippingPriceSet{'+money+'} shippingAddress{'+addressFields+'} lineItems(first:2){nodes{'+line+' currentQuantity} pageInfo{hasNextPage}}}}}';
const key='_rd_team_badge_job',title='Full-Color Name Badges',rate='Flat-rate shipping';
const amount=c=>({amount:(c/100).toFixed(2),currencyCode:'USD'});
const short=q=>q.revision.slice(0,10).toUpperCase();
const denied=()=>problem('The shop must verify the payment, badge list and matching approval first.',409);
const changed=()=>problem('This review changed or expired. Please review your badges again.',409);
const held=()=>problem('Your checkout is on hold. Call the shop at (619) 465-0055 before trying again.',409);
const cents=(value,num)=>value?.shopMoney?.currencyCode==='USD'&&Number(value.shopMoney.amount)===num/100;
const addressPart=a=>String(a??'').trim().toUpperCase().replace(/\b(STREET|ROAD|AVENUE|DRIVE|BOULEVARD|LANE)\b/g,s=>({STREET:'ST',ROAD:'RD',AVENUE:'AVE',DRIVE:'DR',BOULEVARD:'BLVD',LANE:'LN'})[s]).replace(/[.,]/g,'').replace(/\s+/g,' ');
function lineMatches(lineItems,id,q,paid,spec){
 const l=lineItems?.nodes?.[0];
 const attribute=(name,value)=>{
  const values=l?.customAttributes?.filter(a=>a.key===name);
  return values?.length===1&&values[0].value===value;
 };
 return lineItems?.pageInfo?.hasNextPage===false&&lineItems.nodes.length===1&&l.title===title&&l.quantity===q.quantity&&
  (!paid||l.currentQuantity===q.quantity)&&l.requiresShipping===true&&l.taxable===true&&
  cents(l.originalUnitPriceSet,q.unit)&&attribute(key,id)&&attribute('Badge',spec)&&attribute('Proof reference',short(q));
}
function matches(r,id,q,info,spec,paid=false){
 const a=r?.shippingAddress,b=info.shipTo;
 return r?.email?.trim().toLowerCase()===info.email&&a&&a.countryCodeV2==='US'&&a.zip?.slice(0,5)===b.zip.slice(0,5)&&
  ['address1','address2','city','provinceCode'].every(k=>addressPart(a[k])===addressPart(b[k]))&&
  lineMatches(r?.lineItems,id,q,paid,spec)&&cents(r.totalShippingPriceSet,q.shipping);
}
export function draftInput(p,id,q,info,url){
 return {lineItems:[{title,quantity:q.quantity,requiresShipping:true,taxable:true,
   originalUnitPriceWithCurrency:amount(q.unit),customAttributes:[{key,value:id},{key:'Badge',value:p.spec},{key:'Proof reference',value:short(q)}]}],
  email:info.email,shippingLine:{title:rate,priceWithCurrency:amount(q.shipping)},shippingAddress:destination(info,p.company),
  presentmentCurrencyCode:'USD',taxExempt:false,acceptAutomaticDiscounts:false,allowDiscountCodesInCheckout:false,useCustomerDefaultAddress:false,
  tags:['name-badges','team-badge-order','proof-required','ship'],
  note:['Team badges · '+short(q),p.spec,'Shop only. Match the proof and copy counts to the customer’s approval before printing.',url].join('\n')};
}

export function orderService({p,v,graphql,base,root,preview,scope,operator}){
 const {row,run,now,tx,log,open,seal}=v,owner=v.mac('team-program',scope);
 run('CREATE TABLE IF NOT EXISTS badge_jobs(id TEXT PRIMARY KEY, owner TEXT NOT NULL, created INTEGER NOT NULL, fingerprint TEXT NOT NULL, state TEXT NOT NULL, bundle BLOB NOT NULL)');
 run('CREATE UNIQUE INDEX IF NOT EXISTS one_checkout ON badge_jobs(owner,fingerprint)');
 const busy=new Set();

 const signature=(session,q,info)=>v.fingerprint({scope,session,q,info});
 function check(ticket,state){
  if(!valid(ticket)||!state||!eq(ticket,state.token)||state.expires<=now())throw changed();
 }
 function reserve(state,session){
  const {q,info}=state,fingerprint=signature(session,q,info);
  return tx(()=>{
   const prior=row('SELECT * FROM badge_jobs WHERE owner=? AND fingerprint=?',owner,fingerprint);
   if(prior)return prior;
   if(row('SELECT COUNT(*) n FROM badge_jobs WHERE created>?',now()-900000).n>=100)throw problem('Wait before starting another checkout.',429);
   const id=randomUUID(),bundle=seal('job:'+id,{q,info});
   run("INSERT INTO badge_jobs VALUES(?,?,?,?,'opening',?)",id,owner,now(),fingerprint,bundle);
   log('team-checkout-requested',id,1);
   return {id,state:'new'};
  });
 }
 async function checkout(actor,state,keyValue){
  if(preview||actor.role!=='buyer')throw problem('Checkout is disabled in this preview.',403);
  check(keyValue,state);
  const {q,info}=state;
  if(!eq(state.signature,signature(actor.id,p.inspectRoster(q.people),contactFor(info))))throw changed();
  const job=reserve(state,actor.id),id=job.id;
  if(busy.has(id))throw problem('Checkout is opening. Please wait.',409);
  if(!['new','saved'].includes(job.state))throw held();
  busy.add(id);
  try{
   let draft;
   if(job.state==='saved'){
    draft=open('job:'+id,job.bundle).draft;
   }else{
    const input=draftInput(p,id,q,info,new URL(root+'shop#'+id,base).href);
    if(actor.review!==state||actor.expires<=now())throw changed();
    const r=await graphql(CREATE,{input});
    draft=r?.draftOrderCreate?.draftOrder?.id;
    if(!/^gid:\/\/shopify\/DraftOrder\/[1-9]\d{0,19}$/.test(draft)||r?.draftOrderCreate?.userErrors?.length!==0)throw held();
    run("UPDATE badge_jobs SET state='saved',bundle=? WHERE id=? AND state='opening'",seal('job:'+id,{q,info,draft,session:actor.id}),id);
    log('team-draft-saved',id,1);
   }
   const {draftOrder:d}=await graphql(DRAFT,{id:draft});
   if(actor.review!==state||actor.expires<=now())throw changed();
   if(!d||d.id!==draft||d.status!=='OPEN'||!matches(d,id,q,info,p.spec)||!cents(d.subtotalPriceSet,q.subtotal)||
    d.shippingLine?.custom!==true||d.shippingLine.title!==rate||d.shippingLine.deliveryCategory==='pick-up')throw held();
   const url=new URL(d.invoiceUrl);
   if(!['https://recognition-direct.com','https://f375fe-2d.myshopify.com'].includes(url.origin)||
    url.username||url.password||!/^\/(?:\d+\/)?invoices\/[a-z\d_-]+\/?$/i.test(url.pathname))throw held();
   return {checkoutUrl:url.href};
  }catch(e){log('team-checkout-held',id);throw e.safe?e:held()}finally{busy.delete(id)}
 }
 async function verified(id){
  if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw denied();
  const job=row("SELECT * FROM badge_jobs WHERE id=? AND state='saved' AND owner=?",id,owner);
  if(!job)throw denied();
  const {q,info,draft,session}=open('job:'+id,job.bundle);
  if(!eq(job.fingerprint,signature(session,p.inspectRoster(q.people),contactFor(info)))||!eq(job.fingerprint,signature(session,q,info)))throw denied();
  const {draftOrder:d}=await graphql(PAID,{id:draft});
  if(!d||d.id!==draft)throw denied();
  const paid=d.order;
  if(d.status!=='COMPLETED'||paid?.test!==false||paid.cancelledAt!==null||!paid.fullyPaid||paid.displayFinancialStatus!=='PAID')return null;
  if(!matches(paid,id,q,info,p.spec,true)||!/^gid:\/\/shopify\/Order\/[1-9]\d*$/.test(paid.id)||!/^#?[\w.-]{1,48}$/.test(paid.name))throw denied();
  return {paid,q,info};
 }
 async function emailProof(id){
  const order=await verified(id);if(!order)return null;
  const {paid,q}=order;
  return {order:paid.id,name:paid.name.replace(/^#/,''),reference:short(q),quantity:q.quantity,pdf:await reviewPdf(p,q.people)};
 }
 async function staff(action,body,authorize){
  fields(body,action==='files'?['id','revision','approval']:['id']);
  const {id}=body;
  const required=()=>{
   const actor=authorize();
   if(actor.role!=='operator'||actor.owner!==v.identity(operator))throw denied();
   return actor.owner;
  };
  required();const order=await verified(id);if(!order)throw denied();
  const {paid,q,info}=order,ref=short(q),token=v.mac('staff-review',id+'|'+paid.id+'|'+q.revision);
  const authorized=required();
  if(action==='details')return {order:paid.name,people:q.people,quantity:q.quantity,revision:q.revision,ref,email:info.email,spec:p.spec};
  if(action==='proof'){
   const file=await reviewPdf(p,q.people);
   log('team-proof-view',token,1,required());
   return {file,name:'Badge-proof-'+ref+'.pdf'};
  }
  if(action!=='files'||body.approval!==true||!eq(body.revision,q.revision)||!row("SELECT 1 FROM audit WHERE event='team-proof-view' AND ref=? AND actor=?",token,authorized))throw denied();
  const file=Buffer.from(zipSync({
   'Badge-trim.pdf':await p.pdfArt(q.people,'trim'),'Badge-bleed.pdf':await p.pdfArt(q.people,'bleed'),
   'Quantities.txt':Buffer.from(['Order '+paid.name+' | Proof '+ref,p.company+' | '+p.spec,
     'One page per name. Use trim OR bleed. Check customer approval before printing.',
     ...q.people.map((x,i)=>(i+1)+'. '+x.name+' | '+x.title+' | '+x.copies+' copies'),'Total: '+q.quantity].join('\r\n'))
  },{level:1}));
  log('shop-confirmed-prior-approval',token,1,required());
  return {file,name:'Badge-art-'+ref+'.zip'};
 }
 async function action(actor,op,body){
  if(actor.expires<=now())throw changed();
  if(op==='reset'){actor.review=null;return {}}
  if(op==='image'){fields(body,['person']);return p.image(body.person)}
  if(op==='estimate'){
   actor.review=null;fields(body,['people']);
   const q=p.inspectRoster(body.people);
   return {quantity:q.quantity,subtotal:q.subtotal,unit:q.unit,shipping:q.shipping,beforeTax:q.beforeTax};
  }
  if(op==='review'){
   actor.review=null;fields(body,['people','contact']);
   const q=p.inspectRoster(body.people),info=contactFor(body.contact);
   const state={q,info,signature:signature(actor.id,q,info),token:uid(),expires:now()+20*60000};
   actor.review=state;
   return {quote:q,contact:info,key:state.token,reference:short(q),images:q.people.map(p.image)};
  }
  if(op==='pdf'){
   fields(body,['key']);const state=actor.review;check(body.key,state);
   const file=await reviewPdf(p,state.q.people);
   check(body.key,actor.review);
   return {file,name:'Badge-review-'+short(state.q)+'.pdf'};
  }
  if(op==='checkout'){fields(body,['key']);return checkout(actor,actor.review,body.key)}
  throw problem('Unavailable.',404);
 }
 return {action,staff,emailProof,owner};
}
