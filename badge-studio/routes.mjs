import {vectorPreview} from './vector-preview.mjs';
import {readFile} from 'node:fs/promises';
const pages = new Map([
  ['',['index.html','text/html; charset=utf-8']],
  ['studio.css',['studio.css','text/css; charset=utf-8']],
  ['editor.js',['editor.js','text/javascript; charset=utf-8']],
  ['attachments.js',['attachments.js','text/javascript; charset=utf-8']],
  ['orders.js',['orders.js','text/javascript; charset=utf-8']],
  ['layout.js',['../public/badge-preview/studio.js','text/javascript; charset=utf-8']],
  ['brand.png',['brand.txt','image/png']],
  ['portrait.jpg',['person.txt','image/jpeg']],
  ['regular.ttf',['../photo-id-pilot/fonts/Carlito-Regular.ttf','font/ttf']],
  ['bold.ttf',['../photo-id-pilot/fonts/Carlito-Bold.ttf','font/ttf']]
]);
const headers={
  'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow, noarchive',
  'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob: data:; font-src 'self' blob:; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
};
export async function studio(req,res,url){
  const key=url.pathname.slice('/badge-studio/'.length);
  if(key==='vector-preview'&&req.method==='POST')return vectorPreview(req,res,url,headers);
  const packet=/^samples\/[a-f0-9]{32}\.txt$/.test(key);
  const entry=packet?[key,'application/octet-stream']:pages.get(key);
  if(!entry || !['GET','HEAD'].includes(req.method)) {res.writeHead(404,headers);res.end();return;}
  let body;
  try{body=await readFile(new URL(entry[0],import.meta.url));}
  catch{res.writeHead(404,headers);res.end();return;}
  if(entry[0].endsWith('.txt')) body=Buffer.from(body.toString().trim(),'base64');
  let letter;
  if(packet && req.method==='GET'){
    const tag=url.searchParams.get('utm_content');
    if(['home_care','dental'].includes(tag)&&url.searchParams.get('utm_campaign')==='new_year_new_badges_2027'&&
       url.searchParams.get('utm_source')==='direct_mail'&&url.searchParams.get('utm_medium')==='print'){
      letter={'X-Badge-Letter':tag};
      console.info('Badge studio | new_year_new_badges_2027 | direct_mail | '+tag);
    }
  }
  res.writeHead(200,{...headers,...letter,'Content-Type':entry[1]});res.end(req.method==='HEAD'?undefined:body);
}
