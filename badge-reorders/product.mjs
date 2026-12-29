import {initialDraft,priceDraft,normalizeDraft} from '../badge-designer/model.mjs';
import {CATALOG_VERSION,TIERS} from '../badge-designer/catalog.mjs';
import {createHash} from 'node:crypto';
import {createArtwork} from './art.mjs';
import {shipAddress,problem} from './shipping.mjs';
export function fields(value,keys,required=keys){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k))||required.some(k=>!Object.hasOwn(value,k)))
   throw problem('Only names, titles, quantities and a shipping address can be submitted.');
}
export function product(bundle){
 const {company,files,art:media}=bundle;
 const {DESIGN,clean,plan,svgArt,pdfArt}=createArtwork(bundle);
 const digest=b=>createHash('sha256').update(b).digest('hex');
 const brand={type:'image/svg+xml',base64:files['layout.svg']};
 const home=Object.freeze(shipAddress(bundle.home));
 const FIXED=Object.freeze({...initialDraft('duets'),organization:company,size:'1-5x3',stockColor:'white',
  frame:'none',cornerRadius:'1/8',fastener:'magnetic',dome:true,expressOne:false,layout:'logo-top',textColor:'#ffffff',
  textAlignment:'left',notes:''});
 const config=people=>({...FIXED,people,quantity:people.reduce((s,r)=>s+r.copies,0),delivery:'ship'});
 const tiers=TIERS.map(({min},i)=>({min,max:(TIERS[i+1]?.min??1500)-1,unit:priceDraft(config([{name:'SAMPLE',title:'',copies:min}])).unitCents}));
 function person(raw,index=0){
  try{
   fields(raw,['name','title','copies'],['name','copies']);
   if(!Number.isSafeInteger(raw.copies)||raw.copies<1||raw.copies>10000)throw problem('Enter a whole quantity between 1 and 10,000.',422,'copies');
   const row={name:clean(raw.name,'name'),title:clean(raw.title===undefined?'':raw.title,'title'),copies:raw.copies};
   plan(row);
   return row;
  }catch(e){throw Object.assign(e,{index})}
 }
 function inspect(payload){
  fields(payload,['people','shipTo']);
  const shipTo=shipAddress(payload.shipTo);
  return {...inspectRoster(payload.people),shipTo};
 }
 function inspectRoster(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>100)throw problem('Use 1 to 100 names per list.');
  const people=rows.map(person),configuration=config(people);
  if(configuration.quantity>10000)throw problem('This list has over 10,000 badges. Contact the shop.');
  let normalized,price;
  try{normalized=normalizeDraft(configuration);price=priceDraft(configuration)}catch{throw problem('Check the names and quantities in your list.')}
  if(normalized.namedQuantity!==configuration.quantity||normalized.heldForLater!==0)throw Error('Unexpected held copies.');
  const {quantity}=configuration;
  const revision=digest(JSON.stringify({art:media,spec:DESIGN,rows:people.map(p=>[p,digest(svgArt(p))])}));
  return {people,configuration,price,quantity,revision};
 }
 function imageFor(raw){
  const row=person(raw),{namePt,titlePt}=plan(row);
  return {src:'data:image/svg+xml;base64,'+Buffer.from(svgArt(row)).toString('base64'),name:row.name,title:row.title,
   fitted:namePt<35.099||Boolean(titlePt&&titlePt<12.199)};
 }
 return {home,company,tiers,brand,inspect,inspectRoster,imageFor,pdfArt,version:CATALOG_VERSION};
}
