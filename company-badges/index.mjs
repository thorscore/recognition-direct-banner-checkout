import {join} from 'node:path';
import {readFileSync,statfsSync} from 'node:fs';
import {identity,address,minute,age} from '../team-plates/integration/identity.mjs';
import {storage,vault,eq,uid,valid} from '../team-plates/integration/vault.mjs';
import {PILOT_OWNER} from '../tumbler-private/auth.mjs';
import {SHOP} from '../tumbler-private/shopify.mjs';
import {mailer} from '../badge-reorders/index.mjs';
import {proofNotices} from '../badge-reorders/notices.mjs';
import {problem} from '../badge-reorders/shipping.mjs';
import {fields} from '../badge-reorders/product.mjs';
import {program,digest} from './product.mjs';
import {orderService} from './orders.mjs';

const production='https://checkout.recognition-direct.com';
const text=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const unavailable=()=>problem('Open the complete ordering link from your restaurant.',404);
const closed=()=>problem('Open the complete link again to start a new list.',401);
const staffOnly=()=>problem('Please sign in again.',401);
const retry=()=>problem('Wait a minute and try again.',429);
const shopCheck='query PortalConnection { shop { myshopifyDomain currencyCode } currentAppInstallation { accessScopes { handle } } }';
async function json(req){
 const pieces=[];let size=0;
 for await(const chunk of req){
  size+=chunk.length;if(size>65536)throw problem('Split this list into smaller groups.',413);
  pieces.push(chunk);
 }
 try{return JSON.parse(Buffer.concat(pieces).toString('utf8'))}catch{throw problem('Please try again.',400)}
}
export async function configureTeamBadges({base,scope,dataDir,graphql,source,font,local}){
 if(!/^[a-z0-9-]{8,40}$/.test(scope)||(local?!/^http:\/\/127\.0\.0\.1:\d+$/.test(base):base!==production))throw Error('Check portal origin');
 const root='/team-badges/'+scope+'/',host=new URL(base).host;
 const folder=join(dataDir,'team-badges',scope);
 const preview=!!local?.preview;
 const operator=address(local?.operator??PILOT_OWNER);
 const mail=local?.mail??mailer(root+'shop');
 if(local&&(!local.mail||!local.operator||!local.operator.endsWith('.invalid')))throw Error('Use an isolated mailbox');
 const v=vault({...storage(folder),now:local?.now});
 const {run,now,row}=v;
 const room=()=>{const disk=statfsSync(folder);return disk.bavail*disk.bsize>50*1024*1024};
 const data=JSON.parse(source);
 if(!valid(data.nonce)||!valid(data.access))throw Error('Program credentials unavailable');
 const p=program(data,font);
 const service=orderService({p,v,base,root,scope,operator,preview,graphql});
 const staffAuth=identity(v,{operatorEmail:operator,sendCode:async(to,code,role)=>{
  if(preview||role!=='operator'||!eq(to,operator))throw staffOnly();
  await mail.sendCode(operator,code,'operator');
 }});
 const shared=path=>text('../badge-reorders/'+path);
 const files=new Map([
  ['editor.html',text('./editor.html')],['editor.js',text('./editor.js')],
  ['style.css',shared('style.css')+'\n'+text('./extra.css')],['signin.html',shared('signin.html')],['signin.js',shared('signin.js')],
  ['shop.html',text('./shop.html')],['shop.js',shared('shop.js')]
 ]);
 const sessions=new Map(),challenges=new Map(),limits=new Map();
 const worker=preview?null:proofNotices({v,owner:service.owner,read:service.emailProof,deliver:mail.sendProof});
 let connected=!!local,busy=false,timer,stopped=false;
 async function work(){
  if(stopped||busy||!worker)return;
  busy=true;
  try{
   if(!connected){
    const r=await graphql(shopCheck,{});
    const scopes=new Set(r?.currentAppInstallation?.accessScopes?.map(s=>s.handle));
    if(r?.shop?.myshopifyDomain!==SHOP||r.shop.currencyCode!=='USD'||!scopes.has('write_draft_orders')||
     (!scopes.has('read_orders')&&!scopes.has('write_orders'))||!await mail.verify())throw Error('Check store connection');
    connected=true;
   }
   if(!stopped&&room())await worker.cycle();
  }finally{busy=false}
 }
 const background=()=>work().catch(()=>console.error('Team badge service check pending. Retrying.'));
 if(!local){timer=setInterval(background,30000);timer.unref();background()}
 function expire(){
  for(const bag of [sessions,challenges,limits])for(const [key,item] of bag)if(item.expires<=now())bag.delete(key);
 }
 const cleanup=setInterval(expire,minute);cleanup.unref();
 function limit(client,bucket,max){
  if(limits.size>15000)throw retry();
  const key=v.mac('limits',client+'|'+bucket);
  let hit=limits.get(key);
  if(!hit||hit.expires<=now())limits.set(key,hit={expires:now()+minute,count:0});
  if(++hit.count>max)throw retry();
 }
 function begin(link){
  if(!valid(link)||!eq(digest(link),data.access))throw unavailable();
  if(sessions.size>=2000)throw retry();
  // Per-tab memory only. A shared URL cannot recover a previous buyer's data.
  const raw=uid(),id=v.mac('order-tab',raw),ttl=120*minute;
  sessions.set(id,{id,expires:now()+ttl,role:preview?'preview':'buyer',review:null});
  return {session:raw,remainingMs:ttl,...p.config,preview,sample:p.image({name:'Your name',title:'Job title',copies:1})};
 }
 async function handle(req,res,url){
  const part=url.pathname.slice(root.length);
  const name=(local?'':'__Host-')+'rd-staff-'+scope+'-';
  const cookie=k=>req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+k+'='))?.slice(name.length+k.length+1);
  function set(k,val,life){res.setHeader('Set-Cookie',name+k+'='+val+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+Math.floor(life/1000)+(local?'':'; Secure'))}
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  const send=(code,mime,content)=>{res.writeHead(code,{'Content-Type':mime});res.end(content)};
  const reply=(content,code=200)=>send(code,'application/json; charset=utf-8',JSON.stringify(content));
  const page=f=>send(200,'text/html; charset=utf-8',files.get(f));
  const respond=result=>{
   if(!result.file)return reply(result);
   res.setHeader('Content-Disposition','attachment; filename="'+result.name+'"');
   send(200,result.name.endsWith('.pdf')?'application/pdf':'application/zip',result.file);
  };
  try{
   if(req.headers.host!==host||url.origin!==base||url.search||!url.pathname.startsWith(root))throw unavailable();
   const client=cookie('client'),raw=cookie('session');
   const active=()=>{
    if(!valid(client)||!valid(raw)||preview)throw staffOnly();
    const a=staffAuth.session(client,raw,'operator');
    if(!a||a.owner!==v.identity(operator))throw staffOnly();
    return a;
   };
   if(req.method==='GET'){
    if(part==='')return page('editor.html');
    if(part==='brand.png')return send(200,'image/png',p.brand);
    if(['style.css','editor.js','signin.js','shop.js'].includes(part))
     return send(200,part.endsWith('css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8',files.get(part));
    if(part==='shop'&&!preview){
     if(!valid(client))set('client',uid(),480*minute);
     try{active()}catch{return page('signin.html')}
     return page('shop.html');
    }
    throw unavailable();
   }
   if(req.method!=='POST'||req.headers.origin!==base||req.headers['x-rd-badges']!=='1'||
    !/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')||
    (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))throw problem('Use your original portal link.',403);
   const body=await json(req),[area,cmd,...rest]=part.split('/');
   if(rest.length)throw unavailable();
   if(area==='api'){
    if(cmd==='open'){
     fields(body,['link']);limit('all','open',150);return reply(begin(body.link));
    }
    const token=req.headers['x-rd-tab'];
    if(!valid(token))throw closed();
    const id=v.mac('order-tab',token),a=sessions.get(id);
    if(!a||a.expires<=now())throw closed();
    if(cmd==='end'){a.review=null;sessions.delete(id);return reply({})}
    if(!['image','estimate','review','reset','pdf','checkout'].includes(cmd))throw unavailable();
    limit(id,cmd,({checkout:6,pdf:10,review:24})[cmd]??300);
    if(cmd==='checkout'){
     if(preview)throw problem('Checkout is disabled in this preview.',403);
     if(!connected||!room())throw problem('Please call the shop at (619) 465-0055.',503);
     limit('all','checkout',36);
    }
    const result=await service.action(a,cmd,body);
    if(a.expires<=now()||sessions.get(id)!==a)throw closed();
    return respond(result);
   }
   if(area!=='staff'||preview||!valid(client))throw staffOnly();
   if(cmd==='code'){
    fields(body,['email']);limit(client,cmd,1);limit('all','code',30);
    const challenge=uid(),attempt={client,expires:now()+age};
    challenges.set(challenge,attempt);
    let to;try{to=address(body.email)}catch{to=''}
    if(eq(to,operator)){
     attempt.pending=staffAuth.issue(client,operator,'operator').then(r=>{attempt.challenge=r.challenge})
      .catch(()=>{console.error('Team badge shop sign-in could not be delivered.')});
    }
    return reply({challenge});
   }
   if(cmd==='verify'){
    fields(body,['challenge','code']);limit(client,cmd,10);
    const attempt=challenges.get(body.challenge);
    const err=()=>problem('Use the newest code in this tab within 10 minutes.',401);
    if(!attempt||attempt.expires<=now()||!eq(client,attempt.client))throw err();
    await attempt.pending;
    let verified;
    try{verified=staffAuth.verify(client,attempt.challenge,body.code,'operator')}catch{throw err()}
    challenges.delete(body.challenge);set('session',verified.raw,verified.ttl);return reply({ok:true});
   }
   const actor=active();
   if(cmd==='logout'){staffAuth.logout(actor);set('session','',0);return reply({ok:true})}
   if(!['details','proof','files'].includes(cmd))throw unavailable();
   limit(actor.id,cmd,15);
   const result=await service.staff(cmd,body,active);
   if(active().id!==actor.id)throw staffOnly();
   return respond(result);
  }catch(e){
   if(!e.safe)console.error('Team badge request unavailable.');
   if(!res.headersSent)return reply(e.safe?{error:e.message,field:e.field,index:e.index}:{error:'The shop is temporarily unavailable. Please try again.'},e.safe?e.status:503);
   if(!res.writableEnded)res.end();
  }
 }
 return {root,handle,ready:()=>!stopped&&connected&&!preview&&room(),...(local?{work}:{}),
  async close(){stopped=true;clearInterval(timer);clearInterval(cleanup);await worker?.close();v.close()}};
}
