import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {STAFF_EMAIL} from './auth.mjs';
import {createLetterActivity} from './letter-activity.mjs';
import {configurePhotoOrders} from './index.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const token=i=>hash('demo-'+i);
const companies=Array.from({length:10},(_,i)=>({slot:i+1,company:'Sample Team '+(i+1),
  match:hash(token(i)),industry:i<5?'home_care':'dental'}));
const config=JSON.stringify(companies);
const visit=i=>({token:token(i),industry:companies[i].industry});
const base='https://example.test';

test('Every company gets its own count, with owner-only alerts, time, repeats and duplicate protection',async()=>{
  const db=new DatabaseSync(':memory:'),mail=[];
  let clock=Date.UTC(2027,0,6,1,30);
  const app=createLetterActivity({db,config,base,now:()=>clock,send:async m=>mail.push(m)});
  try{
    assert(!app.record({token:token(12),industry:'dental'}));
    assert(!app.record({...visit(0),industry:'dental'}));
    assert(!app.record(null));
    for(const [i] of companies.entries()){
      assert(app.record({...visit(i),company:'Untrusted',to:'outside@example.test'}));
      assert(!app.record(visit(i)));
      await app.wake();
      assert.equal(mail.length,i+1);
      const m=mail[i];
      assert.equal(m.to,STAFF_EMAIL);assert.match(m.subject,/First visit/);
      assert(m.text.includes(companies[i].company));assert(m.text.includes('Jan 5, 2027, 5:30 PM PST'));
      assert(!JSON.stringify(m).includes(token(i)));assert(!m.text.includes('Untrusted'));
    }
    clock+=299999;assert(!app.record(visit(1)));clock++;
    assert(app.record(visit(1)));await app.wake();
    assert.match(mail.at(-1).subject,/Return visit/);
    const records=app.report();
    assert.equal(records.length,10);assert.equal(records[1].visits,2);
    assert.equal(records[1].last-records[1].first,300000);
    assert(records.every(r=>r.pending===0&&!r.match));
  }finally{app.close();db.close();}
});

test('A failed owner notification survives restart and retries with the same message ID',async()=>{
  const db=new DatabaseSync(':memory:');
  let time=1000000,first,second;
  const options={db,config,base,now:()=>time,log:{warn(){},error(){}}};
  const app=createLetterActivity({...options,send:async m=>{first=m;throw Error('offline');}});
  app.record(visit(2));await app.wake();
  assert.equal(app.report()[2].pending,1);app.close();
  time+=61000;
  const other=createLetterActivity({...options,send:async m=>{second=m;}});
  try{
    await other.wake();
    assert.equal(second.messageId,first.messageId);
    assert.equal(other.report()[2].pending,0);
    assert.equal(other.report()[2].visits,1);
  }finally{other.close();db.close();}
});

test('Letter activity is staff-only. Staff visits, previews and invalid requests never trigger alerts',async()=>{
  let handler;const sent=[];
  const server=createServer((req,res)=>handler.handle(req,res,new URL(req.url,origin)));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port,root=origin+'/photo-id/api/';
  handler=await configurePhotoOrders({databasePath:':memory:',base:origin,testing:true,env:{RD_BADGE_LETTERS_NY2027:config},
    send:async m=>sent.push(m),shopify:{configured:false}});
  const post=(path,data,headers={})=>fetch(root+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
  const report=cookie=>fetch(root+'letter-activity',{headers:cookie?{cookie}:{}});
  const cookie=res=>res.headers.get('set-cookie').split(';')[0];
  try{
    assert.equal((await report()).status,401);
    const guest=cookie(await post('guest',{}));
    assert.equal((await report(guest)).status,403);
    assert.equal((await post('letter-open',visit(1),{Origin:base})).status,403);
    assert.equal((await post('letter-open',{x:'x'.repeat(256)})).status,413);
    for(const req of [await post('letter-open',visit(1),{'User-Agent':'PreviewBot'}),await post('letter-open',{company:'Other'})]){
      assert.equal(req.status,204);assert.equal(await req.text(),'');
    }
    assert.equal(sent.length,0);
    const {challenge}=await (await post('code',{email:STAFF_EMAIL})).json();
    const staff=cookie(await post('verify',{challenge,code:sent.pop().text.match(/\b\d{8}\b/)[0]}));
    await post('letter-open',visit(1),{cookie:staff});assert.equal(sent.length,0);
    const recorded=await post('letter-open',visit(8),{cookie:guest});
    assert.equal(recorded.status,204);assert.equal(await recorded.text(),'');
    assert.equal(sent.length,1);
    const res=await report(staff);
    assert.match(res.headers.get('cache-control'),/no-store/);
    const {letters}=await res.json();assert.equal(letters[8].visits,1);
    assert.equal(letters.filter(v=>v.visits===0).length,9);
    assert(!JSON.stringify(letters).includes(companies[8].match));
  }finally{server.close();handler.close();}
});
