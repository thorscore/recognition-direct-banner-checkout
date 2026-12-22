import {normalizeArtwork} from '../photo-id-pilot/artwork.mjs';

const extensions=new Map([['image/svg+xml','svg'],['application/pdf','pdf'],['application/postscript','eps']]);
const max=5*1024*1024;
let next=0,allowance=30;

// Use the same bounded renderer as the order. No account, saved files,
// customer identifiers or third-party conversion service for previews.
export async function vectorPreview(req,res,url,headers){
  const fail=(status,error)=>{
    req.resume();
    res.writeHead(status,{...headers,'Content-Type':'application/json'});
    res.end(JSON.stringify({error}));
  };
  const type=req.headers['content-type'],ext=extensions.get(type);
  if(req.headers.origin!==url.origin||req.headers['x-badge-preview']!=='logo')return fail(403,'SAME_TAB_REQUIRED');
  if(!ext||req.headers['content-encoding'])return fail(415,'ARTWORK_FILE_INVALID');
  if(Number(req.headers['content-length'])>max)return fail(413,'ARTWORK_FILE_TOO_LARGE');
  const now=Date.now();
  if(next<=now){next=now+60000;allowance=30;}
  if(allowance<=0)return fail(429,'ARTWORK_PREVIEW_BUSY');
  allowance--;
  const chunks=[];
  let length=0;
  try{
    for await(const chunk of req.iterator({destroyOnReturn:false})){
      length+=chunk.length;
      if(length>max)return fail(413,'ARTWORK_FILE_TOO_LARGE');
      chunks.push(chunk);
    }
    const logo=await normalizeArtwork({role:'logo',type,filename:'logo.'+ext,bytes:Buffer.concat(chunks)});
    const print=ext==='eps'&&url.searchParams.get('print')==='1';
    res.writeHead(200,{...headers,'Content-Type':'image/png'});
    res.end(print?logo.normalized:logo.preview);
  }catch(e){
    if(!res.destroyed)fail(e.status||422,e.status?e.code:'ARTWORK_COULD_NOT_BE_READ');
  }
}
