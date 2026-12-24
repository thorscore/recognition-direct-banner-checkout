// Isolated nameplate store on the checkout service’s persistent data volume.
import {DatabaseSync} from 'node:sqlite';
import {createCipheriv,createDecipheriv,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,existsSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {check,digest} from '../model.mjs';
export const uid=()=>randomBytes(32).toString('hex');
export const valid=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export const same=(a,b)=>digest(JSON.stringify(a))===digest(JSON.stringify(b));
export const namespace='rd-team-plates-v1';
export function storage(dataDir){
 const dir=join(dataDir,'team-plates'),keyDir=join(dataDir,'team-plates-keys');
 for(const path of [dir,keyDir]){
  mkdirSync(path,{recursive:true,mode:0o700});const st=lstatSync(path);
  if(!st.isDirectory()||st.isSymbolicLink()||process.getuid&&st.uid!==process.getuid())throw Error('Private data directory required');
 }
 const database=join(dir,'roster.sqlite'),keyPath=join(keyDir,'storage.key');
 if(resolve(dir)===resolve(keyDir))throw Error('Separate key storage required.');
 if(!existsSync(keyPath)&&!existsSync(database))writeFileSync(keyPath,randomBytes(32),{flag:'wx',mode:0o600});
 for(const f of [keyPath,database])if(existsSync(f)&&(!lstatSync(f).isFile()||lstatSync(f).isSymbolicLink()))throw Error('Invalid storage path.');
 return {database,key:readFileSync(keyPath)};
}
export function vault({database,key,now=Date.now}){
 if(!Buffer.isBuffer(key)||key.length!==32||!database)throw Error('Protected storage must be configured.');
 const db=new DatabaseSync(database);
 const mac=(area,value)=>createHmac('sha256',key).update(namespace+'\0'+area+'\0').update(value).digest('hex');
 const aes=Buffer.from(mac('key','data-v1'),'hex');
 const identity=email=>mac('email',email.trim().toLowerCase());
 const box=(aad,data)=>{
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',aes,iv);
  cipher.setAAD(Buffer.from(namespace+':'+aad));
  const content=Buffer.concat([cipher.update(data),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),content]);
 };
 const unbox=(aad,bytes)=>{
  const b=Buffer.from(bytes),d=createDecipheriv('aes-256-gcm',aes,b.subarray(0,12));
  d.setAAD(Buffer.from(namespace+':'+aad));d.setAuthTag(b.subarray(12,28));
  return Buffer.concat([d.update(b.subarray(28)),d.final()]);
 };
 const seal=(a,d)=>box(a,Buffer.from(JSON.stringify(d))),open=(a,b)=>JSON.parse(unbox(a,b).toString());
 db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA trusted_schema=OFF;');
 db.exec([
 'CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY,owner TEXT,client TEXT,issued INTEGER NOT NULL,attempts INTEGER DEFAULT 0,mac TEXT)',
 'CREATE INDEX IF NOT EXISTS recent ON challenges(owner,issued)',
 'CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,owner TEXT,client TEXT,expires INTEGER,role TEXT)',
 'CREATE TABLE IF NOT EXISTS layouts(id TEXT PRIMARY KEY,owner TEXT NOT NULL,request TEXT NOT NULL,fingerprint TEXT NOT NULL,data BLOB NOT NULL,created INTEGER NOT NULL,deleted INTEGER,UNIQUE(owner,request))',
 'CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY,client TEXT NOT NULL,owner TEXT,status TEXT,current INTEGER,updated INTEGER,order_id TEXT,slot TEXT,predecessor TEXT,expires INTEGER)',
 'CREATE INDEX IF NOT EXISTS history ON teams(owner,status,updated)',
 'CREATE TABLE IF NOT EXISTS versions(team TEXT NOT NULL REFERENCES teams(id),rev INTEGER NOT NULL,created INTEGER,recipe BLOB,proof BLOB,proof_digest TEXT,recipe_digest TEXT,PRIMARY KEY(team,rev))',
 'CREATE TABLE IF NOT EXISTS design_keys(team TEXT NOT NULL,rev INTEGER NOT NULL,design TEXT NOT NULL,PRIMARY KEY(team,rev),FOREIGN KEY(team,rev) REFERENCES versions(team,rev))',
 'CREATE INDEX IF NOT EXISTS equivalent_designs ON design_keys(design)',
 'CREATE TABLE IF NOT EXISTS requests(actor TEXT,op TEXT,request TEXT,fingerprint TEXT,team TEXT,rev INTEGER,result BLOB,PRIMARY KEY(actor,op,request))',
 'CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY,owner TEXT NOT NULL,status TEXT NOT NULL,facts BLOB NOT NULL)',
 'CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,topic TEXT NOT NULL,received INTEGER NOT NULL,attempts INTEGER DEFAULT 0,due INTEGER DEFAULT 0,done INTEGER)',
 'CREATE INDEX IF NOT EXISTS notices_pending ON notices(done,due)',
 'CREATE TABLE IF NOT EXISTS closed_orders(id TEXT PRIMARY KEY,status TEXT)',
 'CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY,attempts INTEGER DEFAULT 0,due INTEGER DEFAULT 0,sent INTEGER)',
 'CREATE TABLE IF NOT EXISTS buffers(id TEXT PRIMARY KEY,client TEXT,expires INTEGER,data BLOB)',
 'CREATE TABLE IF NOT EXISTS viewed(team TEXT,rev INTEGER,viewer TEXT,n INTEGER,PRIMARY KEY(team,rev,viewer,n))',
 'CREATE TABLE IF NOT EXISTS approvals(team TEXT,rev INTEGER,owner TEXT,proof_digest TEXT,at INTEGER,void INTEGER,PRIMARY KEY(team,rev))',
 'CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,team TEXT,rev INTEGER,kind TEXT,created INTEGER,status TEXT,UNIQUE(team,rev,kind))',
 'CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,owner TEXT,client TEXT,team TEXT,rev INTEGER,expires INTEGER,checked INTEGER,used INTEGER)',
 'CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY,at INTEGER,event TEXT,ref TEXT,rev INTEGER,actor TEXT)',
 'CREATE TABLE IF NOT EXISTS restricted(team TEXT PRIMARY KEY)'
 ].join(';\n'));
 const row=(sql,...args)=>db.prepare(sql).get(...args),all=(sql,...args)=>db.prepare(sql).all(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
 run("INSERT OR IGNORE INTO meta VALUES('confirm',?)",mac('check',namespace));
 if(!eq(row("SELECT v FROM meta WHERE k='confirm'").v,mac('check',namespace))){db.close();throw Error('Private database key mismatch.');}
 function tx(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const r=fn();if(r?.then)throw Error('Async transaction not allowed.');db.exec('COMMIT');return r}
  catch(e){db.exec('ROLLBACK');throw e}
 }
 const log=(event,ref='',rev=0,actor='system')=>run('INSERT INTO audit(at,event,ref,rev,actor) VALUES (?,?,?,?,?)',now(),event,ref,rev,actor);
 const deliver=(team,rev,kind)=>run("INSERT OR IGNORE INTO outbox VALUES(?,?,?,?,?,'HELD')",randomUUID(),team,rev,kind,now());
 const voidJobs=(id)=>{run("UPDATE outbox SET status='VOID' WHERE team=? AND status='HELD'",id);run('UPDATE approvals SET void=? WHERE team=? AND void IS NULL',now(),id);run('DELETE FROM reviews WHERE team=?',id)};
 function fingerprint(value){return mac('request',JSON.stringify(value))}
 function prior(actor,op,request,data){
  check(typeof request==='string'&&/^[a-zA-Z0-9_-]{15,84}$/.test(request),'Please refresh before submitting.');
  const r=row('SELECT * FROM requests WHERE actor=? AND op=? AND request=?',actor,op,request);
  if(!r)return null;
  check(eq(r.fingerprint,fingerprint(data)),'These details changed since you submitted. Review the latest version.',409);
  return open('request:'+actor+':'+op+':'+request,r.result);
 }
 function remember(actor,op,request,data,result){
  run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',actor,op,request,fingerprint(data),result.team||null,result.rev||null,seal('request:'+actor+':'+op+':'+request,result));return result;
 }
 function close(){db.close()}
 return {row,all,run,now,tx,mac,log,identity,box,unbox,open,seal,deliver,voidJobs,prior,remember,fingerprint,close};
}
