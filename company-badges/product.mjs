import {createHash} from 'node:crypto';
import {PDFDocument,PDFName} from 'pdf-lib';
import * as fontkit from 'fontkit';
import {pathOps} from '../badge-reorders/art.mjs';
import {fields} from '../badge-reorders/product.mjs';
import {problem,shipAddress,states} from '../badge-reorders/shipping.mjs';
import {address} from '../team-plates/integration/identity.mjs';
import {recipientName} from '../shipping/checkout-shipping.mjs';

export const digest=b=>createHash('sha256').update(b).digest('hex');
const str=(s,key,label,limit=80,optional=false)=>{
 if(typeof s!=='string'||s.length>limit||/[\p{C}\p{Zl}\p{Zp}<>]/u.test(s)||(!optional&&!s.trim()))
  throw problem('Enter '+label+'.',422,key);
 return s.normalize('NFC').trim().replace(/ +/g,' ');
};
export function contactFor(data){
 fields(data,['location','attention','phone','email','shipTo']);
 const location=str(data.location,'location','the restaurant location',75);
 const attention=str(data.attention,'attention','the recipient’s name',80);
 const phone=str(data.phone,'phone','a valid phone number',30,true);
 if(phone&&(!/^[\d+() .-]+$/.test(phone)||!/^1?\d{10}$/.test(phone.replace(/\D/g,''))))throw problem('Check the phone number.',422,'phone');
 let email;
 try{email=address(data.email)}catch{throw problem('Enter an email for the proof.',422,'email')}
 const shipTo=shipAddress(data.shipTo);
 return {location,attention,phone,email,shipTo};
}
export function destination(info,company){
 return {...info.shipTo,company:company+' - '+info.location,...recipientName(info.attention),...(info.phone?{phone:info.phone}:{})};
}
export function program(data,typeface){
 const {company,layout,files,art,ink,unit,shipping,radius,fontHash,nameSize,titleSize}=data;
 if(layout!=='vector-band-v1'||!company||!/^#[0-9a-f]{6}$/i.test(ink)||!Number.isSafeInteger(unit)||unit<=0||
  !Number.isSafeInteger(shipping)||shipping<=0||![nameSize,titleSize,radius].every(x=>Number.isFinite(x)&&x>0)||
  digest(typeface)!==fontHash)throw Error('Check program specification');
 function load(file){
  const b=Buffer.from(files[file],'base64');
  if(digest(b)!==art[file])throw Error('Template mismatch');
  return b;
 }
 const font=fontkit.create(typeface);
 const base=load('layout.svg').toString('utf8'),brand=load('brand.png');
 const masters={trim:load('trim-base.pdf'),bleed:load('bleed-base.pdf')};
 if(!base.includes('<!--personalization-->')||/<(?:script|image|text|use|foreignObject)\b|onload=|href=/i.test(base))throw Error('Check the blank layout');
 const proofSpec={whiteFace:true,line1:'3 × 1½ in. full-color badges   ·   Magnetic backing',line2:'Front view at actual size   ·   Check the spelling and title on each badge.',radius};
 const spec='3″ × 1½″ · Full color · Magnetic backing';
 const config={company,unit,shipping,spec,states,limit:100};

 function rowFor(raw,index=0){
  try{
   fields(raw,['name','title','copies'],['name','copies']);
   const name=str(raw.name,'name','a name for this badge').toUpperCase();
   const title=str(raw.title??'','title','a one-line job title',90,true);
   if(!Number.isSafeInteger(raw.copies)||raw.copies<1||raw.copies>10000)throw problem('Enter a whole number from 1 to 10,000.',422,'copies');
   return {name,title,copies:raw.copies};
  }catch(e){throw Object.assign(e,{index})}
 }
 function layoutLine(value,kind,pt,y){
  if(!value)return [];
  const line=font.layout(value);
  if(!line.glyphs.length||/[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(value)||line.glyphs.some(g=>!g.id||
    (!g.path.commands.length&&!g.codePoints.every(cp=>cp===32))))
   throw problem('That character needs a custom proof. Contact the shop.',422,kind);
  const scale=Math.min(pt/font.unitsPerEm,197/line.advanceWidth);
  const size=scale*font.unitsPerEm;
  if(size<(kind==='name'?9:7)||!Number.isFinite(size))throw problem('Shorten the '+kind+' to keep it readable.',422,kind);
  let cursor=(216-line.advanceWidth*scale)/2;
  return line.glyphs.map((g,i)=>{
   const pos=line.positions[i],x=cursor+pos.xOffset*scale,baseline=y-pos.yOffset*scale;
   cursor+=pos.xAdvance*scale;
   if(!g.path.commands.length)return null;
   const b=g.bbox;
   if(x+b.minX*scale<8||x+b.maxX*scale>208||baseline-b.maxY*scale<57||baseline-b.minY*scale>103)
    throw problem('Please shorten the '+kind+' to fit the badge.',422,kind);
   return {g,x,y:baseline,scale,size};
  }).filter(Boolean);
 }
 function plan(row,index){
  try{
   const name=layoutLine(row.name,'name',nameSize,row.title?78.762:87.9);
   const title=layoutLine(row.title,'title',titleSize,93.9518);
   if(!name.length)throw problem('Enter a name.',422,'name');
   if(title.length&&Math.max(...name.map(l=>l.y-l.g.bbox.minY*l.scale))+0.5>Math.min(...title.map(l=>l.y-l.g.bbox.maxY*l.scale)))
    throw problem('Please check the title or contact the shop for a custom proof.',422,'title');
   return {glyphs:name.concat(title),fitted:name[0].size+0.001<nameSize||!!title.length&&title[0].size+0.001<titleSize};
  }catch(e){throw Object.assign(e,{index})}
 }
 function svgArt(placed){
  const shapes=placed.glyphs.map(({g,x,y,scale})=>'<path transform="translate('+x.toFixed(6)+' '+y.toFixed(6)+') scale('+scale.toFixed(9)+' -'+scale.toFixed(9)+')" d="'+g.path.toSVG()+'"/>').join('');
  return base.replace('<!--personalization-->','<g fill="'+ink+'">'+shapes+'</g>');
 }
 function image(person,index=0){
  const r=rowFor(person,index),p=plan(r,index);
  return {name:r.name,title:r.title,copies:r.copies,fitted:p.fitted,src:'data:image/svg+xml;base64,'+Buffer.from(svgArt(p)).toString('base64')};
 }
 function inspectRoster(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>config.limit)throw problem('Use 1 to 100 names per order.');
  const people=rows.map(rowFor),quantity=people.reduce((n,p)=>n+p.copies,0);
  if(quantity>10000)throw problem('Please contact the shop for more than 10,000 badges.');
  const shapes=people.map((r,i)=>digest(svgArt(plan(r,i))));
  const revision=digest(JSON.stringify({layout,source:data.source,fontHash,art,spec,radius,people,shapes}));
  return {people,quantity,revision,unit,shipping,subtotal:unit*quantity,beforeTax:unit*quantity+shipping};
 }
 async function pdfArt(rows,kind='trim'){
  if(!['trim','bleed'].includes(kind))throw Error('Bad output format');
  const {people}=inspectRoster(rows);
  const source=await PDFDocument.load(masters[kind],{updateMetadata:false});
  const out=await PDFDocument.create(),m=kind==='trim'?0:4.5;
  out.setTitle('Full-color badges - '+kind);out.setProducer('Recognition Direct');
  const pages=await out.copyPages(source,people.map(()=>0));
  for(const [i,page] of pages.entries()){
   const h=108+2*m;
   if(page.getWidth()!==216+2*m||page.getHeight()!==h)throw Error('Check master size');
   const content=plan(people[i],i).glyphs.map(g=>pathOps(g,m,h)).join('\n');
   const inkLayer=out.context.flateStream('\nq\n/CS14 cs 0 0 0 1 scn\n'+content+'\nQ\n');
   const original=page.node.get(PDFName.of('Contents'));
   page.node.set(PDFName.of('Contents'),out.context.obj([original,out.context.register(inkLayer)]));
   page.setTrimBox(m,m,216,108);page.setBleedBox(0,0,216+2*m,h);out.addPage(page);
  }
  return Buffer.from(await out.save({useObjectStreams:false}));
 }
 return Object.freeze({config,company,spec,brand,proofSpec,image,inspectRoster,pdfArt});
}
