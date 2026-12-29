import {join} from 'node:path';
import {readFileSync,statfsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createTransport} from 'nodemailer';
import {alertConfig} from '../express-one-alerts.mjs';
import {storage,vault,eq,uid,valid} from '../team-plates/integration/vault.mjs';
import {identity,address,minute,age} from '../team-plates/integration/identity.mjs';
import {PILOT_OWNER} from '../tumbler-private/auth.mjs';
import {SHOP} from '../tumbler-private/shopify.mjs';
import {packageDigest} from './manifest.mjs';
import {orders} from './checkout.mjs';
import {proofNotices,proofSender} from './notices.mjs';
import {fields,product} from './product.mjs';
import {problem} from './shipping.mjs';

const root='/badge-reorders/',production='https://checkout.recognition-direct.com';
const checkShop='query BadgeReorderConnection { shop { myshopifyDomain currencyCode } currentAppInstallation { accessScopes { handle } } }';
const read=file=>readFileSync(new URL('./'+file,import.meta.url));
const digest=b=>createHash('sha256').update(b).digest('hex');
const denied=()=>problem('Please sign in again.',401);
const missing=()=>problem('Not available.',404);
const wait=()=>problem('Please wait a minute before trying again.',429);
async function bytes(req,max){
 const pieces=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>max)throw problem('Request too large.',413);pieces.push(chunk)}
 return Buffer.concat(pieces);
}
async function jsonBody(req){
 const b=await bytes(req,65536);
 try{return JSON.parse(b.toString('utf8'))}catch{throw problem('Please try again.',400)}
}
export function mailer(shopPath){
 const settings=alertConfig({...process.env,EXPRESS_ONE_EMAIL_ENABLED:'true'},false);
 if(!settings.enabled)throw Error('Sign-in unavailable');
 const smtp=createTransport(settings.smtp);
 return {
  verify:()=>smtp.verify(),
  sendProof:proofSender(smtp,settings.from,address(PILOT_OWNER),production,shopPath),
  sendCode:async(to,code,role)=>{
   const result=await smtp.sendMail({to,from:{name:'Recognition Direct',address:settings.from},envelope:{from:settings.from,to:[to]},
    subject:role==='operator'?'Recognition Direct | Shop badge files sign-in':role==='preview'?'Recognition Direct | Badge owner preview sign-in':'Recognition Direct | Badge reorder sign-in',
    text:'Your one-time code is '+code+'.\n\nEnter this code on the Recognition Direct page where you requested it. It expires in 10 minutes. Never share it. If you did not request a code, you can ignore this email.\n\nRecognition Direct\n(619) 465-0055'});
   if(result.accepted?.length!==1||result.accepted[0].toLowerCase()!==to||result.rejected?.length)throw Error('Mail not accepted');
  }
 };
}

