const minute=60000;

// An order reference can select a signed-in shop page, never a download.
// No artwork data, customer addresses or production URLs go into the body.
export function proofSender(transport,from,operator,base,shopPath='/badge-reorders/shop'){
 if(!/^\/(?:badge-reorders|team-badges\/[a-z0-9-]{8,40})\/shop$/.test(shopPath))throw Error('Invalid staff path');
 return async(job,token,proof)=>{
  const {name,reference,quantity,pdf}=proof;
  const url=new URL(shopPath+'#'+job,base);
  if(!/^[a-f0-9-]{36}$/.test(job)||!/^[0-9a-f]{64}$/.test(token)||
     !/^[a-zA-Z0-9._-]{1,48}$/.test(name)||!/^[0-9A-F]{10}$/.test(reference)||
     !Number.isSafeInteger(quantity)||quantity<1||!Buffer.isBuffer(pdf)||pdf.toString('ascii',0,5)!=='%PDF-')
   throw Error('Invalid shop notice');
  const heading='Paid badge order #'+name+' · '+quantity+(quantity===1?' badge':' badges');
  const review='The attached PDF is for customer review. Send only the PDF to the customer. Keep this message and the shop link private.';
  const approval='Production files are locked. After the customer approves this exact proof and copy count, sign in, select “Download proof for customer review” and check the reference. Confirm their approval to download the trim, bleed and copy list.';
  const sent=await transport.sendMail({
   from:{name:'Recognition Direct',address:from},to:operator,envelope:{from,to:[operator]},
   messageId:'<badge-proof.'+token.slice(0,32)+'@'+url.hostname+'>',
   subject:'Recognition Direct | Paid badge order #'+name+' | Proof '+reference,
   text:[heading,'Proof '+reference,review,'Open secure shop files: '+url.href,approval].join('\n\n'),
   html:'<div style="font:16px/1.55 Arial,sans-serif;color:#102844;max-width:560px">'+
    '<strong>RECOGNITION DIRECT &nbsp; / &nbsp; SHOP ONLY</strong><h2>'+heading+'</h2><p>Proof <strong>'+reference+'</strong></p>'+
    '<p>'+review+'</p><p><a style="display:inline-block;background:#2448b1;color:#fff;padding:12px 18px;border-radius:6px" href="'+url.href+'">Open secure shop files</a></p>'+
    '<p>'+approval+'</p></div>',
   attachments:[{filename:'Badge-proof-'+reference+'.pdf',contentType:'application/pdf',content:pdf,contentDisposition:'attachment'}],
   disableFileAccess:true,disableUrlAccess:true
  });
  if(sent.accepted?.length!==1||sent.accepted[0].toLowerCase()!==operator||sent.rejected?.length)throw Error('Unconfirmed proof delivery');
 };
}

// A definite rejection can be retried. If the connection drops after DATA,
// reconcile with Sent mail before resending rather than guessing acceptance.
function beforeAcceptance(error){
 return (Number.isInteger(error?.responseCode)&&error.responseCode>=400&&error.responseCode<=599)||
  ['CONN','EHLO','HELO','STARTTLS','AUTH','MAIL FROM','RCPT TO'].includes(error?.command)||
  ['EAUTH','EDNS','EENVELOPE'].includes(error?.code);
}
async function readWithDeadline(read){
 let timer;
 try{return await Promise.race([read(),new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(Error('Payment read timeout')),25000);timer.unref();
 })])}finally{clearTimeout(timer)}
}

export function proofNotices({v,owner,read,deliver}){
 const {all,run,now,mac,log,row,tx}=v;
 run("CREATE TABLE IF NOT EXISTS badge_proof_mail(job TEXT PRIMARY KEY, payment TEXT UNIQUE, state TEXT NOT NULL, due INTEGER NOT NULL, errors INTEGER NOT NULL DEFAULT 0)");
 run('CREATE INDEX IF NOT EXISTS badge_proof_due ON badge_proof_mail(state,due)');
 if(row("SELECT 1 FROM badge_proof_mail WHERE state IN ('sending','check') LIMIT 1"))
  console.error('Badge proof mail needs a Sent mail check before retry.');
 let processing,closed=false;
 function later(id,interval,failed){
  run("UPDATE badge_proof_mail SET due=?,errors=CASE WHEN ? THEN errors+1 ELSE 0 END WHERE job=? AND state='waiting'",
   now()+interval,failed?1:0,id);
 }
 function retry(id,errors,stage){
  later(id,minute*Math.min(30,2**Math.min(errors,5)),true);
  if(!errors||errors%10===0){
   log('badge-notice-'+stage+'-retry',id);
   console.error('Badge proof '+stage+' failed. Retrying automatically.');
  }
 }
 async function processJob({id,created,errors}){
  let proof;
  try{proof=await readWithDeadline(()=>read(id))}
  catch{if(!closed)retry(id,errors,'verification');return}
  if(closed)return;
  if(!proof){
   const age=now()-created;
   later(id,age<60*minute?30000:age<1440*minute?2*minute:age<7*1440*minute?15*minute:60*minute,false);
   return;
  }
  const token=mac('badge-proof-mail',proof.order);
  // Persist the claim before SMTP. The order key also prevents a second
  // notice for the same payment after restarts or duplicate callbacks.
  const claim=run("UPDATE OR IGNORE badge_proof_mail SET state='sending',payment=? WHERE job=? AND state='waiting'",token,id);
  if(claim.changes!==1){
   run("UPDATE badge_proof_mail SET state='duplicate' WHERE job=? AND state='waiting' AND EXISTS (SELECT 1 FROM badge_proof_mail WHERE payment=? AND job<>?)",id,token,id);
   return;
  }
  try{await deliver(id,token,proof)}
  catch(e){
   if(beforeAcceptance(e)){
    run("UPDATE badge_proof_mail SET state='waiting' WHERE job=? AND state='sending'",id);
    retry(id,errors,'delivery');
   }else{
    run("UPDATE badge_proof_mail SET state='check' WHERE job=?",id);
    log('badge-notice-check',id);
    console.error('Badge proof delivery uncertain. Check Sent mail before retry.');
   }
   return;
  }
  tx(()=>{
   run("UPDATE badge_proof_mail SET state='sent',due=?,errors=0 WHERE job=?",now(),id);
   log('badge-notice-sent',id,1);
  });
  console.info('Paid badge portal proof accepted by shop mail.');
 }
 async function scan(){
  // Saved jobs include payments predating this release as well as drafts
  // completed during downtime. No customer/order search or client trigger.
  run("INSERT OR IGNORE INTO badge_proof_mail(job,state,due) SELECT id,'waiting',0 FROM badge_jobs WHERE state='saved' AND owner=?",owner);
  const due=all("SELECT b.id,b.created,m.errors FROM badge_proof_mail m JOIN badge_jobs b ON b.id=m.job WHERE b.owner=? AND b.state='saved' AND m.state='waiting' AND m.due<=? ORDER BY m.due,b.created LIMIT 8",owner,now());
  for(const job of due){if(closed)break;await processJob(job)}
 }
 function cycle(){
  if(closed)return;
  if(!processing)processing=scan().finally(()=>{processing=undefined});
  return processing;
 }
 return {cycle,close(){closed=true;return processing}};
}
