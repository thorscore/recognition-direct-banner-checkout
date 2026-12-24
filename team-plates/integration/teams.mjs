import {randomUUID} from 'node:crypto';
import {check,keys,compose,logoFrom,previewData,digest,variant} from '../model.mjs';
import {eq,uid,valid} from './vault.mjs';
import {recipe,describe,version,newVersion,assemble} from './art.mjs';
import {payments} from './payments.mjs';
import {bind} from './shop.mjs';
const hour=3600000;
const need=(ok,s='That version has changed. Open the latest proof.',status=409)=>check(ok,s,status);
const allowed=(ok)=>need(ok,'This design is unavailable. Verify the purchase email or contact the shop.',404);
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const isDuplicate=rows=>new Set(rows.map(r=>normalize(r.name)+'\n'+normalize(r.title))).size<rows.length;
export function teams(v,identity,shop){
 const {run,row,all,tx,now,log,deliver,voidJobs,prior,remember}=v;
 const pay=payments(v,shop);
 const one=id=>typeof id==='string'&&row('SELECT * FROM teams WHERE id=?',id);
 const signed=c=>identity.required(c.session);
 const owner=c=>c.session?signed(c).owner:v.mac('guest',c.client);
 // Re-rendering an upload, changing a file name or moving a row can alter PDF
 // metadata. Match the actual personalization separately from the audit hash.
 function matchKey(account,r){
  const people=r.people.map(x=>JSON.stringify([normalize(x.name),normalize(x.title),x.copies])).sort();
  const layout=Object.entries(r.options).map(([k,val])=>[k,String(val).toLowerCase()]).sort(([k],[j])=>k.localeCompare(j));
  return v.mac('previous-design',JSON.stringify([account,layout,people,r.source?digest(r.source.logo.source):null]));
 }
 function access(c,id){
  const t=one(id);allowed(t);
  const guestDraft=!t.order_id&&t.client===c.client&&t.owner===v.mac('guest',c.client)&&!row('SELECT 1 FROM restricted WHERE team=?',t.id);
  allowed(guestDraft||(c.session&&t.owner===signed(c).owner));
  return t;
 }
 function payment(t){return pay.matched(t)}
 const fresh=t=>need(t.expires>now(),'This cart expired. Start a new group.');
 function exact(c,id,rev,states){
  const t=access(c,id);need(t.current===rev&&states.includes(t.status));
  if(t.order_id)payment(t);else fresh(t);return t;
 }
 function currentSummary(c,id,rev,states=['IN_CART','PROOF','APPROVED']){
  const t=exact(c,id,rev,states);return {...describe(version(v,id,rev)),status:t.status};
 }
 function library(c){
  const account=signed(c);
  return all("SELECT id,current,status,updated FROM teams WHERE owner=? AND order_id IS NOT NULL AND status IN ('PROOF','APPROVED') ORDER BY updated DESC LIMIT 100",account.owner).map(t=>{
   const data=row('SELECT recipe,proof IS NOT NULL AS has_proof FROM versions WHERE team=? AND rev=?',t.id,t.current);
   if(!data?.recipe||!data.has_proof)return {...t,missing:true};
   const r=v.open('version:'+t.id+':'+t.current+':recipe',data.recipe);
   return {...t,order:payment(one(t.id)).name,mount:r.options.mount,count:r.people.length,copies:r.people.reduce((n,p)=>n+p.copies,0)};
  });
 }
 async function old(c,body){
  keys(body,['team','rev']);signed(c);
  let t=exact(c,body.team,body.rev,['APPROVED']);
  // Surface an actionable message before the original-order check. An absent
  // archive must never look like a payment problem or fall back to a preview.
  version(v,t.id,t.current,true);
  await pay.current(t.order_id);signed(c);t=exact(c,t.id,t.current,['APPROVED']);
  const data=version(v,t.id,t.current,true);
  const proof=row('SELECT * FROM approvals WHERE team=? AND rev=? AND void IS NULL',t.id,t.current);
  need(proof?.proof_digest===data.proofHash);
  const id=uid();
  run('INSERT INTO reviews VALUES(?,?,?,?,?,?,0,0)',id,t.owner,c.client,t.id,t.current,now()+20*60000);
  log('prior-roster-presented',t.id,t.current,t.owner);
  return {id,...describe(data),team:t.id,proofHash:data.proofHash,token:id,price:variant(data.r.options.mount).price};
 }
 function priorRoster(c,token){
  const acct=signed(c);
  const ticket=valid(token)&&row('SELECT * FROM reviews WHERE id=? AND owner=? AND client=? AND used=0 AND expires>?',token,acct.owner,c.client,now());allowed(ticket);
  const t=exact(c,ticket.team,ticket.rev,['APPROVED']);
  const data=version(v,t.id,t.current,true);
  need(row('SELECT proof_digest FROM approvals WHERE team=? AND rev=? AND void IS NULL',t.id,t.current)?.proof_digest===data.proofHash);
  return {ticket,t,data};
 }
 function consent(c,b){
  keys(b,['token','proofHash','confirm','copies']);
  const {ticket,t,data}=priorRoster(c,b.token);
  need(b.confirm===true&&data.proofHash===b.proofHash&&data.plan.copies===b.copies,'Review all previous names, titles and copies first.');
  run('UPDATE reviews SET checked=1 WHERE id=?',ticket.id);
  log('prior-roster-confirmed',t.id,t.current,t.owner);
  return {options:data.r.options,people:data.r.people,logo:data.r.source?.logo??null,token:ticket.id,source:t.id};
 }
 function options(c,b){
  keys(b,['team','rev','request','options','rows','logoKey','repeat','confirmsDuplicates']);
  check(Array.isArray(b.rows)&&b.rows.length>0&&b.rows.length<=1000,'Use 1 to 1,000 names per review group. Split larger lists into additional groups.');
  const r=recipe(b.options,b.rows,c.art(b.logoKey));
  check(!isDuplicate(r.people)||b.confirmsDuplicates===true,'Two rows have the same name and title. Review the copies before continuing.',409);
  return r;
 }
 async function save(c,b){
  const r=options(c,b),account=owner(c);
  const design=matchKey(account,r);
  const request={team:b.team||null,rev:b.rev||null,options:r.options,people:r.people,design,repeat:b.repeat||null},op='roster',id=b.team||randomUUID();
  function active(){
   const a=prior(c.client,op,b.request,request);
   if(a)return currentSummary(c,a.team,a.rev);
   if(b.team)exact(c,id,b.rev,['IN_CART','PROOF','APPROVED']);
  }
  const before=active();if(before)return before;
  const prev=b.team?access(c,id):null,paid=!!prev?.order_id;
  // Once attached, a cart revision is immutable. Replacements receive their own signed group.
  need(!prev||paid,'Open the cart to revise an unpaid set.');
  if(paid)await pay.current(prev.order_id,true);
  const editable=()=>need(!paid||!row("SELECT 1 FROM audit WHERE ref=? AND rev=? AND event='shop-files-downloaded'",id,prev.current),'The shop already has this file. Please call before making further changes.');
  editable();
  if(b.repeat){
   const p=priorRoster(c,b.repeat);need(p.ticket.checked===1&&!b.team,'Review this past roster before using it.');await pay.current(p.t.order_id);
  }
  const built=await newVersion(v,r,id,prev?prev.current+1:1);
  if(paid){
   const orig=version(v,id,payment(prev).originalRev).plan;
   need(orig.copies===built.plan.copies&&orig.unit===built.plan.unit&&orig.layout.mount===r.options.mount,'Paid quantity and mounting style cannot be changed in a proof correction.');
  }
  return tx(()=>{
   const retry=active();if(retry)return retry;
   need(account===owner(c));
   let parent=null;
   if(b.repeat){
    const p=priorRoster(c,b.repeat);need(p.ticket.checked===1);parent=p.ticket.team;
    run('UPDATE reviews SET used=1 WHERE id=?',b.repeat);
   }
   if(!paid){
    const reviewed=parent||prev?.predecessor;
    const matches=all("SELECT t.id FROM teams t JOIN design_keys r ON r.team=t.id AND t.current=r.rev WHERE t.owner=? AND t.status='APPROVED' AND r.design=?",account,design);
    need(!matches.length||matches.some(x=>x.id===reviewed),'This matches a past order. Open Saved layouts and review the previous roster before repeating.');
   }
   const dupe=row("SELECT t.id,t.current FROM teams t JOIN design_keys r ON r.team=t.id AND t.current=r.rev WHERE t.client=? AND t.owner=? AND t.status='IN_CART' AND t.expires>? AND r.design=? AND t.id<>?",c.client,account,now(),design,id);
   if(!prev&&dupe&&(c.session||!row('SELECT 1 FROM restricted WHERE team=?',dupe.id))){
    remember(c.client,op,b.request,request,{team:dupe.id,rev:dupe.current});
    return currentSummary(c,dupe.id,dupe.current);
   }
   const status=paid?'PROOF':'IN_CART';
   if(prev){
    editable();voidJobs(id);
    run('UPDATE teams SET current=?,status=?,updated=?,expires=? WHERE id=?',built.rev,status,now(),now()+24*hour,id);
   }else run('INSERT INTO teams VALUES(?,?,?,?,?,?,NULL,?,?,?)',id,c.client,account,status,1,now(),randomUUID(),parent,now()+90*24*hour);
   if(c.session)run('INSERT OR IGNORE INTO restricted VALUES(?)',id);
   built.insert();
   run('INSERT INTO design_keys VALUES(?,?,?)',id,built.rev,design);
   if(paid)deliver(id,built.rev,'CUSTOMER_PROOF');
   log(paid?'corrected-proof':prev?'edited-cart':parent?'repeat-cart':'new-cart',id,built.rev,account);
   remember(c.client,op,b.request,request,{team:id,rev:built.rev});
   return {...describe(built),status};
  });
 }
 function edit(c,b){
  keys(b,['team','rev']);const t=exact(c,b.team,b.rev,['IN_CART','PROOF','APPROVED']);
  const {r}=version(v,t.id,t.current);return {options:r.options,people:r.people,logo:r.source?.logo??null,paid:!!t.order_id,team:t.id,rev:t.current};
 }
 function line(c,b){
  const t=exact(c,b.id,b.rev,['IN_CART']);allowed(t.client===c.client);
  const {plan,proofHash,recipeHash}=version(v,t.id,t.current,true);
  return bind(v,plan,proofHash,recipeHash,t.slot);
 }
 function proofPage(c,b){
  keys(b,['team','rev','proofHash','index']);
  const t=exact(c,b.team,b.rev,['PROOF','APPROVED']);
  const data=row('SELECT recipe,recipe_digest,proof_digest FROM versions WHERE team=? AND rev=? AND proof IS NOT NULL',t.id,t.current);
  need(data?.recipe&&data.proof_digest===b.proofHash);
  const r=v.open('version:'+t.id+':'+t.current+':recipe',data.recipe);
  need(digest(JSON.stringify(r))===data.recipe_digest&&Number.isInteger(b.index)&&b.index>=0&&b.index<r.people.length);
  const art=logoFrom(r.source?.logo||null);
  const svg=previewData(compose(r.options,r.people[b.index],art),art);
  run('INSERT OR IGNORE INTO viewed VALUES(?,?,?,?)',t.id,t.current,c.client,b.index);
  return {index:b.index,svg};
 }
 async function approve(c,b){
  keys(b,['team','rev','proofHash','request','confirm']);
  const t=exact(c,b.team,b.rev,['PROOF','APPROVED']);
  await pay.current(t.order_id,true);
  return tx(()=>{
   const latest=exact(c,b.team,b.rev,['PROOF','APPROVED']);
   const data=version(v,t.id,t.current,true);
   need(data.proofHash===b.proofHash&&b.confirm===true);
   const done=prior(c.client,'approve',b.request,b);if(done)return done;
   const seen=row('SELECT COUNT(*) n FROM viewed WHERE team=? AND rev=? AND viewer=?',t.id,t.current,c.client);
   need(seen.n===data.plan.people.length,'Open every plate in this proof first.');
   if(latest.status!=='APPROVED'){
    run('INSERT INTO approvals VALUES(?,?,?,?,?,NULL)',t.id,t.current,t.owner,b.proofHash,now());
    run("UPDATE teams SET status='APPROVED',updated=? WHERE id=?",now(),t.id);
    run("UPDATE outbox SET status='REVIEWED' WHERE team=? AND rev=? AND kind='CUSTOMER_PROOF'",t.id,t.current);
    deliver(t.id,t.current,'SHOP_REVIEW');
    log('proof-approved',t.id,t.current,t.owner);
   }
   return remember(c.client,'approve',b.request,b,{team:t.id,rev:t.current,approved:true,files:data.plan.people.length,submitted:false});
  });
 }
 function pdf(c,id,rev){
  const t=exact(c,id,rev,['PROOF','APPROVED']);return version(v,t.id,t.current,true).pdf;
 }
 function jobs(session){
  identity.required(session,'operator');
  return all("SELECT t.id,t.current,t.updated FROM teams t JOIN outbox q ON q.team=t.id AND q.rev=t.current JOIN receipts o ON t.order_id=o.id WHERE t.status='APPROVED' AND o.status='PAID' AND q.kind='SHOP_REVIEW' AND q.status='HELD' ORDER BY t.updated DESC LIMIT 100").map(t=>{
   if(!row('SELECT 1 FROM versions WHERE team=? AND rev=? AND recipe IS NOT NULL AND proof IS NOT NULL',t.id,t.current))return {team:t.id,rev:t.current,missing:true};
   const p=version(v,t.id,t.current);
   return {team:t.id,rev:t.current,order:payment(one(t.id)).name,updated:t.updated,count:p.plan.people.length,copies:p.plan.copies,mount:p.plan.layout.mount,
    proofHash:p.proofHash,art:p.plan.kind,line:payment(one(t.id)).line};
  });
 }
 async function shopFiles(session,b){
  keys(b,['team','rev','proofHash']);
  const gate=()=>{
   identity.required(session,'operator');
   const t=one(b.team);need(t&&t.status==='APPROVED'&&t.current===b.rev);
   const paid=payment(t);
   const approval=row('SELECT * FROM approvals WHERE team=? AND rev=? AND void IS NULL',t.id,t.current);
   need(approval&&approval.owner===t.owner&&approval.proof_digest===b.proofHash);
   const job=row("SELECT id FROM outbox WHERE team=? AND rev=? AND kind='SHOP_REVIEW' AND status='HELD'",t.id,t.current);need(job);
   return {t,paid,approval};
  };
  const {t,paid,approval}=gate();
  const source=version(v,t.id,t.current,true);
  need(source.proofHash===approval.proof_digest,'Locate the approved artwork before downloading.');
  await pay.current(paid.id,true);gate();
  const data=await assemble(v,t.id,t.current,paid,approval);
  await pay.current(paid.id,true);
  return tx(()=>{
   gate();log('shop-files-downloaded',t.id,t.current,session.owner);
   return data;
  });
 }
 return {pay,drain:()=>pay.drain(matchKey),save,line,edit,proofPage,pdf,approve,currentSummary,library,old,consent,shopFiles,jobs};
}
