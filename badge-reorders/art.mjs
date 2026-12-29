import {createHash} from 'node:crypto';
import * as fontkit from 'fontkit';
import {PDFDocument,PDFName} from 'pdf-lib';
import {problem} from './shipping.mjs';
const fingerprint=b=>createHash('sha256').update(b).digest('hex');
export function createArtwork({files,art,layout:layoutId}){
 function trusted(file){
  const b=Buffer.from(files[file],'base64');
  if(fingerprint(b)!==art[file])throw Error('Check the artwork package.');
  return b;
 }
 const DESIGN=Object.freeze({id:layoutId,width:3,height:1.5,corner:0.125,thickness:1/16,bleed:1/16,frame:'none',
  finish:'Clear epoxy dome',fastener:'Magnetic',print:'Full color',hash:art['layout.svg']});
 const base=trusted('layout.svg').toString(),masters={trim:trusted('trim-base.pdf'),bleed:trusted('bleed-base.pdf')};
 const load=wt=>fontkit.create(Buffer.from(files['LiberationSans-'+wt+'.ttf'],'base64'));
 const fonts={name:load('Bold'),title:load('Regular')};
 if(!Object.values(fonts).every(f=>f.unitsPerEm===2048&&f.version.endsWith('2.1.5')))throw Error('Verify layout fonts.');
 const template={
  name:{x:15,y:61.7,pt:35.1,width:154,min:12},
  title:{x:15.5,y:81.7,pt:12.2,width:134,min:7.5}
 };
 function clean(s,kind){
  if(typeof s!=='string'||s.length>100||/[\p{C}\p{Zl}\p{Zp}<>]/u.test(s))throw problem('Use one short line of text.',422,kind);
  const t=s.normalize('NFC').trim().replace(/ +/g,' ');
  if(kind==='name'&&!t)throw problem('Enter a name for this badge.',422,kind);
  return kind==='name'?t.toUpperCase():t;
 }
 function layout(s,kind){
  const f=fonts[kind],v=template[kind],t=clean(s,kind);
  if(!t)return [];
  const glyphs=Array.from(t,c=>{
   const cp=c.codePointAt(0);
   if(!f.hasGlyphForCodePoint(cp)||/\p{M}|\p{Script=Hebrew}|\p{Script=Arabic}/u.test(c))throw problem('This character needs a custom proof. Please contact the shop.',422,kind);
   return f.glyphForCodePoint(cp);
  });
  // The source SVG uses separate outlined glyphs, without automatic kerning.
  const advance=glyphs.reduce((n,g)=>n+g.advanceWidth,0);
  const size=Math.min(v.pt,v.width*f.unitsPerEm/advance),scale=size/f.unitsPerEm;
  if(!Number.isFinite(size)||size<v.min)throw problem('Shorten the '+kind+' to fit the space on this badge.',422,kind);
  let cursor=0;
  return glyphs.map(g=>{
   const x=v.x+cursor*scale;cursor+=g.advanceWidth;
   const b=g.bbox;
   if(g.path.commands.length&&(x+b.minX*scale<9||x+b.maxX*scale>v.x+v.width+1||
     v.y-b.maxY*scale<(kind==='name'?29:68)||v.y-b.minY*scale>(kind==='name'?66:89)))
     throw problem('Please shorten the '+kind+' or ask the shop for a custom proof.',422,kind);
   return {g,x,y:v.y,scale,size};
  }).filter(l=>l.g.path.commands.length);
 }
 function plan(row){
  const name=layout(row.name,'name'),title=layout(row.title,'title');
  const placed=[...name,...title];
  return {namePt:name[0].size,titlePt:title[0]?.size??null,placed};
 }
 function svgArt(row){
  const {placed}=plan(row);
  const shapes=placed.map(({g,x,y,scale})=>'<path fill="#ffffff" transform="translate('+x.toFixed(5)+' '+y.toFixed(5)+') scale('+scale.toFixed(8)+' -'+scale.toFixed(8)+')" d="'+g.path.toSVG()+'"/>').join('');
  return base.replace('<!--personalization-->',shapes);
 }
 async function pdfArt(rows,format='trim'){
  if(!['trim','bleed'].includes(format)||!rows.length||rows.length>100)throw Error('Check sample pages.');
  const source=await PDFDocument.load(masters[format],{updateMetadata:false});
  const doc=await PDFDocument.create(),margin=format==='bleed'?4.5:0;
  doc.setTitle('Locked badge artwork / '+format);doc.setProducer('Recognition Direct');
  const pages=await doc.copyPages(source,rows.map(()=>0));
  for(const [i,p] of pages.entries()){
   const h=108+2*margin;
   if(p.getWidth()!==216+margin*2||p.getHeight()!==h)throw Error('Check PDF geometry.');
   const cmds=plan(rows[i]).placed.map(l=>pathOps(l,margin,h)).join('\n');
   const saved=doc.context.register(doc.context.flateStream('q\n'));
   const stream=doc.context.flateStream('\nQ\nq\n1 1 1 rg\n'+cmds+'\nQ\n');
   // A copied page may share its stream. Keep each variable layer independent.
   const orig=p.node.get(PDFName.of('Contents'));
   p.node.set(PDFName.of('Contents'),doc.context.obj([saved,orig,doc.context.register(stream)]));
   p.setTrimBox(margin,margin,216,108);p.setBleedBox(0,0,p.getWidth(),p.getHeight());doc.addPage(p);
  }
  return Buffer.from(await doc.save({useObjectStreams:false}));
 }
 return {DESIGN,clean,plan,svgArt,pdfArt};
}

const fmt=v=>Number(v.toFixed(7)).toString();
export function pathOps({g,x,y,scale},margin,height){
  const out=['q',[scale,0,0,scale,margin+x,height-margin-y].map(fmt).join(' ')+' cm'];
  let px=0,py=0;
  for(const c of g.path.commands){
   const a=c.args;
   if(c.command==='closePath'){out.push('h');continue}
   if(c.command==='moveTo')out.push(a.join(' ')+' m');
   else if(c.command==='lineTo')out.push(a.join(' ')+' l');
   else if(c.command==='quadraticCurveTo'){
    const [cx,cy,ex,ey]=a;
    out.push([(px+2*cx)/3,(py+2*cy)/3,(ex+2*cx)/3,(ey+2*cy)/3,ex,ey].map(fmt).join(' ')+' c');
   }else if(c.command==='bezierCurveTo')out.push(a.join(' ')+' c');
   else throw Error('Unsupported glyph operation.');
   px=a.at(-2);py=a.at(-1);
  }
  out.push('f','Q');return out.join('\n');
 }
