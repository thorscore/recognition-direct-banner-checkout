// Paired server-to-server channel. No browser, Shopify token or email transport.
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const equals=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const required=ok=>{if(!ok)throw Error('Private sign receipt unavailable')};
const clean=(s='')=>String(s??'').toLowerCase().trim().replace(/\s+/g,' ');
export const marker='_rd_sign_repeat_ref';
export const checkoutPath='/private-sign-receipts';
export const proofPath='/private-sign-events';
export function channel(config){
 const {key,pin,proof,excluded}=JSON.parse(config);
 required(hex(key)&&hex(pin)&&key!==pin&&typeof proof==='string'&&/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(proof));
 required(Array.isArray(excluded)&&excluded.length===2&&excluded.every(hex)&&excluded[0]!==excluded[1]);
 const secret=Buffer.from(key,'hex');
 const mac=(domain,data)=>createHmac('sha256',secret).update(JSON.stringify(['rd-sign-notices-1',domain,data])).digest('hex');
 const nonce=()=>randomBytes(32).toString('hex');
 const original=id=>equals(pin,mac('source',String(id)));
 const held=name=>typeof name==='string'&&excluded.includes(mac('hold',name.replace(/^#/,'')));
 const slot=x=>{required(hex(x));const tag=x.slice(0,32);return tag+mac('line',[pin,tag]).slice(0,32)};
 const matches=x=>hex(x)&&equals(x,slot(x));
 const destination=d=>mac('address',[d?.address1,d?.address2,d?.city,d?.provinceCode,d?.zip,d?.countryCodeV2??d?.countryCode].map(clean));
 const desc=x=>mac('design',x);
 const seen=new Map();
 const fresh=time=>Number.isSafeInteger(time)&&Math.abs(Date.now()-time)<90000;
 const seal=(route,payload,id=nonce())=>{
   const at=Date.now(),text=JSON.stringify(payload);
   return {body:text,headers:{'content-type':'application/json','x-rd-at':String(at),'x-rd-message':id,'x-rd-verify':mac(route,[at,id,text])}};
 };
 function open(route,headers,text,expected){
   const id=headers['x-rd-message'],at=Number(headers['x-rd-at']);
   required(fresh(at)&&hex(id)&&(!expected||equals(expected,id))&&Buffer.byteLength(text)<=160000&&
     equals(headers['x-rd-verify'],mac(route,[at,id,text])));
   if(!expected){
     for(const [token,t] of seen)if(!fresh(t))seen.delete(token);
     required(!seen.has(id)&&seen.size<4000);seen.set(id,at);
   }
   return JSON.parse(text);
 }
 const origins={[checkoutPath]:'https://checkout.recognition-direct.com',[proofPath]:proof};
 async function rpc(fetcher,route,msg,timeout=18000){
   required([checkoutPath,proofPath].includes(route));
   const out=seal('request'+route,msg),origin=origins[route];
   const r=await fetcher(origin+route,{method:'POST',redirect:'error',cache:'no-store',
     headers:{...out.headers,origin},body:out.body,signal:AbortSignal.timeout(timeout)});
   required(r.ok&&r.headers.get('content-type')==='application/json');
   return open('answer'+route,Object.fromEntries(r.headers.entries()),await r.text(),out.headers['x-rd-message']);
 }
 async function serve(req,res,route,action){
   res.setHeader('Cache-Control','no-store, private');
   res.setHeader('X-Robots-Tag','noindex, nofollow');
   try{
     const h=req.headers,n=Number(h['content-length']);
     required(req.method==='POST'&&req.url===route&&h.origin===origins[route]&&h['content-type']==='application/json'&&
       hex(h['x-rd-message'])&&hex(h['x-rd-verify'])&&fresh(Number(h['x-rd-at']))&&
       !h['transfer-encoding']&&!h['content-encoding']&&Number.isSafeInteger(n)&&n>=2&&n<48000);
     const parts=[];let used=0;
     for await(const part of req){used+=part.length;required(used<=n);parts.push(part)}
     required(used===n);
     const body=open('request'+route,h,Buffer.concat(parts).toString('utf8'));
     const out=seal('answer'+route,await action(body),h['x-rd-message']);
     res.writeHead(200,out.headers);res.end(out.body);
   }catch{res.writeHead(404);res.end()}
 }
 return {original,held,slot,matches,destination,desc,serve,rpc,proof};
}
