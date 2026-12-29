import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createBadgeDesignerOrders} from '../badge-designer/orders.mjs';
import {designerShippingPolicy} from '../shipping/runtime.mjs';
import {createCheckoutShipping} from '../shipping/checkout-shipping.mjs';
import {eq,uid,valid} from '../team-plates/integration/vault.mjs';
import {states,shipAddress,sameShipTo,problem} from './shipping.mjs';
import {fields} from './product.mjs';
import {reviewPdf} from './proof.mjs';

const minute=60000, standard=1995;
const stale=()=>problem('This review has expired or changed. Please edit your list and review again.',409);
const unavailable=()=>problem('Please contact the shop at (619) 465-0055 before trying this checkout again.',409);
const hold=()=>problem('This file is unavailable. Check the paid order, customer, quantities and shipping in Shopify.',409);
const pick=({people,shipTo})=>({people,shipTo});
const ref=q=>q.revision.slice(0,10).toUpperCase();
const receiptQuery='query BadgePortalReceipt($id:ID!){draftOrder(id:$id){id status order{id name test cancelledAt fullyPaid displayFinancialStatus}}}';

// The existing badge checkout still builds and verifies the Shopify draft. This
// adapter keeps only this program's encrypted orders and exact, locked artwork.
export function orders({v,p,account,base,graphql,operator}){
 const {run,row,now,seal,open,tx,mac,log}=v;
 const customer=account.buyer;
 // Use the store's standard-order calculation exclusively. These badges never
 // consult experimental carrier tables or a second shipping service.
 const ship=designerShippingPolicy(createCheckoutShipping({restoreStandardOrders:true,now,key:mac('locked','shipping'),
  rateTable:[],nativeEvidence:[],buildDraftInput:cart=>({lineItems:cart.items.flatMap(i=>i.draftInput.lineItems)})}));
 run('CREATE TABLE IF NOT EXISTS badge_jobs(id TEXT PRIMARY KEY, owner TEXT, created INTEGER, fingerprint TEXT, state TEXT, bundle BLOB)');
 run('CREATE INDEX IF NOT EXISTS badge_pending ON badge_jobs(owner,created)');
 const reviews=new Map(),busy=new Set();
 const signature=q=>v.fingerprint({q,version:p.version});
 function begin(key,graphqlCall,record){
  const db=new DatabaseSync(':memory:');
  const api=createBadgeDesignerOrders({db,base,graphql:graphqlCall,shippingPolicy:ship,now});
  if(record){
   if(record.id!==key||!record.draft_id)throw hold();
   db.prepare('INSERT INTO badge_designer_orders VALUES(?,?,?,?,?,?,?,?,?,?)').run(record.id,record.family,record.email_hash,record.started,
    record.configuration,record.fingerprint,record.logo,record.delivery_code,record.delivery_source,record.draft_id);
  }
  return {api,db};
 }
 function build(payload,key=randomUUID()){
  const {people,price,revision,configuration,shipTo,quantity}=p.inspect(payload);
  const info={people,quantity,shipTo,revision};
  if(price.mode!=='estimated')return {q:{...info,mode:'quote'}};
  const request={key,email:customer,contact:{name:account.name,company:p.company,phone:''},
   catalogVersion:p.version,configuration,subtotalCents:price.totalCents,logo:p.brand,logoScale:1,destination:shipTo};
  const {api,db}=begin(key,async()=>{throw Error('Read-only calculation')});
  try{
   const quote=api.quote(request);
   if(quote.cents!==standard||!sameShipTo(quote.destination,shipTo)||price.unitCents*quantity!==price.totalCents)throw unavailable();
   return {request,q:{...info,mode:'estimated',unit:price.unitCents,subtotal:price.totalCents,shipping:quote.cents,beforeTax:price.totalCents+quote.cents}};
  }finally{db.close()}
 }
 function reserve(actor,q){
  const fp=signature(q);
  return tx(()=>{
   const existing=row('SELECT * FROM badge_jobs WHERE owner=? AND fingerprint=? AND created>? ORDER BY created DESC LIMIT 1',actor.owner,fp,now()-30*minute);
   if(existing)return existing;
   if(row('SELECT COUNT(*) n FROM badge_jobs WHERE created>?',now()-15*minute).n>=8)throw problem('Please wait before starting another checkout.',429);
   const id=randomUUID();
   run("INSERT INTO badge_jobs VALUES(?,?,?,?,'opening',?)",id,actor.owner,now(),fp,seal('job:'+id,{q}));
   log('badge-reserved',id,1,actor.owner);
   return {id,state:'new'};
  });
 }
 async function startCheckout(actor,state,authorize){
  if(actor.role!=='buyer'||actor.owner!==v.identity(customer))throw problem('Only the buyer can check out.',403);
  const {q,request}=build(pick(state.q));
  if(!request||signature(q)!==state.fingerprint||state.expires<=now())throw stale();
  const job=reserve(actor,q),id=job.id;
  if(busy.has(id))throw problem('This checkout is already opening. Please wait.',409);
  if(job.state!=='new'&&job.state!=='saved')throw unavailable();
  busy.add(id);
  let db;
  try{
   const prior=job.state==='saved'?open('job:'+id,job.bundle):null;
   if(prior&&signature(prior.q)!==state.fingerprint)throw stale();
   const guard=()=>{
    if(authorize().session!==actor.session||reviews.get(actor.session)!==state||state.expires<=now())throw stale();
   };
   const gql=async(op,variables)=>{
    if(op.includes('mutation DesignerCheckout')){
     if(prior)throw unavailable();
     const input=variables.input,li=input.lineItems[0];
     if(input.email!==customer||!input.tags.includes('proof-required')||!input.tags.includes('ship')||
       input.shippingLine.priceWithCurrency?.amount!=='19.95'||input.shippingLine.shippingRateHandle||
       !sameShipTo(input.shippingAddress,q.shipTo)||input.taxExempt!==false||
       input.lineItems.length!==1||!li.taxable||!li.requiresShipping||li.quantity!==q.quantity||
       li.originalUnitPriceWithCurrency.amount!==(q.unit/100).toFixed(2)||
       !li.customAttributes.some(a=>a.key==='_rd_badge_configuration'&&a.value===id))throw unavailable();
     input.tags.push('locked-badge-reorder');
     input.note='Locked full-color badge reorder · '+ref(q)+'\n3 × 1.5 in. · 1/16 in. base · 1/8 in. corners · clear dome · magnetic · no frame.\n'+
      'Shop only. After payment open the saved proof and copy list. Send the proof and get approval before printing.\n'+new URL('/badge-reorders/shop#'+id,base).href;
     guard();
    }else if(!op.includes('query DesignerDraft'))throw unavailable();
    if(op.includes('query DesignerDraft')&&!prior){
     // Preserve the exact order before the verification read. No second create
     // if Shopify is temporarily unavailable or the browser loses the response.
     const record=db.prepare('SELECT * FROM badge_designer_orders WHERE id=?').get(id);
     if(!record?.draft_id)throw unavailable();
     run("UPDATE badge_jobs SET state='saved',bundle=? WHERE id=?",seal('job:'+id,{record,q}),id);
     log('badge-draft-saved',id,1,actor.owner);
    }
    return graphql(op,variables);
   };
   const current=begin(id,gql,prior?.record);db=current.db;
   request.key=id;
   if(prior)request.shippingQuoteId=JSON.parse(prior.record.configuration).shippingEstimate.id;
   else{
    const quote=current.api.quote(request);
    if(quote.cents!==standard||!sameShipTo(quote.destination,q.shipTo))throw unavailable();
    request.shippingQuoteId=quote.id;
   }
   guard();
   const result=await current.api.checkout(request);
   guard();
   return result;
  }catch(e){
   log('badge-checkout-held',id);
   throw e.safe?e:unavailable();
  }finally{db?.close();busy.delete(id)}
 }
 // Staff and automatic notices must verify the same saved, paid revision.
 // Nothing in an email, a draft URL or an incoming event authorizes production.
 async function verifiedJob(id,forNotice=false){
  if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw hold();
  const job=row("SELECT * FROM badge_jobs WHERE id=? AND state='saved' AND owner=?",id,v.identity(customer));
  if(!job)throw hold();
  const {record,q}=open('job:'+job.id,job.bundle);
  let receipt;
  if(forNotice){
   const {draftOrder:d}=await graphql(receiptQuery,{id:record.draft_id});
   if(!d||d.id!==record.draft_id)throw hold();
   if(d.status!=='COMPLETED'||!d.order)return null;
   receipt=d.order;
   if(receipt.test!==false||receipt.cancelledAt!==null||!receipt.fullyPaid||receipt.displayFinancialStatus!=='PAID')return null;
   if(!/^#?[A-Za-z0-9._-]{1,48}$/.test(receipt.name||''))throw hold();
  }
  const {api,db}=begin(job.id,async(op,x)=>{
   if(!op.includes('query DesignerPaid'))throw hold();
   return graphql(op,x);
  },record);
  try{
   const paid=await api.production(job.id);
   if(paid.configuration.email.trim().toLowerCase()!==customer||!/^gid:\/\/shopify\/Order\/\d+$/.test(paid.shopifyOrder)||
    p.inspectRoster(paid.configuration.design.people).revision!==q.revision||paid.logo.base64!==p.brand.base64||
    paid.configuration.design.delivery!=='ship'||paid.configuration.design.quantity!==q.quantity||
    signature(q)!==job.fingerprint||(receipt&&receipt.id!==paid.shopifyOrder))throw hold();
   return {job,q,paid,name:receipt?.name};
  }finally{db.close()}
 }
 // This is deliberately distinct from staff('proof'). An automatic PDF
 // must never create the staff review record required for a file download.
 async function emailProof(id){
  const result=await verifiedJob(id,true);
  if(!result)return null;
  const {q,paid,name}=result;
  return {order:paid.shopifyOrder,name:name.replace(/^#/,''),reference:ref(q),quantity:q.quantity,
   pdf:await reviewPdf(p,q.people)};
 }
 async function staff(action,body,authorize){
  fields(body,action==='files'?['id','revision','approval']:['id']);
  try{
   const {job,q,paid}=await verifiedJob(body.id);
   const details={order:paid.shopifyOrder.split('/').pop(),people:q.people,quantity:q.quantity,revision:q.revision,ref:ref(q),email:customer};
   authorize();
   if(action==='details')return details;
   if(action==='proof'){
    const file=await reviewPdf(p,q.people);
    log('badge-proof-view',job.id,1,authorize().owner);
    return {file,name:'Badge-proof-'+ref(q)+'.pdf'};
   }
   if(action!=='files'||body.approval!==true||!eq(body.revision,q.revision)||
     !row("SELECT 1 FROM audit WHERE event='badge-proof-view' AND ref=? AND actor=?",job.id,authorize().owner))throw hold();
   const {zipSync}=await import('fflate');
   const file=Buffer.from(zipSync({
    'Badge-trim.pdf':await p.pdfArt(q.people,'trim'),
    'Badge-bleed.pdf':await p.pdfArt(q.people,'bleed'),
    'Quantities.txt':Buffer.from(['Shopify order '+details.order+' · Proof '+details.ref,'3 x 1.5 in | clear dome | magnetic | frameless | 1/8 in corners | 1/16 in base',
     'One PDF page per row. Print the number of copies listed below. Choose trim OR bleed. Print only with matching approval.',
     ...q.people.map((x,i)=>(i+1)+'. '+x.name+' | '+x.title+' | '+x.copies+' copies'), 'Total: '+q.quantity].join('\n'))
   },{level:1}));
   log('shop-confirmed-prior-approval',job.id,1,authorize().owner);
   return {file,name:'Badge-art-'+ref(q)+'.zip'};
  }catch(e){throw e.safe?e:hold()}
 }
 function action(actor,op,body,authorize){
  for(const [key,item] of reviews)if(item.expires<=now())reviews.delete(key);
  const sid=actor.session;
  if(actor.role==='operator')return staff(op,body,authorize);
  const preview=actor.role==='preview'&&actor.owner===v.identity(operator);
  if(!preview&&(actor.role!=='buyer'||actor.owner!==v.identity(customer)))throw problem('Sign in again.',401);
  if(preview&&!['start','image','cancel','address','estimate','review','pdf'].includes(op))throw problem('Owner preview only.',403);
  if(op==='start'){fields(body,[]);return {company:p.company,tiers:p.tiers,defaultShipTo:p.home,states,remainingMs:actor.expires-now(),...(preview?{ownerPreview:true}:{})}}
  if(op==='image'){fields(body,['person']);return p.imageFor(body.person)}
  if(op==='cancel'){fields(body,[]);reviews.delete(sid);return {}}
  if(op==='address'){fields(body,['shipTo']);const shipTo=shipAddress(body.shipTo);reviews.delete(sid);return {shipTo}}
  if(op==='estimate'){
   reviews.delete(sid);
   const {q}=build(body);
   if(q.mode==='quote')return {quote:q,ticket:null};
   const ticket=uid();
   reviews.set(sid,{ticket,fingerprint:signature(q),expires:now()+5*minute});
   return {quote:q,ticket};
  }
  const state=reviews.get(sid);
  if(!state)throw stale();
  if(op==='review'){
   fields(body,['people','shipTo','ticket']);
   if(!valid(body.ticket)||!eq(state.ticket,body.ticket))throw stale();
   reviews.delete(sid);
   const {q}=build(pick(body));
   if(signature(q)!==state.fingerprint)throw stale();
   const key=uid(),previews=q.people.map(p.imageFor);
   reviews.set(sid,{key,q,fingerprint:state.fingerprint,expires:now()+20*minute});
   return {checkout:q,previews,proof:{revision:q.revision,key}};
  }
  if(!valid(body?.key)||!eq(state.key,body.key))throw stale();
  if(op==='pdf'){
   fields(body,['key','people']);
   if(v.fingerprint(body.people)!==v.fingerprint(state.q.people))throw stale();
   return reviewPdf(p,state.q.people).then(file=>{
    if(authorize().session!==sid||reviews.get(sid)!==state||state.expires<=now())throw stale();
    return {file,name:'Badge-review-'+ref(state.q)+'.pdf'};
   });
  }
  if(op==='checkout'){fields(body,['key']);return startCheckout(actor,state,authorize)}
  throw problem('Check your request.',404);
 }
 return {action,build,emailProof};
}
