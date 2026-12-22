import {createHash,randomUUID} from 'node:crypto';
import {STAFF_EMAIL} from './auth.mjs';

const pacific=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',
  month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
const windowMs=5*60_000;
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

function roster(config){
  const rows=JSON.parse(config);
  if(!Array.isArray(rows)||rows.length!==10||
     rows.some((v,i)=>v.slot!==i+1||!hex(v.match)||!['dental','home_care'].includes(v.industry)||
       typeof v.company!=='string'||!/^[^\x00-\x1f\x7f]{1,120}$/.test(v.company))||
     new Set(rows.map(r=>r.match)).size!==rows.length||new Set(rows.map(r=>r.company)).size!==rows.length)
    throw Error('Invalid letter configuration');
  return rows;
}

// No client-supplied email, company, timestamp, or visit count. Store only
// the numbered letter, time and delivery state. Never store visitor identities.
export function createLetterActivity({db,config,send,now=Date.now,base,log=console}){
  const companies=roster(config);
  db.exec('CREATE TABLE IF NOT EXISTS badge_letters_2027 (id TEXT PRIMARY KEY,slot INTEGER NOT NULL,opened INTEGER NOT NULL,sent INTEGER,attempts INTEGER NOT NULL DEFAULT 0,due INTEGER NOT NULL);'+
    'CREATE INDEX IF NOT EXISTS badge_letter_slot ON badge_letters_2027(slot,opened);'+
    'CREATE INDEX IF NOT EXISTS badge_letter_due ON badge_letters_2027(due) WHERE sent IS NULL;');
  const add=db.prepare('INSERT INTO badge_letters_2027(id,slot,opened,due) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM badge_letters_2027 WHERE slot=? AND opened>?)');
  const totals=db.prepare('SELECT slot, count(*) AS visits,min(opened) AS first,max(opened) AS last,count(*)-count(sent) AS pending FROM badge_letters_2027 GROUP BY slot');
  const next=db.prepare('SELECT id,slot,opened,attempts FROM badge_letters_2027 WHERE sent IS NULL AND due<=? ORDER BY opened LIMIT 1');
  const delay=db.prepare('UPDATE badge_letters_2027 SET attempts=attempts+1,due=? WHERE id=?');
  const delivered=db.prepare('UPDATE badge_letters_2027 SET sent=? WHERE id=?');
  let running,closed=false;
  function report(){
    const map=new Map(totals.all().map(v=>[v.slot,v]));
    return companies.map(({slot,company,industry})=>({slot,company,industry,visits:0,first:null,last:null,pending:0,...map.get(slot)}));
  }
  function message(row){
    const all=report(),item=all[row.slot-1],reached=all.filter(v=>v.visits).length;
    const badge=item.industry==='home_care'?'Photo ID badges':'Magnetic name badges';
    const kind=item.first===row.opened?'First visit':'Return visit';
    return {to:STAFF_EMAIL,subject:kind+' | '+item.company+' badge portal',
      messageId:'<rd-letter-'+row.id+'@recognition-direct.com>',
      text:['Someone opened the badge portal from the letter for '+item.company+' on '+pacific.format(row.opened)+'.',
        badge+' • Letter '+item.slot+' of 10 • New Year, New Badges',
        '','This link has '+item.visits+(item.visits===1?' recorded visit.':' recorded visits.'),
        'Visitors have opened '+reached+' of 10 company links.',
        '', 'View all ten letters and visit times',base+'/photo-id/letter-activity',
        '', 'A QR scan, PDF click or forwarded link can open the portal. This identifies the letter only. A visit does not confirm an order.'].join('\n')};
  }
  async function drain(){
    while(!closed){
      const row=next.get(now());if(!row)return;
      // Retry pending alerts after restarts and transient SMTP failures.
      const retry=Math.min(3600000,60000*2**Math.min(6,row.attempts));
      delay.run(now()+retry,row.id);
      try{await send(message(row));}
      catch{log.warn('Badge letter email pending. Delivery will retry.');continue;}
      if(!closed)delivered.run(now(),row.id);
    }
  }
  function wake(){
    if(!running&&!closed)running=Promise.resolve().then(drain).catch(()=>log.error('Letter delivery queue unavailable.')).finally(()=>{running=null;});
    return running;
  }
  const timer=setInterval(wake,30000);timer.unref();
  void wake();
  return {report,wake,close(){closed=true;clearInterval(timer);},
    record(data){
      if(closed||!hex(data?.token))return false;
      const digest=createHash('sha256').update(data.token).digest('hex');
      const row=companies.find(c=>c.match===digest&&c.industry===data.industry);
      if(!row)return false;
      const time=now();
      if(!add.run(randomUUID(),row.slot,time,time,row.slot,time-windowMs).changes)return false;
      void wake();return true;
    }};
}

export function startLetters(options){
  if(!options.config)return null;
  try{
    const activity=createLetterActivity(options);
    console.info('Badge letter activity ready for 10 links.');
    if(options.transport)void options.transport.verify()
      .then(()=>console.info('Badge letter email connection verified.'))
      .catch(()=>console.warn('Badge letter email connection needs attention.'));
    else if(!options.testing)console.warn('Badge letter email setup missing.');
    return activity;
  }catch{
    console.error('Badge letter activity unavailable. Check configuration and storage.');
    return null;
  }
}
