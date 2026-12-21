import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const bottles=JSON.parse(readFileSync(new URL('./catalog/rd-pc-designer.json',import.meta.url),'utf8'));
const bad=()=>{throw Error('Check the 32 oz bottle color and engraving sides. Reattach the matching design before adding it to your cart.')};
const single=(form,key)=>form.getAll(key).length===1?form.get(key):bad();
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.00001;
export function catalogBottleDesigner(product){
  if(product.handle!=='polar-camel-32-oz-water-bottle')return product;
  return {...product,variants:product.variants.map(v=>{
    const item=Object.hasOwn(bottles,v.sku)&&bottles[v.sku];
    if(!item||item.review||item.original!==v.optionValue||!/^\d+$/.test(item.variantId))return v;
    return {...v,optionValue:item.title,designerUrl:'https://recognition-direct.com/products/personalized-32-oz-polar-camel-water-bottle?variant='+item.variantId+'#rd-design-'+v.sku};
  })};
}
export async function bottle32Attachment(form,{variant,product,quantity}) {
  const fields=['rd32_source','rd32_sides','rd32_variant'];
  const online=fields.some(k=>form.has(k));
  const named=/^RD-LWB2(?:0[2-9]|1[0-8])-design\.pdf$/i.test(form.get('artwork')?.name||'');
  const sku=variant.sku;
  // Other products and ordinary personalizations take the existing checkout path.
  if(!online&&(!named||product.handle!=='polar-camel-32-oz-water-bottle'))return null;
  if(!Object.hasOwn(bottles,sku)||product.handle!=='polar-camel-32-oz-water-bottle')bad();
  const item=bottles[sku];
  const file=single(form,'artwork');
  if(item.review||item.component!==sku||item.original!==variant.optionValue||
     single(form,'sku')!==sku||Number(single(form,'order_quantity'))!==quantity||
     !Number.isSafeInteger(quantity)||quantity<1||form.has('rd30_source')||form.has('rd30_sides')||
     form.has('rd_tumbler_flow')||form.has('rdpc_source')||form.has('rdpc_sides')||
     !file?.size||file.size>48*1024*1024||file.type!=='application/pdf'||file.name!=='RD-'+sku+'-design.pdf')bad();
  if(online&&(single(form,'rd32_source')!=='design-center'||single(form,'rd32_variant')!==item.variantId||
     !['1','2'].includes(single(form,'rd32_sides'))))bad();
  const bytes=new Uint8Array(await file.arrayBuffer());
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=getDocument({data:bytes,isEvalSupported:false,stopAtErrors:true,disableFontFace:true,useSystemFonts:false});
  let count;
  try {
    const doc=await task.promise;
    count=doc.numPages;
    if(![1,2].includes(count)||online&&count!==Number(form.get('rd32_sides')))bad();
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
  return {sku,variantId:item.variantId,option:item.title,shopifyColor:item.original,component:sku,
    finish:'Engraving',lid:item.lid,guide:item.guide,points:item.points.slice(0,count),
    sides:count===2?'Front and back':'Front only',sha256,reference:sha256.slice(0,8).toUpperCase()};
}
