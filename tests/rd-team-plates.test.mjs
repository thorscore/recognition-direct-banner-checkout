import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {unzipSync} from 'fflate';
import {PDFDocument} from 'pdf-lib';
import {configureTeamPlates} from '../team-plates/index.mjs';
import {catalog,defaults,digest} from '../team-plates/model.mjs';
import {SHOP,variantId} from '../team-plates/integration/shop.mjs';
import {PILOT_OWNER} from '../tumbler-private/auth.mjs';

// Isolated fake mail transport and Shopify reader. All requests stay on loopback.
const email='synthetic-team@example.com',other='another@example.com';
const raw='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><path fill="#dc703f" d="M0 5h60v70H0Z"/><circle cx="79" cy="42" r="25" fill="#113b70"/></svg>';
const logo={file:'QA-shapes.svg',source:Buffer.from(raw).toString('base64')};
const people=[{name:'Jane Example',title:'Design',copies:2},{name:'Alexander Mitchell-Wellington III',title:'',copies:1}];
const form=(rows=people,extra={})=>({options:defaults,rows,request:randomUUID(),...extra});
const money=n=>({shopMoney:{amount:String(n/100),currencyCode:'USD'}});
const ref=g=>({team:g.id,rev:g.rev}),proof=g=>({...ref(g),proofHash:g.proofHash});
function line(item,n){
 return {id:'gid://shopify/LineItem/'+(n+1),variant:{id:variantId(item.id)},quantity:item.quantity,currentQuantity:item.quantity,
  originalUnitPriceSet:money(catalog.variants.find(v=>v.id===item.id)?.price||2300),customAttributes:Object.entries(item.properties).map(([key,value])=>({key,value}))};
}
const fakeOrder=(id,items,mail=email)=>({id:'gid://shopify/Order/'+id,name:'#TEST-'+id,email:mail,fullyPaid:true,cancelledAt:null,test:false,displayFinancialStatus:'PAID',displayFulfillmentStatus:'UNFULFILLED',refunds:[],totalOutstandingSet:money(0),totalRefundedSet:money(0),lineItems:{nodes:items.map(line),pageInfo:{hasNextPage:false}}});
async function setup(t){
 let api,now=Date.now(),badPrice=false,mailFail=false;
 const dataDir=mkdtempSync(join(tmpdir(),'rd-test-plates-'));
 const server=createServer((req,res)=>api.handle(req,res,new URL(req.url,base)));
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port;
 const inbox=[],orders=new Map(),shop={myshopifyDomain:SHOP,currencyCode:'USD'};
 const graphql=async(q,vars)=>{
  assert.match(q,/^query /);
  if(q.includes('CheckNameplateReceiver'))return {webhookSubscriptions:{nodes:['ORDERS_PAID','REFUNDS_CREATE','ORDERS_CANCELLED'].map(topic=>({topic,uri:vars.uri})),pageInfo:{hasNextPage:false}}};
  if(q.includes('CurrentTeamNameplateCatalog'))return {shop,nodes:catalog.variants.map(x=>({...x,price:String(x.price/100+(badPrice?1:0)),availableForSale:true,id:variantId(x.id),product:{status:'ACTIVE',handle:catalog.handle}}))};
  assert.match(q,/ReadTeamNameplatePayment/);return {shop,order:orders.get(vars.id.split('/').pop())};
 };
 function start(){api=configureTeamPlates({dataDir,base,graphql,local:{now:()=>now,send:async m=>{if(mailFail)throw Error('offline');inbox.push(m)}}});api.connected()}
 start();
 t.after(async()=>{await new Promise(ok=>server.close(ok));api.close();rmSync(dataDir,{recursive:true,force:true})});
 async function browser(operator=false){
  let session;
  const cookies=new Map();
  const request=async(path,b,expect=200,origin=base)=>{
   const r=await fetch(base+'/team-plates/'+path,{method:b?'POST':'GET',headers:{Origin:origin,Cookie:[...cookies].map(a=>a.join('=')).join('; '),'Content-Type':'application/json',...(session?{'X-Badge-Session':session}:{})},body:b?JSON.stringify(b):undefined});
   for(const c of r.headers.getSetCookie()){const [k,value]=c.split(';')[0].split('=');cookies.set(k,value)}
   const type=r.headers.get('content-type');
   const d=type.includes('json')?await r.json():type.startsWith('text')?await r.text():Buffer.from(await r.arrayBuffer());
   assert.equal(r.status,expect,path+' '+(d?.error||''));
   if(path.endsWith('/sign-out')&&r.ok)session=null;
   return d;
  };
  const path=operator?'operator/':'library/';
  async function sign(addr=operator?PILOT_OWNER:email){
   const {challenge}=await request(path+'code',{email:addr});
   const code=inbox.at(-1).text.match(/\b\d{8}\b/)[0];assert.equal(inbox.at(-1).to,addr);
   session=(await request(path+'verify',{challenge,code})).session;
   await request(path+'verify',{challenge,code},401);
  }
  const html=await request(operator?'shop':'');
  assert.doesNotMatch(html,/simulate|private test|fictional|sample team/i);
  return {request,sign};
 }
 const event=(topic,id,items,delivery=randomUUID())=>api.receive(topic,{id,order_id:id,line_items:items?.map(item=>({variant_id:item.id,properties:Object.entries(item.properties).map(([name,value])=>({name,value}))}))},delivery);
 const stage=async(items,id='101',mail=email)=>{
  orders.set(id,fakeOrder(id,items,mail));
  const delivery=randomUUID();
  event('orders/paid',id,items,delivery);event('orders/paid',id,items,delivery);await api.cycle();
 };
 return {browser,orders,inbox,stage,event,api:()=>api,forward:n=>now+=n,bad:()=>badPrice=true,fail:b=>mailFail=b,restart(){api.close();start()}};
}