// No mock switches on the hosted endpoint. Local integration tests supply
// loopback-only dependencies via a separate, unpublished test listener.
export async function configureBadgeReorders({base,dataDir,graphql,local}){
 if(local?!/^http:\/\/127\.0\.0\.1:\d+$/.test(base):base!==production)throw Error('Incorrect badge origin');
 const mail=local?.mail??mailer();
 const operator=address(local?.operator||PILOT_OWNER);
 const folder=join(dataDir,'badge-reorders');
 const v=vault({...storage(folder),now:local?.now});
 const {row,run,mac,now}=v;
 const room=()=>{const disk=statfsSync(folder);return disk.bavail*disk.bsize>50*1024*1024};
 run('CREATE TABLE IF NOT EXISTS program(id INTEGER PRIMARY KEY CHECK (id=1), locked BLOB NOT NULL)');
 const expected=local?.digest??packageDigest;
 let account,service,brand,verified=false,activating=false;
 // The order page can also verify the shop owner, with a dedicated review-only
 // identity. Staff file access and the buyer's checkout remain separate.
 function recipient(role){
  if(role==='buyer')return account.buyer;
  if(role==='preview'||role==='operator')return operator;
  throw denied();
 }
 const auth=identity(v,{operatorEmail:operator,sendCode:async(to,code,role)=>{
  if(!eq(to,recipient(role)))throw denied();
  await mail.sendCode(to,code,role);
 }});
 function load(b){
  if(!eq(digest(b),expected))throw missing();
  const data=JSON.parse(b.toString('utf8'));
  if(address(data.buyer)!==data.buyer||data.buyer===operator||!valid(data.nonce))throw Error('Verify invitation');
  const p=product(data);
  const svc=orders({v,account:data,p,base,graphql,operator});
  const sample=svc.build({people:[{name:'Sample',title:'',copies:1}],shipTo:p.home});
  if(sample.q.shipping!==1995||sample.q.mode!=='estimated'||!room())throw Error('Check order setup');
  return {data,svc,image:Buffer.from(data.files['brand.png'],'base64')};
 }
 function activate({data,svc,image}){account=data;service=svc;brand=image}
 function readSaved(){
  const saved=row('SELECT locked FROM program WHERE id=1');
  if(saved)activate(load(v.unbox('private-package',saved.locked)));
 }
 readSaved();
 async function check(){
  const r=await graphql(checkShop,{});
  const scopes=new Set(r?.currentAppInstallation?.accessScopes?.map(s=>s.handle));
  if(r?.shop?.myshopifyDomain!==SHOP||r.shop.currencyCode!=='USD'||!scopes.has('write_draft_orders')||
    (!scopes.has('read_orders')&&!scopes.has('write_orders')))throw Error('Check store connection');
  if(!await mail.verify())throw Error('Sign-in email unavailable');
  verified=true;
 }
 // A one-time, TLS-only transfer. The public source includes a digest of
 // a randomly salted package, never the private recipient, address or artwork.
 async function provision(req){
  if(account||activating||req.headers['content-type']!=='application/octet-stream'||
    req.headers['x-rd-package']!=='locked-badges-v1'||req.headers.origin||req.headers['sec-fetch-site'])throw missing();
  const b=await bytes(req,1600000);
  if(!eq(digest(b),expected)||account||activating)throw missing();
  activating=true;
  try{
   const prepared=load(b);
   await check();
   run('INSERT INTO program(id,locked) VALUES(1,?)',v.box('private-package',b));
   readSaved();if(!account||!eq(account.nonce,prepared.data.nonce))throw Error('Storage check failed');
   v.log('badge-program-ready');
  }finally{activating=false}
 }
 // The recurring check also covers an already-paid order on the first boot
 // and a missed payment event. It runs independently of shop sign-in.
 let queue,timer,stopped=false,running;
 async function tick(){
  if(!account||stopped)return;
  if(!verified)await check();
  if(!queue&&!stopped)queue=proofNotices({v,owner:v.identity(account.buyer),read:service.emailProof,deliver:mail.sendProof});
  if(!stopped&&room())await queue.cycle();
 }
 function cycle(){
  if(!running)running=tick().finally(()=>{running=undefined});
  return running;
 }
 const background=()=>cycle().catch(()=>console.error('Badge portal connection or proof mail unavailable. Retrying.'));
 if(!local){
  timer=setInterval(background,30000);timer.unref();
  if(account)background();
 }else if(account)check().catch(()=>console.error('Badge reorder connection check unavailable.'));
 const limits=new Map(),attempts=new Map();
 function limit(client,action,max){
  for(const [key,item] of limits)if(item.end<=now())limits.delete(key);
  for(const [key,item] of attempts)if(item.expires<=now())attempts.delete(key);
  if(limits.size>5000)throw wait();
  const k=mac('limit',client+'/'+action);
  let entry=limits.get(k);
  if(!entry)limits.set(k,entry={n:0,end:now()+minute});
  if(++entry.n>max)throw wait();
 }
 function issue(client,role,body){
  fields(body,['email']);
  let to;
  try{to=address(body.email)}catch{throw problem('Enter a valid email address.')}
  const id=uid(),expires=now()+age;
  // Same response and timing for all valid-looking addresses. Only a match
  // can enqueue mail. Codes are single-use and bound to this specific browser.
  const scope=role==='buyer'&&eq(to,operator)?'preview':role;
  const item={client,role,scope,expires};
  attempts.set(id,item);
  if(eq(to,recipient(scope))){
   item.pending=auth.issue(client,to,scope).then(r=>{item.challenge=r.challenge}).catch(e=>{
    if(e.status!==429)console.error('Badge reorder code delivery needs attention.');
   });
  }
  return {challenge:id,expires,resendAt:now()+minute};
 }
 async function verify(client,role,body){
  fields(body,['challenge','code']);
  const fail=()=>problem('Check the newest code and try again. Codes expire after 10 minutes and work once.',401);
  const a=valid(body.challenge)&&attempts.get(body.challenge);
  if(!a||a.client!==client||a.role!==role||a.expires<=now())throw fail();
  await a.pending;
  let result;
  try{result=auth.verify(client,a.challenge,body.code,a.scope)}catch{throw fail()}
  attempts.delete(body.challenge);
  const s=auth.session(client,result.raw,a.scope);
  if(!s||s.owner!==v.identity(recipient(a.scope)))throw denied();
  const ttl=Math.min((a.scope==='preview'?30:120)*minute,result.ttl);
  run('UPDATE sessions SET expires=? WHERE id=?',now()+ttl,s.id);
  return {ttl,raw:result.raw};
 }
 const pageFiles=new Map(['style.css','signin.js','editor.js','shop.js','signin.html','editor.html','shop.html'].map(f=>[f,read(f)]));
 const pathName=new URL(base).host;
 async function handle(req,res,u){
  const part=u.pathname.slice(root.length);
  const role=(part==='shop'||part.startsWith('staff/'))?'operator':'buyer';
  const prefix=(local?'':'__Host-')+'rdbadges-'+role+'-';
  const get=k=>req.headers.cookie?.split(';').map(t=>t.trim()).find(t=>t.startsWith(prefix+k+'='))?.slice(prefix.length+k.length+1);
  const set=(k,value,ttl)=>res.setHeader('Set-Cookie',prefix+k+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+Math.floor(ttl/1000)+(local?'':'; Secure'));
  const send=(code,type,b)=>{res.writeHead(code,{'Content-Type':type});res.end(b)};
  const json=(data,status=200)=>send(status,'application/json; charset=utf-8',JSON.stringify(data));
  const file=(name,type='text/html')=>send(200,type+'; charset=utf-8',pageFiles.get(name));
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store, private, max-age=0');
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
  try{
   if(req.headers.host!==pathName||u.origin!==base||u.search)throw missing();
   if(u.pathname===root.slice(0,-1)&&req.method==='GET'){res.writeHead(302,{Location:root});res.end();return}
   if(part==='setup'&&req.method==='POST'){
    await provision(req);return json({ready:!!account&&verified});
   }
   if(part==='ready'&&req.method==='GET')return json({ready:!!account&&verified&&room(),version:'locked-1'});
   if(!account)throw missing();
   const client=get('browser'),raw=get('session');
   const active=()=>{
    if(!valid(client))throw denied();
    const session=auth.session(client,raw,role)||(role==='buyer'&&auth.session(client,raw,'preview'));
    if(!session||session.owner!==v.identity(recipient(session.role)))throw denied();
    return session;
   };
   if(req.method==='GET'){
    if(part==='brand.png')return send(200,'image/png',brand);
    if(part==='style.css')return file(part,'text/css');
    if(part==='signin.js')return file(part,'text/javascript');
    if(part==='editor.js'||part==='shop.js')return file(part,'text/javascript');
    if(part!==''&&part!=='shop')throw missing();
    if(!valid(client))set('browser',uid(),8*60*minute);
    try{active()}catch{return file('signin.html')}
    return file(role==='buyer'?'editor.html':'shop.html');
   }
   if(req.method!=='POST'||!part.startsWith(role==='buyer'?'api/':'staff/')||
     req.headers.origin!==base||req.headers['x-rd-badges']!=='1'||!valid(client)||
     !/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')||
     (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))throw problem('Open the badge link again.',403);
   const cmd=part.split('/')[1];
   if(part.split('/').length!==2)throw missing();
   const data=await jsonBody(req);
   if(cmd==='code'||cmd==='verify'){
    limit(client,cmd,cmd==='code'?1:10);
    limit('all',cmd,cmd==='code'?60:150);
    if(cmd==='code')return json(issue(client,role,data));
    const result=await verify(client,role,data);
    set('session',result.raw,result.ttl);return json({ok:true});
   }
   const actor=active();
   if(cmd==='logout'){auth.logout(actor);set('session','',0);return json({ok:true})}
   if(actor.role==='preview'&&cmd==='checkout')throw problem('Only the buyer can check out.',403);
   const allowed=role==='buyer'?['start','image','estimate','address','cancel','review','pdf','checkout']:['details','proof','files'];
   if(!allowed.includes(cmd))throw missing();
   limit(client,cmd,({pdf:12,review:30,checkout:12,files:8,proof:10,details:15})[cmd]??360);
   if(cmd==='checkout'&&!room())throw problem('Please call the shop at (619) 465-0055.',503);
   const answer=await service.action(actor,cmd,data,active);
   if(active().id!==actor.id)throw denied();
   if(answer.file){
    res.setHeader('Content-Disposition','attachment; filename="'+answer.name+'"');
    return send(200,answer.name.endsWith('.pdf')?'application/pdf':'application/zip',answer.file);
   }
   return json(answer);
  }catch(e){
   if(!e.safe)console.error('Badge reorder request unavailable.');
   if(!res.headersSent)return json({error:e.safe?e.message:'The badge service is temporarily unavailable. Please call (619) 465-0055.',
    ...(e.safe?{field:e.field,index:e.index}:{})},e.safe?e.status:503);
   if(!res.writableEnded)res.end();
  }
 }
 return {handle,...(local?{cycle}:{}),close(){
  stopped=true;clearInterval(timer);queue?.close();
  if(running)return running.finally(()=>v.close());
  v.close();
 }};
}
