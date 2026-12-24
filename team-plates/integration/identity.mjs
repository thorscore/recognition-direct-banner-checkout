import {randomInt} from 'node:crypto';
import {check,keys} from '../model.mjs';
import {uid,valid,eq} from './vault.mjs';
import {validateTeam} from '../storage.mjs';
// Same badge API, 8-digit single use, 10 minutes, five attempts, one resend per minute.
// Separate encrypted account store, browser binding, newest challenge only, distinct operator role.
export const minute=60000, age=10*minute, sessionLife=7*86400000;
export function address(s){
 check(typeof s==='string'&&s.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_~|-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(s.trim()),'Check the email address.');
 return s.trim().toLowerCase();
}
export function identity(v,{sendCode,prepareLogo,operatorEmail}){
 const {run,row,all,tx,now,mac,identity:ownerOf,open,seal,log}=v;
 function session(client,raw,role='buyer'){
  if(!valid(raw))return null;
  const s=row('SELECT * FROM sessions WHERE id=? AND expires>? AND client=? AND role=?',mac('cookie',raw),now(),client,role);
  return s?{...s,session:mac('browser',s.id)}:null;
 }
 function required(actor,role='buyer'){
  const s=actor?.id&&row('SELECT * FROM sessions WHERE id=? AND expires>? AND client=? AND role=?',actor.id,now(),actor.client,role);
  check(s&&s.owner===actor.owner&&eq(actor.session,mac('browser',s.id)),'Sign in again to see your saved designs.',401);return s;
 }
 async function issue(client,email,role='buyer'){
  const recipient=address(email),owner=ownerOf(recipient),code=String(randomInt(100000000)).padStart(8,'0'),id=uid(),issued=now();
  if(role==='operator')check(eq(owner,ownerOf(operatorEmail)),'Use the shop email address.',403);
  tx(()=>{
   run('DELETE FROM challenges WHERE issued<=?',issued-15*minute);
   const r=row('SELECT COUNT(*) n, MAX(issued) latest FROM challenges WHERE owner=? OR client=?',owner,client);
   check(r.n<3&&(r.latest===null||issued-r.latest>=minute)&&row('SELECT COUNT(*) n FROM challenges').n<40,'Please wait a minute before requesting another code. After three requests wait 15 minutes.',429);
   run('UPDATE challenges SET mac=NULL WHERE owner=? OR client=?',owner,client);
   run('INSERT INTO challenges(id,owner,client,issued) VALUES(?,?,?,?)',id,owner,client,issued);
  });
  try{await sendCode(recipient,code,role)}catch{check(false,'The code could not be delivered. Wait one minute and request a new one.',503)}
  const ok=run('UPDATE challenges SET mac=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM challenges WHERE (owner=? OR client=?) AND issued>?)',mac('code:'+role,id+':'+code),id,owner,client,issued);
  check(ok.changes===1,'Use your newest code.',409);
  return {challenge:id,expires:issued+age,resendAt:issued+minute};
 }
 function create(client,owner,role){
  const raw=uid(),id=mac('cookie',raw),ttl=role==='operator'?30*minute:sessionLife;
  run('DELETE FROM sessions WHERE expires<=? OR (client=? AND role=?)',now(),client,role);
  run('INSERT INTO sessions VALUES(?,?,?,?,?)',id,owner,client,now()+ttl,role);return {raw,session:mac('browser',id),ttl};
 }
 function verify(client,challenge,code,role='buyer'){
  const result=tx(()=>{
   const r=valid(challenge)&&row('SELECT * FROM challenges WHERE id=? AND client=?',challenge,client);
   if(!r?.mac||r.issued+age<=now()||r.attempts>=5)return null;
   if(typeof code!=='string'||!/^\d{8}$/.test(code)||!eq(r.mac,mac('code:'+role,challenge+':'+code))){
    run('UPDATE challenges SET attempts=attempts+1 WHERE id=?',challenge);return null;
   }
   run('UPDATE challenges SET mac=NULL WHERE owner=?',r.owner);
   log('account-verified',r.owner);
   if(role==='operator')check(eq(r.owner,ownerOf(operatorEmail)),'Invalid access.',403);
   return create(client,r.owner,role);
  });
  check(result,'That code is invalid, expired or already used. Request a new code and use the newest one.',401);return result;
 }
 function logout(s){required(s,s.role);run('DELETE FROM sessions WHERE id=?',s.id);run('DELETE FROM reviews WHERE client=? AND owner=?',s.client,s.owner)}
 const read=(s,r)=>open('layout:'+s.owner+':'+r.id,r.data);
 async function library(s,action,data){
  required(s);
  if(action==='save'){
   const {requestKey,design}=validateTeam(data);
   if(design.logo)design.logo=(await prepareLogo(design.logo)).logo;
   required(s);
   return tx(()=>{
    const old=row('SELECT * FROM layouts WHERE owner=? AND request=?',s.owner,requestKey);
    const fp=v.fingerprint(design);
    if(old){check(old.fingerprint===fp&&!old.deleted,'This save has changed. Use a new request.',409);return {id:old.id}}
    const id=uid(),blob=seal('layout:'+s.owner+':'+id,design);
    const usage=row('SELECT COUNT(*) n, COALESCE(SUM(length(data)),0) bytes FROM layouts WHERE owner=? AND deleted IS NULL',s.owner);
    check(usage.n<30&&usage.bytes+blob.length<=128*1024*1024,'Remove an unused layout and try again.',507);
    run('INSERT INTO layouts VALUES(?,?,?,?,?,?,NULL)',id,s.owner,requestKey,fp,blob,now());
    log('saved-layout',id,0,s.owner);return {id};
   });
  }
  if(action==='list'){
   keys(data,[]);
   return {designs:all('SELECT id,data FROM layouts WHERE owner=? AND deleted IS NULL ORDER BY created DESC',s.owner).map(r=>({id:r.id,label:read(s,r).label}))};
  }
  keys(data,['id']);
  const r=valid(data.id)&&row('SELECT * FROM layouts WHERE owner=? AND id=? AND deleted IS NULL',s.owner,data.id);
  check(r,'That layout is unavailable.',404);
  if(action==='open')return read(s,r);
  check(action==='remove','Unknown action.',404);
  run("UPDATE layouts SET data=x'', deleted=? WHERE id=? AND owner=?",now(),r.id,s.owner);log('deleted-layout',r.id,0,s.owner);return {};
 }
 return {session,required,issue,verify,logout,library};
}