test('guest cart, duplicate protection, mixed paid event, correction, PDF approval, exact shop package and archived repeat',async t=>{
 const f=await setup(t),guest=await f.browser(),q=guest.request;
 assert.equal((await q('status')).ready,true);
 const src=await q('logo',logo);
 assert.equal(src.kind,'vector');
 const data=form(people,{logoKey:src.key});
 const g=await q('cart',data);
 assert.equal(g.copies,3);assert.equal(g.unit,2750);assert.equal(g.subtotal,8250);
 assert.equal(g.item.id,'68927112184104');assert.equal(g.item.quantity,3);
 assert.equal(JSON.stringify(g.item).includes(people[0].name),false);
 assert.equal((await q('cart',data)).id,g.id);
 assert.equal((await q('cart',{...data,request:randomUUID()})).id,g.id);
 await q('cart',{...data,rows:[people[0]]},409);
 const wall=await q('cart',form([people[0]],{options:{...defaults,mount:'wall'}}));
 assert.equal(wall.subtotal,3500);assert.equal(wall.item.id,'68927112216872');
 assert.deepEqual((await q('edit',ref(g))).people,people);
 const outsider=await f.browser();await outsider.request('edit',ref(g),404);
 f.restart();assert.equal((await q('edit',ref(g))).logo.source,logo.source);
 const items=[g.item,wall.item,{id:'9382',quantity:1,properties:{}}];
 await f.stage(items);
 assert.equal(f.inbox.length,2);assert.ok(f.inbox.every(m=>m.to===email));
 assert.match(f.inbox[0].text,/#team-proof=[\w-]+\.1/);
 f.event('orders/paid','101',items);await f.api().cycle();assert.equal(f.inbox.length,2);
 await q('proof-open',ref(g),401);await q('edit',ref(g),404);
 await outsider.sign(other);await outsider.request('proof-open',ref(g),404);
 const customer=await f.browser();await customer.sign();const c=customer.request;
 assert.equal((await c('library/history',{})).groups.length,2);
 const saved=await c('proof-open',ref(g));assert.equal(saved.proofHash,g.proofHash);
 const oldPdf=await c('proof-pdf',ref(g));assert.equal(digest(oldPdf),g.proofHash);
 assert.equal((await PDFDocument.load(oldPdf)).getPageCount(),2);
 const approve=group=>({...proof(group),request:randomUUID(),confirm:true});
 await c('approve',approve(g),409);
 for(const index of [0,1])await c('proof-seen',{...proof(g),index});
 const a=approve(g);
 assert.equal((await c('approve',a)).approved,true);assert.equal((await c('approve',a)).approved,true);
 const shop=await f.browser(true);await shop.sign();const op=shop.request;
 assert.equal((await op('operator/list',{})).jobs.length,1);
 await c('operator/list',{},401);
 const l=await c('logo',logo),p=[{...people[0],title:'Lead'},people[1]];
 await c('cart',form([p[0]],{...ref(g),logoKey:l.key}),409);
 const g2=await c('cart',form(p,{...ref(g),logoKey:l.key}));assert.equal(g2.rev,2);
 assert.notEqual(g2.proofHash,g.proofHash);
 await op('operator/files',proof(g),409);
 await c('approve',a,409);await c('approve',approve(g2),409);
 await f.api().cycle();assert.match(f.inbox.at(-1).text,/revision 2/);
 for(const index of [0,1])await c('proof-seen',{...proof(g2),index});
 await c('approve',approve(g2));await f.api().cycle();
 assert.equal(f.inbox.at(-1).to,PILOT_OWNER);
 f.restart();
 const zip=unzipSync(await op('operator/files',proof(g2)));
 const manifest=JSON.parse(Buffer.from(zip['packing-list.json']));
 assert.equal(manifest.revision,2);assert.equal(manifest.plates,3);assert.equal(manifest.items.length,2);
 assert.equal(manifest.proofSHA256,g2.proofHash);
 assert.equal(manifest.print.mirrorInFile,false);assert.equal(manifest.print.whiteInk,'artwork-only');
 assert.equal(Buffer.from(zip['original/unaltered-logo.svg']).toString(),raw);
 for(const entry of manifest.items){
  const pdf=await PDFDocument.load(zip[entry.file]);
  assert.deepEqual(pdf.getPage(0).getSize(),{width:720,height:144});
  assert.equal(pdf.getPageCount(),1);
  assert.equal(digest(zip[entry.file]),entry.sha256);
 }
 await c('cart',form(p,{...ref(g2),logoKey:l.key}),409);
 const review=await c('library/review-past',ref(g2));
 const consent={token:review.token,proofHash:g2.proofHash,confirm:true,copies:3};
 await c('library/confirm-past',{...consent,confirm:false},409);
 await c('cart',form(p,{logoKey:l.key}),409);
 const confirmed=await c('library/confirm-past',consent);
 assert.deepEqual(confirmed.people,p);
 const again=await c('cart',form(p,{logoKey:l.key,repeat:confirmed.token}));
 assert.notEqual(again.id,g.id);
 await c('library/confirm-past',consent,404);
 f.event('refunds/create','101');await op('operator/files',proof(g2),409);assert.equal((await op('operator/list',{})).jobs.length,0);
});

test('layout, account separation, verification expiry, blank roster, rate checks and request guards',async t=>{
 const f=await setup(t),a=await f.browser(),b=await f.browser(),c=a.request;
 const req={email},path='library/code';
 const one=await c(path,req),first=f.inbox.at(-1).text.match(/\b\d{8}\b/)[0];
 await c(path,req,429);f.forward(601000);
 await c('library/verify',{code:first,challenge:one.challenge},401);
 await a.sign();await b.sign(other);
 const key=randomUUID();
 const pack={label:'Department',requestKey:key,options:{...defaults,font:'Carlito'},logo:null,schema:'rd-plate-layout.v1'};
 const layout=await c('library/save',pack);
 assert.equal((await c('library/save',pack)).id,layout.id);
 f.restart();
 const opened=await c('library/open',{id:layout.id});assert.equal(opened.options.font,'Carlito');
 assert.deepEqual(Object.keys(opened).sort(),['schema','options','logo','label'].sort());
 await b.request('library/open',{id:layout.id},404);
 await c('library/save',{...pack,people},422);
 await c('library/list',{},403,'https://example.net');
 await c('operator/files',{},401);await c('test-paid',{},404);
 await c('cart',form([people[0],people[0]]),409);
 await c('cart',form([{...people[0],name:''}]),422);
 await c('cart',form(people,{price:0}),422);
 const group=await c('cart',form([people[0],people[0]],{confirmsDuplicates:true}));
 assert.equal(group.copies,4);
 await f.stage([group.item],'102',other);
 assert.equal((await b.request('library/history',{})).groups.length,0);
 await c('library/sign-out',{});await c('library/list',{},401);
 f.bad();f.forward(61000);await c('cart',form(),503);
});

test('altered order, cancellation, no unrelated mail and recoverable delivery failure',async t=>{
 const f=await setup(t),c=(await f.browser()).request,g=await c('cart',form());
 await f.stage([{...g.item,quantity:4}],'201');assert.equal(f.inbox.length,0);
 await f.stage([{id:'123',quantity:1,properties:{}}],'202');assert.equal(f.inbox.length,0);
 f.fail(true);await f.stage([g.item],'203');assert.equal(f.inbox.length,0);
 f.restart();f.fail(false);f.forward(35000);await f.api().cycle();assert.equal(f.inbox.length,1);
 f.event('orders/cancelled','203');f.forward(35000);
 const buyer=await f.browser();await buyer.sign();await buyer.request('proof-open',ref(g),409);
});

test('existing Shopify receiver authenticates before enqueuing and blocks cancelled files',async t=>{
 const {configureTumblerPrivate}=await import('../tumbler-private/index.mjs');
 const {createHmac}=await import('node:crypto');
 const f=await setup(t),group=await (await f.browser()).request('cart',form());
 const tmp=mkdtempSync(join(tmpdir(),'rd-teams-receiver-test-'));
 const secret=randomUUID();
 const server=createServer((req,res)=>app.handle(req,res,new URL(req.url,base)));
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port;
 const app=await configureTumblerPrivate({testing:true,dataDir:tmp,base,webhookSecret:secret,graphql:async()=>assert.fail('unexpected Shopify call'),send:async()=>assert.fail('unexpected delivery'),onNameplateEvent:(...args)=>f.api().receive(...args)});
 t.after(async()=>{await new Promise(ok=>server.close(ok));await app.close();rmSync(tmp,{recursive:true,force:true})});
 const body=JSON.stringify({id:108,line_items:[{variant_id:Number(group.item.id),properties:Object.entries(group.item.properties).map(([name,value])=>({name,value}))}]});
 const hook=async(topic,key)=>fetch(base+'/private-tumbler/webhooks',{method:'POST',headers:{
  'x-shopify-topic':topic,'x-shopify-shop-domain':SHOP,'x-shopify-webhook-id':randomUUID(),
  'x-shopify-hmac-sha256':createHmac('sha256',key).update(body).digest('base64'),'content-type':'application/json'
 },body});
 f.orders.set('108',fakeOrder('108',[group.item]));
 assert.equal((await hook('orders/paid',randomUUID())).status,401);
 await f.api().cycle();assert.equal(f.inbox.length,0);
 assert.equal((await hook('orders/paid',secret)).status,200);
 f.restart();await f.api().cycle();assert.equal(f.inbox.length,1);
 assert.equal((await hook('orders/cancelled',secret)).status,200);
 const buyer=await f.browser();await buyer.sign();await buyer.request('proof-open',ref(group),409);
});
