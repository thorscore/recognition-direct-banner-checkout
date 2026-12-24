import {readFileSync,statfsSync} from 'node:fs';
import {storage,vault,eq,uid,valid} from './integration/vault.mjs';
import {identity,sessionLife} from './integration/identity.mjs';
import {teams} from './integration/teams.mjs';
import {shopify} from './integration/shop.mjs';
import {messages} from './mail.mjs';
import {prepareLogo} from './integration/art.mjs';
import {check,catalog,defaults,compose,previewData,cleanRow,layoutOptions,logoFrom,keys} from './model.mjs';

const root='/team-plates/';
const assets=Object.fromEntries(['index.html','client.js','style.css','shop.html','shop.js'].map(n=>[n,readFileSync(new URL('./web/'+n,import.meta.url))]));
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
const body=async(req,limit)=>{
 check(req.headers['content-type']?.split(';')[0]==='application/json','Use the nameplate designer.',415);
 check(!req.headers['content-length']||Number(req.headers['content-length'])<=limit,'File too large.',413);
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;check(size<=limit,'File too large.',413);chunks.push(chunk)}
 let b;
 try{b=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{}
 check(b&&typeof b==='object'&&!Array.isArray(b),'Please reload your designer.');
 return b;
};
export function configureTeamPlates({dataDir,base,graphql,local}){
 if(local&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Use a loopback fixture');
 if(!local&&base!=='https://checkout.recognition-direct.com')throw Error('Use the checkout origin');
 const site=local?.site||'https://recognition-direct.com';
 const v=vault({...storage(dataDir),now:local?.now});
 const mail=messages(v,base,local?.send);
 const shop=shopify(graphql,base,v.now),auth=identity(v,{...mail,prepareLogo}),svc=teams(v,auth,shop);
 const {now,row,run,all}=v;
 const limits=new Map();
 function guard(client,action){
  const cap=({cart:12,logo:10,save:10,files:8})[action];
  if(!Number.isInteger(cap))return;
  const key=client+action;
  let slot=limits.get(key);
  if(!slot||slot.until<now()){slot={until:now()+60000,hits:0};limits.set(key,slot)}
  check(++slot.hits<=cap,'Please wait a minute before trying again.',429);
 }
 let running,verified=0,cleaned=0,receiver=false;
 const room=()=>{const st=statfsSync(dataDir);return st.bavail*st.bsize>200*1024*1024};
 function prune(){
  if(cleaned>now()-600000)return;cleaned=now();
  for(const [key,slot] of limits)if(slot.until<now())limits.delete(key);
  run('DELETE FROM sessions WHERE expires<?',now());run('DELETE FROM reviews WHERE expires<?',now());
  run('DELETE FROM buffers WHERE expires<?',now());
  run('DELETE FROM challenges WHERE issued<?',now()-900000);
  for(const {id} of all("SELECT id FROM teams WHERE order_id IS NULL AND expires<? LIMIT 25",now()))v.tx(()=>{
   run('DELETE FROM design_keys WHERE team=?',id);run('DELETE FROM versions WHERE team=?',id);
   run('DELETE FROM requests WHERE team=?',id);run('DELETE FROM restricted WHERE team=?',id);run('DELETE FROM teams WHERE id=?',id);
  });
 }
 function cycle(){
  if(!running)running=(async()=>{
   prune();await svc.drain();await mail.drain();
  })().catch(()=>console.error('Nameplate background check needs attention')).finally(()=>{running=null});
  return running;
 }
 const timer=local?null:setInterval(cycle,30000).unref();
 const wake=()=>{if(!local)setImmediate(cycle)};
 const receive=(topic,event,id)=>{svc.pay.enqueue(topic,event,id);wake()};
 let checkingMail;
 async function status(){
  const r=await shop.health();
  if(!verified||now()-verified>3600000){
   checkingMail??=mail.verify().then(ok=>{if(ok)verified=now()}).finally(()=>{checkingMail=null});
   await checkingMail;
  }
  const ready=!!(receiver&&r.receiverOK&&verified&&room());
  return {ready,receiver:receiver&&r.receiverOK,email:!!verified,version:'teams-1',variants:r.variants};
 }
 const requireReady=async()=>{
  const r=await status();
  check(r.ready,'Team ordering is temporarily unavailable. Please call (619) 465-0055.',503);
  return r.variants;
 };
 // Browser-bound cookies, same-origin JSON and a separate verified operator session.
 async function handle(req,res,u){
  const get=req.method==='GET',p=u.pathname.slice(root.length),operator=p==='shop'||p.startsWith('operator/');
  const role=operator?'operator':'buyer';
  const prefix=local?'rdteam-':'__Host-rdteam-';
  const cookie=k=>req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(prefix+k+'='))?.slice(prefix.length+k.length+1);
  const set=(k,s,ttl)=>res.setHeader('Set-Cookie',prefix+k+'='+s+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+Math.floor(ttl/1000)+(local?'':'; Secure'));
  const frame=operator?"'none'":site+(local?'':' https://www.recognition-direct.com');
  const policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://cdn.shopify.com; frame-ancestors "+frame+"; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
  const send=(type,d,status=200)=>{
   res.writeHead(status,{'Content-Type':type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','Content-Security-Policy':policy});res.end(d);
  };
  const json=(d,status)=>send('application/json; charset=utf-8',JSON.stringify(d),status);
  const download=(name,type,d)=>{res.setHeader('Content-Disposition','attachment; filename="'+name+'"');send(type,d)};
  try{
   check(req.headers.host===new URL(base).host&&u.origin===base&&(get||req.method==='POST'&&req.headers.origin===base),'Open the nameplate page on Recognition Direct.',403);
   if(get&&p==='status')return json(await status());
   if(get&&['','shop','style.css','client.js','shop.js'].includes(p)){
    if((!p||p==='shop')&&!valid(cookie('client')))set('client',uid(),sessionLife*5);
    const f=!p?'index.html':p==='shop'?'shop.html':p;
    return send(mime[f.split('.').pop()],assets[f]);
   }
   check(valid(cookie('client')),'Reopen the nameplate designer with cookies enabled.',401);
   const client=v.mac('browser-id',cookie('client'));
   if(get&&p==='config')return json({catalog:{...catalog,variants:await requireReady()},defaults,site});
   check(!get,'This page is unavailable.',404);
   const action=p.split('/').at(-1),library=p.startsWith('library/');
   const s=auth.session(client,cookie(role),role);
   guard(client,action);
   const b=await body(req,['save','logo'].includes(action)?14*1024*1024:action==='cart'?2500000:131072);
   if(library||operator){
    if(action==='session')return json({session:s?.session||null});
    if(action==='code'){keys(b,['email']);return json(await auth.issue(client,b.email,role))}
    if(action==='verify'){
     keys(b,['challenge','code']);const r=auth.verify(client,b.challenge,b.code,role);set(role,r.raw,r.ttl);
     return json({session:r.session});
    }
   }
   if(operator||library||s||req.headers['x-badge-session']){
    check(s&&eq(s.session,req.headers['x-badge-session']),'Sign in again to see your saved designs.',401);
   }
   if((operator||library)&&action==='sign-out'){
    auth.logout(s);set(role,'',0);
    if(!operator)run('DELETE FROM buffers WHERE client=?',client);
    return json({});
   }
   if(operator){
    if(p==='operator/list')return json({jobs:svc.jobs(s)});
    if(p==='operator/files'){
     const data=await svc.shopFiles(s,b);
     return download('RD-Team-'+b.team.slice(0,8)+'-r'+b.rev+'.zip','application/zip',data);
    }
    check(false,'Unavailable.',404);
   }
   const c={client,session:s,art:key=>{
    if(key==null)return null;
    const r=valid(key)&&row('SELECT data FROM buffers WHERE id=? AND client=? AND expires>?',key,client,now());
    check(r,'Please reattach the logo to continue.',404);
    return v.open('logo:'+client+':'+key,r.data);
   }};
   if(library){
    if(action==='history')return json({groups:svc.library(c)});
    if(action==='review-past')return json(await svc.old(c,b));
    if(action==='confirm-past')return json(svc.consent(c,b));
    if(action==='save')check(room(),'Unable to save a new layout at this time.',503);
    return json(await auth.library(s,action,b));
   }
   if(p==='logo'){
    keys(b,['file','source']);
    check(typeof b.file==='string'&&typeof b.source==='string','Select a logo.');
    check(room(),'Please try again later.',503);
    const source=await prepareLogo(b),key=uid();
    run('DELETE FROM buffers WHERE expires<?',now());
    run('DELETE FROM buffers WHERE id IN (SELECT id FROM buffers WHERE client=? ORDER BY expires DESC LIMIT -1 OFFSET 2)',client);
    check(row('SELECT COUNT(*) n FROM buffers').n<48,'The logo workspace is busy. Please try again later.',429);
    run('INSERT INTO buffers VALUES(?,?,?,?)',key,client,now()+4*3600000,v.seal('logo:'+client+':'+key,source));
    return json({key,kind:source.kind,png:source.logo.png});
   }
   if(p==='view'){
    const art=logoFrom(c.art(b.logoKey)?.logo),scene=compose(layoutOptions(b.options),cleanRow(b.row),art);
    return json({svg:previewData(scene,art),fitted:scene.fitted,tiny:scene.tiny});
   }
   if(p==='cart'){
    const variants=await requireReady();
    check(variants.find(x=>x.title.toLowerCase()===b.options?.mount)?.available,'Choose an available mounting style.');
    const saved=await svc.save(c,b);
    if(saved.status==='IN_CART')saved.item=svc.line(c,saved);
    wake();return json(saved);
   }
   if(p==='edit')return json(svc.edit(c,b));
   if(p==='proof-open'){auth.required(s);return json(svc.currentSummary(c,b.team,b.rev,['PROOF','APPROVED']))}
   if(p==='proof-seen'){auth.required(s);return json(svc.proofPage(c,b))}
   if(p==='proof-pdf'){
    auth.required(s);const file=svc.pdf(c,b.team,b.rev);
    return download('RD-Team-proof-r'+b.rev+'.pdf','application/pdf',file);
   }
   if(p==='approve'){auth.required(s);const result=await svc.approve(c,b);wake();return json(result)}
   check(false,'Page unavailable.',404);
  }catch(e){
   const expected=Number.isInteger(e.status)&&e.status>=400&&e.status<=599;
   if(!expected)console.error('Nameplate request unavailable',e?.code==='SQLITE_ERROR'?'storage':'service');
   if(!res.headersSent)json({error:expected?e.message:'Please try again or call Recognition Direct at (619) 465-0055.'},expected?e.status:503);
  }
 }
 return {handle,receive,connected:()=>{receiver=true;wake()},...(local?{cycle,v,svc,status,close(){clearInterval(timer);v.close()}}:{})};
}
