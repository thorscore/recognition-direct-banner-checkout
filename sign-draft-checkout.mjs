// The only entry is the paired, authenticated server channel. There is no
// general Admin proxy, customer invitation, order completion or invoice send.
import {setTimeout as delay} from 'node:timers/promises';
import {calcQuery,saveQuery,readQuery} from './sign-draft-ops.mjs';
import {marker} from './sign-channel.mjs';
import {CONTIGUOUS_US_STATES} from './shipping/standard-order-recovery.mjs';
import {address} from './team-plates/integration/identity.mjs';

const requireThat=value=>{if(!value)throw Error('Hold this private checkout for review')};
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const money=x=>({amount:(x/100).toFixed(2),currencyCode:'USD'});
const cents=x=>{
 const m=x?.shopMoney??x;
 requireThat(m?.currencyCode==='USD'&&/^\d{1,8}(?:\.\d{1,2})?$/.test(String(m.amount)));
 return Math.round(Number(m.amount)*100);
};
const keys=(o,s)=>!!o&&Object.keys(o).sort().join(',')===s.split(' ').sort().join(',');
const match=(a,b)=>a.length===b.length&&b.every(x=>a.filter(y=>x.key===y.key&&x.value===y.value).length===1);
const ref=id=>typeof id==='string'&&/^gid:\/\/shopify\/DraftOrder\/[1-9]\d{0,18}$/.test(id);
const pick={address1:'8680 Troy St.',city:'Spring Valley',provinceCode:'CA',zip:'91977',countryCode:'US'};
const testShip={address1:'100 Centre St',city:'New York',provinceCode:'NY',zip:'10013',countryCode:'US'};
const requiredNotes=(n,order)=>'Reusing approved artwork · #'+order+' · Landscape sign '+n+' of 10 · Revision 1 · Same artwork on both sides';
const issueWindow=15*60000;
const allowedHost=url=>{
 const u=new URL(url);
 return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&!u.search&&
  ['recognition-direct.com','www.recognition-direct.com','f375fe-2d.myshopify.com'].includes(u.hostname)&&
  /^(?:\/[1-9]\d*)?\/invoices\/[A-Za-z0-9_-]+\/?$/.test(u.pathname);
};
async function catalog(fetcher,n){
 const options={sides:'2',grommet:'CT',hardware:'so',material:'4mm_coroplast',print:'uv'};
 const form=new FormData();
 for(const [k,val] of Object.entries({product_handle:'coroplast',width:28,height:18,units:'inches',order_quantity:n,catalog_options:JSON.stringify(options)}))form.set(k,String(val));
 for(const [k,val] of Object.entries(options))form.set('option_'+k,val);
 const r=await fetcher('https://checkout.recognition-direct.com/api/catalog-price',{method:'POST',redirect:'error',body:form,signal:AbortSignal.timeout(14000)});
 requireThat(r.ok);const price=await r.json();
 const unit=Math.round(price.unitPrice*100);
 requireThat(Number.isSafeInteger(unit)&&unit>0&&Math.round(price.totalPrice*100)===unit*n);
 return unit;
}
function buyerAddress(x){
 requireThat(x&&typeof x==='object'&&x.countryCode==='US'&&CONTIGUOUS_US_STATES.has(x.provinceCode)&&/^\d{5}(-\d{4})?$/.test(x.zip));
 const safe={};
 for(const key of ['firstName','lastName','address1','address2','company','city','provinceCode','zip','countryCode']){
   const value=x[key];
   if(!value)continue;
   requireThat(typeof value==='string'&&value.length<=140&&value.trim()===value&&!/[\u0000-\u001f<>]/.test(value));
   safe[key]=value;
 }
 requireThat(safe.address1&&safe.city&&safe.lastName);return safe;
}
function pack(m,ch,v,policy){
 const demo=m.kind==='REVIEW',ship=m.delivery==='ship';
 requireThat(keys(m,'op command kind order source ticket created delivery lines products shipping contact')&&
  m.op==='repeat-checkout-v1'&&['quote','open','retire'].includes(m.command)&&typeof m.order==='string'&&/^[1-9]\d{0,14}DTF$/.test(m.order)&&!ch.held(m.order)&&
  typeof m.source==='string'&&/^[1-9]\d{0,15}$/.test(m.source)&&ch.original(m.source)&&
  digest(m.ticket)&&Number.isSafeInteger(m.created)&&m.created<=v.now()+30000&&m.created>v.now()-issueWindow&&
  (ship||m.delivery==='pickup-spring-valley')&&m.shipping===(ship?1995:0));
 requireThat(demo||m.kind==='BUYER'&&policy.buyer===true);
 requireThat(m.command!=='retire'||demo);
 const expected=ship?[1,1,1,1,1,1,1,1,1,1]:[2,1,1,1,0,1,1,1,1,3];
 const method=ship?'Standard shipping':'Pickup';
 const seen=new Set(),markers=new Set();
 requireThat(Array.isArray(m.lines)&&m.lines.length>=1&&m.lines.length<=10);
 if(demo)requireThat(m.contact===null&&m.lines.length===expected.filter(Boolean).length);
 else requireThat(keys(m.contact,'email destination')&&address(m.contact.email)===m.contact.email);
 let products=0,n=0;
 const lineItems=m.lines.map(row=>{
   const {page,revision,qty,unit,slot,description}=row;
   requireThat(keys(row,'page revision qty unit slot description')&&Number.isInteger(page)&&page>=1&&page<=10&&revision===1&&
     !seen.has(page)&&Number.isSafeInteger(qty)&&qty>=1&&qty<=10000&&Number.isSafeInteger(unit)&&unit>=1&&
     digest(slot)&&!markers.has(slot)&&ch.desc(requiredNotes(page,m.order))===description);
   if(demo)requireThat(qty===expected[page-1]&&!ch.matches(slot));
   else requireThat(ch.matches(slot));
   seen.add(page);markers.add(slot);products+=unit*qty;n+=qty;
   return {title:'Coroplast sign · Design '+page+' · 28 × 18 in',quantity:qty,requiresShipping:true,taxable:true,
     originalUnitPriceWithCurrency:money(unit),customAttributes:[{key:'Proof Required',value:'Yes'},
     {key:'Saved design',value:requiredNotes(page,m.order)},{key:marker,value:slot}]};
 });
 requireThat(products===m.products&&Number.isSafeInteger(products)&&products>0);
 const testBatch='RD'+m.order.slice(0,-3)+'-HOSTED-R1';
 const id=v.mac('repeat-draft-v1',demo?testBatch+'-'+m.delivery:m.ticket);
 const qaTag=testBatch+'-'+(ship?'SHIP':'PICKUP');
 const dest=demo?{firstName:'Private',lastName:'Test',...(ship?testShip:pick)}:
    (ship?buyerAddress(m.contact.destination):{...pick,lastName:'Pickup'});
 if(!ship&&!demo)requireThat(m.contact.destination===null);
 const input={lineItems,
   tags:demo?[qaTag,'RD-PRIVATE-QA','TEST-DO-NOT-FULFILL']:['proof-required','sign-reorder','rd-repeat-'+id.slice(0,22)],
   note:demo?'PRIVATE HOSTED CHECKOUT TEST ONLY. Do not fulfill, invoice or accept payment.':'Repeat Coroplast designs. Obtain a new approved proof before printing.',
   shippingLine:{title:method,priceWithCurrency:money(m.shipping)},shippingAddress:dest,
   useCustomerDefaultAddress:false,taxExempt:false,acceptAutomaticDiscounts:false,allowDiscountCodesInCheckout:false,
   customAttributes:[{key:'Proof Required',value:'Yes'},{key:'Shipping Delivery',value:m.delivery},
      ...(demo?[{key:'Private review',value:'TEST ONLY • DO NOT FULFILL'}]:[])],visibleToCustomer:false,
   ...(demo?{}:{email:m.contact.email})};
 return {demo,input,id,stamp:v.fingerprint([m.source,m.ticket,input]),products,shipping:m.shipping,n};
}
function checkedTotals(d,p){
 const tax=cents(d.totalTaxSet),total=cents(d.totalPriceSet);
 requireThat(cents(d.subtotalPriceSet)===p.products&&cents(d.shippingLine?.originalPriceSet)===p.shipping&&total===p.products+p.shipping+tax);
 return {subtotal:p.products,shipping:p.shipping,tax,total,items:p.n,lines:p.input.lineItems.length};
}
function checkItems(actual,p,read){
 const expected=p.input.lineItems;
 requireThat(Array.isArray(actual)&&actual.length===expected.length);
 const seen=new Set();
 for(const line of expected){
  const same=actual.filter(x=>match(x.customAttributes,line.customAttributes));
  requireThat(same.length===1&&!seen.has(same[0]));const a=same[0];seen.add(a);
  requireThat(a.quantity===line.quantity&&cents(read?a.originalUnitPriceSet:a.originalUnitPriceWithCurrency)===cents(line.originalUnitPriceWithCurrency));
  if(read)requireThat(a.title===line.title&&a.custom===true&&a.requiresShipping===true&&a.taxable===true);
 }
}
function confirmed(d,a,p,expected){
 const input=p.input;
 requireThat(d?.id===a.id&&d.status==='OPEN'&&!d.completedAt&&!d.invoiceSentAt&&!d.order&&!d.reserveInventoryUntil&&
  d.visibleToCustomer===false&&!d.taxExempt&&!d.allowDiscountCodesInCheckout&&!d.acceptAutomaticDiscounts&&cents(d.totalDiscountsSet)===0&&
  (p.demo?(!d.email&&!d.phone):address(d.email)===input.email)&&d.tags.length===input.tags.length&&input.tags.every(t=>d.tags.includes(t))&&
  match(d.customAttributes,input.customAttributes)&&d.shippingLine.title===input.shippingLine.title&&
  cents(d.totalShippingPriceSet)===p.shipping&&d.totalQuantityOfLineItems===p.n&&!d.lineItems.pageInfo.hasNextPage);
 const dest=d.shippingAddress;
 requireThat(dest?.countryCodeV2==='US'&&['address1','address2','zip','city','provinceCode'].every(k=>(dest[k]||'')===(input.shippingAddress[k]||'')));
 checkItems(d.lineItems.nodes,p,true);
 const result=checkedTotals(d,p);
 if(result.tax===0&&expected.tax>0)return null;
 requireThat(result.tax===expected.tax&&result.total===expected.total&&allowedHost(d.invoiceUrl));
 return {status:'OPEN',id:a.id,url:d.invoiceUrl,amounts:result};
}
// The authority for draft creation is local to the credential-holding service.
// A lost response can lead to a read of the same ID, never a second save.
export function checkoutWriter({ch,v,graphql,fetcher,held,sourcePair,policy={},pause=delay}){
 v.run('CREATE TABLE IF NOT EXISTS private_repeat_drafts (key TEXT PRIMARY KEY, stamp TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, record BLOB)');
 const find=key=>v.row('SELECT * FROM private_repeat_drafts WHERE key=?',key);
 async function quote(p){
  const prices=new Map(p.input.lineItems.map(l=>[l.quantity,cents(l.originalUnitPriceWithCurrency)]));
  for(const l of p.input.lineItems)requireThat(prices.get(l.quantity)===cents(l.originalUnitPriceWithCurrency));
  const counts=[...prices.keys()];
  for(let i=0;i<counts.length;i+=4)await Promise.all(counts.slice(i,i+4).map(async n=>requireThat(prices.get(n)===await catalog(fetcher,n))));
  const r=(await graphql(calcQuery,{input:p.input}))?.draftOrderCalculate;
  requireThat(r?.userErrors?.length===0&&r.calculatedDraftOrder);
  checkItems(r.calculatedDraftOrder.lineItems,p,false);
  return checkedTotals(r.calculatedDraftOrder,p);
 }
 return async function request(m){
  requireThat(typeof sourcePair==='function'&&sourcePair(m?.source,m?.order)===true);
  const p=pack(m,ch,v,policy);
  const eligible=()=>requireThat(!held(m.source)&&v.now()-m.created<issueWindow);
  eligible();
  if(m.command==='retire'){
    const row=find(p.id);
    if(!row)return {status:'UNUSED'};
    requireThat(p.demo&&row.stamp===p.stamp);
    if(row.state==='CLOSED')return {status:'CLOSED'};
    requireThat(row.record);
    const {id}=v.open('sign-draft-id:'+p.id,row.record);
    requireThat(ref(id));
    const gone=await graphql(readQuery,{id});
    requireThat(gone?.draftOrder===null);
    v.run("UPDATE private_repeat_drafts SET state='CLOSED',record=NULL WHERE key=?",p.id);
    return {status:'CLOSED'};
  }
  if(m.command==='quote'){
    const amounts=await quote(p);
    eligible();
    const active=find(p.id);
    const enabled=p.demo&&policy.privateDrafts===true&&(!active||active.state==='SAVED'&&active.record&&active.stamp===p.stamp&&active.at>v.now()-issueWindow);
    return {status:'QUOTED',amounts,canContinue:!!enabled};
  }
  requireThat(p.demo?policy.privateDrafts===true:policy.buyer===true);
  const inspect=async row=>{
   requireThat(row.stamp===p.stamp&&row.at>v.now()-issueWindow&&row.state==='SAVED'&&row.record);
   const record=v.open('sign-draft-id:'+p.id,row.record);
   requireThat(ref(record.id));
   for(const ms of [0,400,900,1800,3200]){
     if(ms)await pause(ms);
     eligible();
     const d=await graphql(readQuery,{id:record.id});
     const ready=confirmed(d?.draftOrder,record,p,record.expected);
     if(ready){eligible();requireThat(find(p.id)?.state==='SAVED');return ready}
   }
   requireThat(false);
  };
  const r=find(p.id);if(r)return inspect(r);
  const expected=await quote(p);
  eligible();
  const prior=v.tx(()=>{
   const row=find(p.id);
   if(row)return row;
   v.run("INSERT INTO private_repeat_drafts VALUES(?,?,?,'RESERVED',NULL)",p.id,p.stamp,v.now());
   return null;
  });
  if(prior)return inspect(prior);
  let id;
  try{
   const out=(await graphql(saveQuery,{input:p.input}))?.draftOrderCreate;
   id=out?.draftOrder?.id;
   requireThat(!out?.userErrors?.length&&ref(id));
   requireThat(v.run("UPDATE private_repeat_drafts SET state='SAVED',record=? WHERE key=? AND state='RESERVED'",
      v.seal('sign-draft-id:'+p.id,{id,expected}),p.id).changes===1);
  }catch{
   v.run("UPDATE private_repeat_drafts SET state='CHECK' WHERE key=? AND state='RESERVED'",p.id);
   requireThat(false);
  }
  return inspect(find(p.id));
 };
}
