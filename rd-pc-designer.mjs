import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export const familyItems=JSON.parse(readFileSync(new URL('./catalog/rd-pc-more.json',import.meta.url),'utf8'));
const lookup=sku=>Object.hasOwn(familyItems,sku)?familyItems[sku]:null;
const bad=()=>{throw Error('Check the product, option and engraving sides. Reattach the matching design before adding it to your cart.')};
const single=(form,key)=>form.getAll(key).length===1?form.get(key):bad();
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.001;
const validFor=(row,product,variant)=>row&&!row.review&&row.handle===product.handle&&row.original===variant.optionValue&&row.component&&row.points.length===row.qty;
export function familyCatalog(product) {
  if(!product.variants.some(v=>lookup(v.sku)))return product;
  // Only the storefront copy is grouped here. Leave the saved pricing option and SKU intact.
  const labels={
   'polar-camel-25-oz-beer-mug-with-handle':'Polar Camel Beer mugs',
   'polar-camel-10-oz-footed-coffee-mug':'Polar Camel Glass coffee mugs',
   'polar-camel-9-oz-stemless-wine-glass':'Polar Camel Stemless wine glasses',
   'polar-camel-10-1-2-oz-on-the-rocks-glass':'Polar Camel Rocks glasses',
   'polar-camel-20-oz-baseball-tumbler-with-slider-lid':'Polar Camel 20 oz Sports tumbler'
  };
  const group=Object.hasOwn(labels,product.handle)?labels[product.handle]:null;
  return {...product,...(group?{title:group}:{}),variants:product.variants.map(v=>{
    const row=lookup(v.sku);
    if(!validFor(row,product,v)||v.designerUrl||v.designer30Url)return v;
    const label=group&&row.title==='Clear glass'?row.name.replace(/^Polar Camel /,''):row.title;
    return {...v,designName:row.name,designLabel:label,designerUrl:'https://recognition-direct.com/pages/polar-camel?view=rd-pc-design&sku='+v.sku+'#rd-design-'+v.sku};
  })};
}
export function familyRequested(form){
  return ['rdpc_source','rdpc_sides'].some(k=>form.has(k));
}
export async function familyAttachment(form,{variant,product,quantity}){
  const {sku}=variant,item=lookup(sku),online=familyRequested(form);
  const name=form.get('artwork')?.name||'';
  const generated=/^RD-([A-Z]+\d+S?)-design\.pdf$/i.exec(name);
  if(!online&&(!generated||(!item&&!lookup(generated[1].toUpperCase()))))return null;
  if(!validFor(item,product,variant)||single(form,'sku')!==sku||String(quantity)!==single(form,'order_quantity')||
     !Number.isSafeInteger(quantity)||quantity<1||quantity>10000||
     ['rd30_source','rd30_sides','rd20_source','rd20_lid','rd20_sides','rd_tumbler_flow','rd32_source','rd32_sides','rd32_variant','rdwater_source','rdwater_size','rdwater_sides'].some(k=>form.has(k)))bad();
  if(online&&single(form,'rdpc_source')!=='design-center')bad();
  if(form.getAll('artwork').length>1)bad();
  const file=form.get('artwork');
  if(!form.has('rdpc_sides')&&!generated){
    if(!file?.size&&!form.get('personalization_file')?.size&&!String(form.get('personalization_text')||'').trim())bad();
    return null;
  }
  if(!file?.size||file.size>48*1024*1024||file.type!=='application/pdf'||file.name!=='RD-'+sku+'-design.pdf')bad();
  if(form.has('rdpc_sides')&&!['1','2'].includes(single(form,'rdpc_sides')))bad();

  const bytes=new Uint8Array(await file.arrayBuffer());
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=getDocument({data:bytes,isEvalSupported:false,stopAtErrors:true,disableFontFace:true,useSystemFonts:false});
  let count;
  try {
    const doc=await task.promise;
    count=doc.numPages;
    if(![1,2].includes(count)||count>item.points.length||form.has('rdpc_sides')&&count!==Number(form.get('rdpc_sides')))bad();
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
  return {sku,option:item.title,originalOption:item.original,component:item.component,product:item.name,reviewRequired:false,
    finish:'Engraving',lid:item.lid,guide:item.guide,points:item.points.slice(0,count),
    sides:count===2?'Front and back':'Front only',sha256,reference:sha256.slice(0,8).toUpperCase()};
}
