// Team plates reuse the confirmed live product geometry, artwork recipe and mount identifiers.
import {context, geometry, handle} from './sign.mjs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const requireApp=createRequire(new URL('../server.mjs',import.meta.url));
const fontkit=requireApp('fontkit');
export const catalog={handle,variants:[
 {id:'68927112184104',title:'Desk',price:2750,available:true},
 {id:'68927112216872',title:'Wall',price:1750,available:true}
]};
if(catalog.handle!==handle||catalog.variants.length!==2)throw Error('Unexpected product data');
export const defaults={mount:'desk',font:'Lato',nameColor:'#122e51',titleColor:'#126c70',align:'center',logoSide:'left',logoWidth:1.9,gap:0.11,tracking:0,nameHeight:.54,titleHeight:.275};
export const digest=v=>createHash('sha256').update(v).digest('hex');
export const dollars=cents=>'$'+(cents/100).toFixed(2);
export function check(value,message,status=422){if(!value)throw Object.assign(new Error(message),{status})}
const faceNames={Lato:'public/fonts/Lato',Carlito:'photo-id-pilot/fonts/Carlito','Liberation Sans':'node_modules/pdfjs-dist/standard_fonts/LiberationSans'};
const faces=new Map();
function face(family,bold){
 const k=family+(bold?'-Bold':'-Regular');
 if(!faces.has(k))faces.set(k,fontkit.openSync(fileURLToPath(new URL('../'+faceNames[family]+(bold?'-Bold':'-Regular')+'.ttf',import.meta.url))));
 return faces.get(k);
}
export function variant(mount){
 const v=catalog.variants.find(t=>t.title.toLowerCase()===mount);
 check(v&&v.available&&Number.isSafeInteger(v.price)&&v.price>0,'Choose an available mounting style.');
 return v;
}
export function keys(obj,allowed){
 check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>allowed.includes(k)),'Unexpected field. Please refresh the designer.');
}
export function clean(v,max=180){
 check(typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(v),'Use a single line of printable text up to '+max+' characters.');
 return v.normalize('NFC').trim();
}
export function layoutOptions(input){
 keys(input,Object.keys(defaults));const opt={...defaults,...input};variant(opt.mount);
 check(Object.hasOwn(faceNames,opt.font)&&typeof opt.font==='string','Choose an available font.');
 check(['center','left','right'].includes(opt.align)&&['left','right'].includes(opt.logoSide),'Choose a layout.');
 for(const k of ['nameColor','titleColor'])check(typeof opt[k]==='string'&&/^#[a-f0-9]{6}$/i.test(opt[k]),'Select a print color.');
 for(const [k,min,max] of [['logoWidth',.6,3.4],['gap',.03,.32],['tracking',0,3],['nameHeight',.24,.95],['titleHeight',.14,.44]]){
  const n=opt[k];check(Number.isFinite(n)&&n>=min&&n<=max,'Check the size and spacing controls.');
 }
 return opt;
}
export function cleanRow(value){
 keys(value,['name','title','copies']);
 const name=clean(value.name),title=clean(value.title??'');
 check(name&&/[\p{Letter}\p{Number}\p{Symbol}]/u.test(name),'Enter a name on each row or remove unused rows.');
 check(Number.isSafeInteger(value.copies)&&value.copies>0&&value.copies<=9999,'Copies must be a whole number from 1 to 9,999.');
 return {name,title,copies:value.copies};
}
export function cleanRows(values){
 check(Array.isArray(values)&&values.length>=1&&values.length<=1000,'Add 1 to 1,000 names per group.');
 return values.map((r,i)=>{try{return cleanRow(r)}catch(e){throw Object.assign(e,{message:'Row '+(i+1)+' · '+e.message})}});
}
export function checkedLogo(v,sourceOnly=false){
 if(v==null)return null;
 keys(v,['file','source','png']);
 const file=clean(v.file,160),ext=file.split('.').pop().toLowerCase();
 check(/^[^\\/:*?"<>|]+$/.test(file)&&/\.(png|jpe?g|pdf|svg|eps)$/i.test(file),'Choose a supported logo file.');
 const decode=(b,limit)=>{
  check(typeof b==='string'&&b.length<7_200_000&&b.length>0,'Check the file size.');
  const data=Buffer.from(b,'base64');check(data.length>0&&data.length<=limit&&data.toString('base64')===b,'The file could not be read.');return data;
 };
 const raw=decode(v.source,5*1024*1024);
 const head=raw.subarray(0,512).toString('utf8');
 const magic=(b)=>b.length>=33&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b.subarray(12,16).toString()==='IHDR';
 check(ext==='png'?magic(raw):['jpg','jpeg'].includes(ext)?raw.readUInt16BE(0)===0xffd8:ext==='pdf'?head.startsWith('%PDF-'):ext==='eps'?head.startsWith('%!PS')||raw.subarray(0,4).toString('hex')==='c5d0d3c6':/<svg[\s>]/i.test(head)&&!/<(?:script|foreignObject|iframe|object|embed|animate)\b|<!ENTITY|<!DOCTYPE|\bon\w+\s*=|javascript:/i.test(raw.toString('utf8')),'Invalid artwork file. Try a transparent PNG.');
 if(sourceOnly)return {file,source:v.source};
 const png=decode(v.png,4*1024*1024);
 check(magic(png),'The artwork preview was not a PNG.');
 const width=png.readUInt32BE(16),height=png.readUInt32BE(20);
 check(width>0&&height>0&&Math.max(width,height)<=1500&&width*height<=1550000,'Reduce the logo preview size.');
 return {file,source:v.source,png:v.png};
}
export function logoFrom(logo){
 if(!logo)return null;
 const raw=Buffer.from(logo.source,'base64'),png=Buffer.from(logo.png,'base64');
 return {file:logo.file,raw,png,width:png.readUInt32BE(16),height:png.readUInt32BE(20),sha256:digest(raw)};
}
// Work entirely in PDF points from here. Use ink bounds, not character counts or DOM width.
export const box=geometry.safe.map(x=>x*72);
const [minX,minY,maxX,maxY]=box;
const fix=n=>Math.round(n*10000)/10000;
const cmd={moveTo:'M',lineTo:'L',quadraticCurveTo:'Q',bezierCurveTo:'C',closePath:'Z'};
function shape(text,opts,bold){
 const f=face(opts.font,bold),{glyphs,positions}=f.layout(text);
 check(glyphs.every(g=>g.id!==0),'This font is missing a character. Try another font or use finished artwork.');
 let x=0,y=0,l=Infinity,r=-Infinity,t=-Infinity,b=Infinity;
 const pieces=[];
 for(const [i,g] of glyphs.entries()){
  const pos=positions[i],ix=x+pos.xOffset,iy=y+pos.yOffset,bounds=g.bbox;
  if(g.path.commands.length){
   l=Math.min(l,ix+bounds.minX);r=Math.max(r,ix+bounds.maxX);
   t=Math.max(t,iy+bounds.maxY);b=Math.min(b,iy+bounds.minY);
   pieces.push([g,ix,iy]);
  }
  x+=pos.xAdvance+(pos.xAdvance?opts.tracking*f.unitsPerEm/100:0);
  y+=pos.yAdvance;
 }
 check(Number.isFinite(r-l)&&r>l&&t>b,'Check the characters and try another font.');
 return {text,bold,pieces,l,t,width:r-l,height:t-b};
}
function place(piece,height,x1,x2,cy,color,align){
 const scale=Math.min(height/piece.height,(x2-x1)/piece.width),w=piece.width*scale,h=piece.height*scale;
 const x=align==='left'?x1:align==='right'?x2-w:(x1+x2-w)/2,y=cy-h/2;
 let d='';
 // PDF 'v' is a cubic with its first control at the pen, not SVG 'Q'.
 // Convert the actual quadratic exactly once, then share cubic paths with the browser.
 for(const [glyph,gx,gy]of piece.pieces){
  let sx=0,sy=0;
  for(const {command,args}of glyph.path.commands){
   check(cmd[command],'Could not outline this character.');
   const [a,b,c,e]=args,q=command==='quadraticCurveTo';
   const points=q?[(sx+2*a)/3,(sy+2*b)/3,(c+2*a)/3,(e+2*b)/3,c,e]:args;
   d+=(q?'C':cmd[command])+points.map((n,i)=>fix(i%2?y+(piece.t-gy-n)*scale:x+(n+gx-piece.l)*scale)).join(' ');
   if(args.length){sx=args.at(-2);sy=args.at(-1)}
  }
 }
 return {d,x:fix(x),y:fix(y),w:fix(w),h:fix(h),text:piece.text,color,bold:piece.bold,fit:scale*piece.height<height-.01};
}
export function compose(opt,row,logo){
 const pad=.6,full=maxY-minY-2*pad;
 let x1=minX+pad,x2=maxX-pad,art=null;
 if(logo){
  const scale=Math.min(72*opt.logoWidth/logo.width,full/logo.height);
  const w=logo.width*scale,h=logo.height*scale;
  const left=opt.logoSide==='left';
  art={x:fix(left?x1:x2-w),y:fix(72-h/2),w:fix(w),h:fix(h)};
  if(left)x1+=w+15;else x2-=w+15;
 }
 const name=shape(row.name,opt,true),title=row.title&&shape(row.title,opt,false);
 const nh=Math.min(72*opt.nameHeight,(x2-x1)*name.height/name.width);
 const th=title?Math.min(72*opt.titleHeight,(x2-x1)*title.height/title.width):0;
 const gap=title?opt.gap*72:0,shrink=Math.min(1,full/(nh+th+gap));
 const items=[place(name,72*opt.nameHeight*shrink,x1,x2,72-(th+gap)*shrink/2,opt.nameColor,opt.align)];
 if(title)items.push(place(title,72*opt.titleHeight*shrink,x1,x2,72+(nh+gap)*shrink/2,opt.titleColor,opt.align));
 for(const p of [...items,art].filter(Boolean)){
  check(p.x>=minX&&p.y>=minY&&p.x+p.w<=maxX&&p.y+p.h<=maxY,'Review the print area.');
 }
 const tiny=items.some(p=>p.h<7.2);
 return {art,items,tiny,fitted:shrink<1||items.some(p=>p.fit)};
}
export function previewData(scene,logo){
 const art=scene.art;
 const image=art?'<image x="'+art.x+'" y="'+art.y+'" width="'+art.w+'" height="'+art.h+'" href="data:image/png;base64,'+logo.png.toString('base64')+'"/>':'';
 return '<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="288" viewBox="0 0 720 144">'+image+scene.items.map(p=>'<path fill="'+p.color+'" d="'+p.d+'"/>').join('')+'</svg>';
}
export function orderPlan({options,rows,logo},id){
 const layout=layoutOptions(options),people=cleanRows(rows),file=checkedLogo(logo),art=logoFrom(file),v=variant(layout.mount);
 const copies=people.reduce((n,p)=>n+p.copies,0);
 check(Number.isSafeInteger(copies*v.price),'Check the number of copies.');
 const sc=people.map((r,i)=>{try{return compose(layout,r,art)}catch(e){e.message='Row '+(i+1)+' · '+e.message;throw e}});
 const ctx=context(layout.mount);
 const properties={'Mounting':ctx.mountText,'Plate':'10″ × 2″ clear acrylic','Personalization':people.length+' '+(people.length===1?'name':'names')+' · '+copies+' '+(copies===1?'plate':'plates'),'Proof':'Approval required before printing','_RD_plate_group':id,'_RD_plate_art':ctx.printRecipe.note,'_RD_plate_hardware':'2 × STF0112CP per plate'};
 return {id,layout,people,file,art,sc,ctx,unit:v.price,copies,subtotal:copies*v.price,line:{id:v.id,quantity:copies,properties}};
}
