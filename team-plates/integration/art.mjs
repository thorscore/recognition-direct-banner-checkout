import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {check,checkedLogo,logoFrom,digest,orderPlan,layoutOptions,cleanRows} from '../model.mjs';
import {proof,platePdf,filename} from '../files.mjs';
const {zipSync}=createRequire(new URL('../../server.mjs',import.meta.url))('fflate');
const worker=fileURLToPath(new URL('convert.mjs',import.meta.url));
let active=0;
export async function prepareLogo(value){
 if(!value)return null;
 const orig=checkedLogo(value,true);
 check(active<1,'The artwork converter is busy. Try again in a moment.',429);
 const ext=orig.file.split('.').pop().toLowerCase(),raw=Buffer.from(orig.source,'base64');
 active++;
 try{
  const result=await new Promise((resolve,reject)=>{
   const child=execFile(process.execPath,['--max-old-space-size=160',worker,ext],{windowsHide:true,timeout:28000,maxBuffer:15*1024*1024,env:{SystemRoot:process.env.SystemRoot||'',PATH:process.env.PATH||'',LANG:'en_US.UTF-8'}},(err,out)=>{
    if(err)return reject(err);try{resolve(JSON.parse(out))}catch(e){reject(e)}
   });
   child.stdin.once('error',reject);child.stdin.end(raw);
  });
  // Never use customer-provided preview bytes for approval, checkout, or the shop.
  const logo=checkedLogo({...orig,png:result.preview});
  return {logo,master:result.embedded||null,kind:result.kind};
 }catch{check(false,'Could not prepare this logo. Try a one-page PDF, outlined SVG or transparent PNG under 5 MB.')}
 finally{active--}
}
export function recipe(options,people,source){
 const rows=cleanRows(people);
 check(rows.reduce((n,r)=>n+r.name.length+r.title.length,0)<=30000,'Please split this large roster into smaller groups.',413);
 return {v:1,options:layoutOptions(options),people:rows,source:source||null};
}
export function planFrom(r,id,rev,created){
 const f=r.source,plan=orderPlan({options:r.options,rows:r.people,logo:f?.logo||null},id);
 if(f?.master)plan.art.printVector=Buffer.from(f.master,'base64');
 plan.revision=rev;plan.created=created;plan.kind=f?.kind||'type only';
 return plan;
}
export async function newVersion(v,r,id,rev){
 const created=v.now(),plan=planFrom(r,id,rev,created);
 const pdf=await proof(plan);check(pdf.length<=48*1024*1024,'Please split this very large proof into smaller groups.');
 if(plan.art){
  const first=await platePdf(plan,0);
  check((first.length+5000)*plan.people.length<100*1024*1024,'This logo creates a very large batch. Use a smaller logo or split the roster into smaller groups.',413);
 }
 const proofHash=digest(pdf),recipeHash=digest(JSON.stringify(r));
 const aad='version:'+id+':'+rev+':';
 return {id,rev,created,plan,proofHash,recipeHash,insert:()=>v.run('INSERT INTO versions VALUES(?,?,?,?,?,?,?)',id,rev,created,v.seal(aad+'recipe',r),v.box(aad+'proof',pdf),proofHash,recipeHash)};
}
export function version(v,id,rev,includeProof=false){
 const record=v.row('SELECT * FROM versions WHERE team=? AND rev=?',id,rev);
 check(record?.recipe&&record?.proof,'This artwork is unavailable. Ask the shop to locate the approved file or upload it again.',404);
 const aad='version:'+id+':'+rev+':',r=v.open(aad+'recipe',record.recipe);
 check(digest(JSON.stringify(r))===record.recipe_digest,'The layout needs shop review.',409);
 const out={r,plan:planFrom(r,id,rev,record.created),proofHash:record.proof_digest,recipeHash:record.recipe_digest};
 if(includeProof){
  out.pdf=v.unbox(aad+'proof',record.proof);
  check(digest(out.pdf)===out.proofHash,'This proof needs shop review.',409);
 }
 return out;
}
export function describe({plan:p,proofHash}){
 return {id:p.id,rev:p.revision,copies:p.copies,unit:p.unit,subtotal:p.subtotal,people:p.people,mount:p.layout.mount,kind:p.kind,
   line:p.line,proofHash,logo:p.art?.file||null,fit:p.sc.map(s=>({fitted:s.fitted,tiny:s.tiny}))};
}
export async function assemble(v,id,rev,receipt,approval){
 const {plan,proofHash,recipeHash}=version(v,id,rev,true);
 check(approval.proof_digest===proofHash&&digest(await proof(plan))===proofHash,'The approved artwork has changed. Prepare a new proof.',409);
 const entries={},m={mode:'Approved team nameplates',group:id,order:receipt.id,orderName:receipt.name,line:receipt.line,mount:plan.ctx.mountText,
  variant:plan.line.id,revision:rev,proofSHA256:proofHash,masterSHA256:recipeHash,approvedAt:approval.at,plates:plan.copies,
  sizeInches:[10,2],safeInches:[.88,.125,9.12,1.875],standoffs:plan.ctx.standoffs,holder:plan.ctx.holder,print:plan.ctx.printRecipe,
  source:plan.art?{name:plan.art.file,sha256:plan.art.sha256,type:plan.kind}:null,items:[]};
 let bytes=0;
 for(const [i,person] of plan.people.entries()){
  const name=filename(plan,i),file=await platePdf(plan,i);bytes+=file.length;
  check(bytes<=110*1024*1024,'Large batch requires split production files.',413);
  entries[name]=file;m.items.push({row:i+1,...person,file:name,sha256:digest(file)});
 }
 if(plan.art)entries['original/unaltered-logo.'+plan.art.file.split('.').pop().toLowerCase()]=plan.art.raw;
 entries['packing-list.json']=Buffer.from(JSON.stringify(m,null,2));
 entries['READ-ME.txt']=Buffer.from(['Verify this order, revision and quantity against the shop dashboard before printing.',plan.ctx.mountText,
  'Rev '+rev+'. Use the copy count in packing-list.json for each numbered PDF. Do not print the original logo separately.',
  '10 x 2 inches, 100% actual size, lettering outlined. Front-readable. Mirror once at the RIP.',
  'Reverse-print on 1/4 inch clear acrylic. White behind artwork only. Keep all other areas transparent.',
  'Proof SHA-256 '+proofHash].join('\r\n'));
 return Buffer.from(zipSync(entries,{level:0}));
}
