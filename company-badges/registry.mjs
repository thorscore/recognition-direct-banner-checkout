import {join} from 'node:path';
import {storage,vault,valid,eq} from '../team-plates/integration/vault.mjs';
import {configureTeamBadges} from './index.mjs';
import {digest,program} from './product.mjs';
import {programs} from './manifest.mjs';

const production='https://checkout.recognition-direct.com';
const missing=res=>{res.writeHead(404);res.end()};

// Only a pinned, salted release can be provisioned. Nothing in the public
// manifest opens an order session or gives access to a customer record.
function fromBytes(bytes,scope,spec){
 if(bytes.length!==spec.size||!eq(digest(bytes),spec.hash))throw Error('Unexpected portal package');
 const data=JSON.parse(bytes.toString('utf8'));
 if(scope!==data.scope||!data.license||!valid(data.bundle?.nonce)||!valid(data.bundle?.access))
  throw Error('Invalid portal');
 return {source:Buffer.from(JSON.stringify(data.bundle)),font:Buffer.from(data.font,'base64')};
}
function load(dataDir,scope,spec,input){
 const v=vault(storage(join(dataDir,'team-badges',scope)));
 try{
  v.run('CREATE TABLE IF NOT EXISTS team_program (id INTEGER PRIMARY KEY CHECK(id=1), locked BLOB NOT NULL)');
  const key='team-package:'+scope;
  return v.tx(()=>{
   if(input){
    const {source,font}=fromBytes(input,scope,spec);
    const p=program(JSON.parse(source),font);
    p.inspectRoster([{name:'Sample',title:'Example',copies:1}]);
    v.run('INSERT INTO team_program(id,locked) VALUES (1,?)',v.box(key,input));
    v.log('team-program-installed');
   }
   const stored=v.row('SELECT locked FROM team_program WHERE id=1');
   return stored?fromBytes(v.unbox(key,stored.locked),scope,spec):null;
  });
 }finally{v.close()}
}

export async function configuredPrograms({base,dataDir,graphql,enabled,local}){
 if(local?!/^http:\/\/127\.0\.0\.1:\d+$/.test(base):base!==production)throw Error('Incorrect origin');
 const host=new URL(base).host;
 const catalog=local?.catalog??programs;
 const names=enabled==null?Object.keys(catalog):enabled.split(',').map(s=>s.trim()).filter(Boolean);
 const entries=new Map();
 const start=(scope,bundle)=>configureTeamBadges({base,scope,dataDir,graphql,local,...bundle});
 for(const scope of new Set(names)){
  if(!/^[a-z0-9-]{8,40}$/.test(scope)||!Object.hasOwn(catalog,scope))continue;
  const spec=catalog[scope];
  if(!valid(spec.install)||!valid(spec.hash)||!Number.isSafeInteger(spec.size)||spec.size<1||spec.size>1600000)continue;
  try{
   const saved=load(dataDir,scope,spec);
   const service=saved?await start(scope,saved):null;
   entries.set(scope,{service,spec,installing:false});
  }catch{console.error('Team badge installation unavailable. Check storage and the release manifest.')}
 }
 async function handle(req,res,url){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  const scope=url.pathname.split('/')[2],entry=entries.get(scope);
  const root='/team-badges/'+scope+'/';
  if(req.headers.host!==host||url.origin!==base||url.search||!entry||!url.pathname.startsWith(root))return missing(res);
  const status=()=>{
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
   res.end(JSON.stringify({version:'team-1',installed:!!entry.service,ready:entry.service?.ready()??false}));
  };
  if(url.pathname===root+'ready'&&req.method==='GET')return status();
  if(entry.service)return entry.service.handle(req,res,url);
  const {spec}=entry,token=req.headers['x-rd-provision'];
  if(req.method!=='POST'||url.pathname!==root+'setup'||entry.installing||
     req.headers['content-type']!=='application/octet-stream'||req.headers['content-length']!==String(spec.size)||
     req.headers.origin||req.headers['sec-fetch-site']||!valid(token)||!eq(digest(token),spec.install))return missing(res);
  entry.installing=true;
  try{
   const chunks=[];let total=0;
   for await(const part of req){total+=part.length;if(total>spec.size)return missing(res);chunks.push(part)}
   const bytes=Buffer.concat(chunks);
   if(total!==spec.size||!eq(digest(bytes),spec.hash))return missing(res);
   const saved=load(dataDir,scope,spec,bytes);
   entry.service=await start(scope,saved);
   return status();
  }catch{
   console.error('Team badge setup could not finish. Verify the saved package before retrying.');
   if(!res.headersSent)res.writeHead(503);
   res.end();
  }finally{entry.installing=false}
 }
 return {handle,async close(){for(const e of entries.values())await e.service?.close()}};
}
