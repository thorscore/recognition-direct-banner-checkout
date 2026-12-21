import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export const ring20=JSON.parse(readFileSync(new URL('./catalog/rd-ring20.json',import.meta.url),'utf8'));
const bad=()=>{throw Error('Check the 20 oz tumbler lid, color and engraving sides. Reattach the matching design before adding it to your cart.')};
const single=(form,key)=>form.getAll(key).length===1?form.get(key):bad();
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.00001;

export function ring20Title(sku) {
  return "Polar Camel 20 oz. Ringneck Tumbler with " + (/^LTM72[01]/.test(sku) ? "Standard" : "Slider") + " Lid";
}
export function ring20Catalog(product) {
  const match = product.variants.find(x=>Object.hasOwn(ring20,x.sku));
  if (!match) return product;
  return { ...product,title:ring20Title(match.sku),variants:product.variants.map(v=>{
    const row = Object.hasOwn(ring20,v.sku) && ring20[v.sku];
    if(!row || row.handle!==product.handle || row.original!==v.optionValue || row.review)return v;
    return {...v,optionValue:row.title,designerUrl:"https://recognition-direct.com/pages/polar-camel?view=rd-20-colors&sku="+v.sku+"#rd-design-"+v.sku};
  })};
}
export function ring20Requested(form) {
  return ['rd20_source','rd20_lid','rd20_sides'].some(k=>form.has(k));
}
export async function ring20Attachment(form,{variant,product,quantity}){
  if(!ring20Requested(form))return null;
  const {sku}=variant;
  const item=Object.hasOwn(ring20,sku)&&ring20[sku];
  if(!item||item.review||item.component!==sku||product.handle!==item.handle||item.original!==variant.optionValue||
     single(form,'rd20_source')!=='design-center'||single(form,'rd20_lid')!==(item.lid==='Standard lid'?'standard':'slider')||
     single(form,'sku')!==sku||String(quantity)!==single(form,'order_quantity')||!Number.isSafeInteger(quantity)||quantity<1||
     ['rd30_source','rd30_sides','rd_tumbler_flow','rd32_source','rd32_sides','rd32_variant','rdpc_source','rdpc_sides'].some(k=>form.has(k)))bad();
  const file=single(form,'artwork');
  const generated=/^RD-(?:LTM|LWB)\d+-design\.pdf$/i.test(file?.name||'');
  if(!form.has('rd20_sides')&&!generated)return null;
  if(!file?.size||file.size>48*1024*1024||file.type!=='application/pdf'||file.name!=='RD-'+sku+'-design.pdf')bad();
  if(form.has('rd20_sides')&&!['1','2'].includes(single(form,'rd20_sides')))bad();
  const bytes=new Uint8Array(await file.arrayBuffer());
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=getDocument({data:bytes,isEvalSupported:false,stopAtErrors:true,disableFontFace:true,useSystemFonts:false});
  let count;
  try {
    const doc=await task.promise;
    count=doc.numPages;
    if(![1,2].includes(count)||form.has('rd20_sides')&&count!==Number(form.get('rd20_sides')))bad();
    const sides=['Front','Back'].slice(0,count),labels=await doc.getPageLabels();
    const data=await doc.getAttachmentContent('design.json');
    if(!data?.length||data.length>1024*1024)bad();
    const {version,product:p,model:m,physicalLayout:l,originals}=JSON.parse(new TextDecoder().decode(data));
    if(version!==1||p.sku!==sku||p.handle!=='polar-camel'||p.name!==item.name||p.color!==item.title||
       p.decoration!=='Engraving'||p.double!==(count===2)||p.engraving.length!==count||
       l.scale!==1||l.units!=='pt'||l.pointsPerInch!==72||l.guide!==item.guide||l.sheets.length!==count||
       m.guide.id!==item.guide||m.faces.length!==count||!Array.isArray(originals)||originals.length>40)bad();
    const used=new Set();
    for(const [i,side] of sides.entries()) {
      const face=m.faces[i],sheet=l.sheets[i],page=await doc.getPage(i+1),[w,h]=item.points[i];
      const [x,y,right,top]=page.view;
      if(labels?.[i]!==side||sheet.position!==side||p.engraving[i]!==side||face.position!==side||
         face.reference!==item.guide+'-'+side.toLowerCase()||page.rotate!==0||page.userUnit!==1||
         !close(x,0)||!close(y,0)||!close(right,w)||!close(top,h)||!close(sheet.width,w)||!close(sheet.height,h)||
         !Array.isArray(face.layers)||!face.layers.length)bad();
      for(const layer of face.layers)if(layer.asset)used.add(layer.asset);
    }
    const names=new Set(['design.json']);
    for(const original of originals) {
      if(!used.delete(original.id)||!original.name||names.has(original.name))bad();
      const src=await doc.getAttachmentContent(original.name);
      if(!src?.length||src.length>20*1024*1024)bad();
      names.add(original.name);
    }
    if(used.size)bad();
  } catch {bad()} finally {await task.destroy()}
  return {sku,option:item.title,originalOption:item.original,component:sku,
    finish:'Engraving',lid:item.lid,guide:item.guide,points:item.points.slice(0,count),
    sides:count===2?'Front and back':'Front only',sha256,reference:sha256.slice(0,8).toUpperCase()};
}
