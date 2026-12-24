// One-shot worker. Only input bytes and the file kind enter this process.
// Convert EPS/PDF in the shop's existing pinned in-memory GS worker environment.
// SVG input can only use static vector shapes. All unsupported artwork fails visibly.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import PDFKit from 'pdfkit';
import drawSvg from 'svg-to-pdfkit';

import {PDFDocument} from 'pdf-lib';
import {createCanvas,Path2D,DOMMatrix,ImageData} from '@napi-rs/canvas';
const shop=createRequire(new URL('../../server.mjs',import.meta.url));
const sharp=shop('sharp');
const input=readFileSync(0),ext=process.argv[2];
const guard=b=>{if(!b)throw Error('Unsupported artwork')};
guard(input.length>0&&input.length<=5*1024*1024);
const svg=async()=>{
 const {JSDOM}=await import('jsdom');
 const str=input.toString('utf8');
 guard(!/<!DOCTYPE|<!ENTITY|<\?|url\s*\(|javascript:|@import|@font|data:|https?:\/\/(?!www\.w3\.org)/i.test(str.replace(/^\s*<\?xml[^?]*\?>/,'')));
 const doc=new JSDOM(str,{contentType:'image/svg+xml'}).window.document;
 const root=doc.documentElement;
 guard(root.localName==='svg'&&doc.querySelectorAll('*').length<=8000);
 for(const e of doc.querySelectorAll('*')){
  guard(['svg','title','desc','g','path','rect','circle','ellipse','line','polygon','polyline'].includes(e.localName));
  for(const a of e.attributes)guard(!/^(on|href|src|xml:base)|:href/i.test(a.name)&&!/url\s*\(|javascript:|data:|@import/i.test(a.value));
 }
 const vb=(root.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
 const num=n=>Number((root.getAttribute(n)||'').replace(/px$/,''));
 const w=num('width')||vb[2],h=num('height')||vb[3];
 guard(w>0&&h>0&&Number.isFinite(w+h)&&w/h<=100&&h/w<=100);
 const scale=600/Math.max(w,h),width=w*scale,height=h*scale;
 if(!root.hasAttribute('viewBox'))root.setAttribute('viewBox','0 0 '+w+' '+h);
 root.setAttribute('width',String(width));root.setAttribute('height',String(height));
 const d=new PDFKit({autoFirstPage:false,compress:true,info:{Title:'Outlined customer logo'}});
 const chunks=[];const complete=new Promise((ok,fail)=>{d.on('data',c=>chunks.push(c));d.on('end',()=>ok(Buffer.concat(chunks)));d.on('error',fail)});
 d.addPage({size:[width,height],margin:0});
 const fail=()=>{throw Error('Unrecognized SVG feature')};
 drawSvg(d,root.outerHTML,0,0,{width,height,assumePt:true,warningCallback:fail,imageCallback:fail,documentCallback:fail,fontCallback:fail});
 d.end();return complete;
};
async function viaGS(){
 if(ext==='pdf'){
  const src=await PDFDocument.load(input,{updateMetadata:false});
  guard(src.getPageCount()===1&&!src.isEncrypted&&src.getPage(0).getWidth()<30000&&src.getPage(0).getHeight()<30000);
 }
 const wasm=shop.resolve('@wasm-zoo/ghostscript/gs-core.wasm');
 const js=readFileSync(wasm.replace(/\.wasm$/,'.js'),'utf8');
 const factory=runInNewContext(js+'\ncreateGhostscriptCore',{TextEncoder,TextDecoder},{codeGeneration:{strings:false,wasm:true}});
 const silent=()=>{},gs=await factory({wasmBinary:readFileSync(wasm),print:silent,printErr:silent});
 const f=gs.FS,write=f.write.bind(f);let remain=40*1024*1024;
 f.write=(stream,b,off,len,pos,...rest)=>{guard((remain-=len)>=0&&!(pos>40*1024*1024));return write(stream,b,off,len,pos,...rest)};
 f.writeFile('/input.'+ext,input);
 const code=gs.callMain(['-q','-dSAFER','-dBATCH','-dNOPAUSE','-dPDFSTOPONERROR','-dLastPage=2',
  '-dNoOutputFonts=true','-dShowAnnots=false','-dPreserveAnnots=false','-dPreserveMarkedContent=false',
  '-sDEVICE=pdfwrite','-dAutoRotatePages=/None',ext==='eps'?'-dEPSCrop':'-dUseCropBox','-sOutputFile=/art.pdf','/input.'+ext]);
 guard(code===0);return Buffer.from(f.readFile('/art.pdf'));
}
async function run(){
 let pdf=null,png,kind='raster';
 if(['png','jpeg','jpg'].includes(ext)){
  const im=sharp(input,{limitInputPixels:32000000,failOn:'error',pages:1});
  const m=await im.metadata();guard(['jpeg','png'].includes(m.format)&&(!m.pages||m.pages===1));
  png=await im.rotate().resize({width:1240,height:1000,fit:'inside',withoutEnlargement:true}).ensureAlpha().png().toBuffer();
 }else{
  guard(['svg','eps','pdf'].includes(ext));
  pdf=ext==='svg'?await svg():await viaGS();
  guard(pdf.length>0&&pdf.length<5*1024*1024);
  Object.assign(globalThis,{DOMMatrix,Path2D,ImageData});
  const {getDocument,OPS}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc=await getDocument({data:new Uint8Array(pdf),isEvalSupported:false,disableFontFace:true,stopAtErrors:true,maxImageSize:24000000,useSystemFonts:false}).promise;
  guard(doc.numPages===1);
  const p=await doc.getPage(1),viewport=p.getViewport({scale:1});
  guard(viewport.width>0&&viewport.height>0&&viewport.rotation===0);
  const scale=Math.min(1240/viewport.width,1000/viewport.height);
  const w=Math.round(viewport.width*scale),h=Math.round(viewport.height*scale);guard(w>4&&h>4);
  const ops=await p.getOperatorList();
  guard(!ops.fnArray.some(n=>[OPS.showText,OPS.showSpacedText,OPS.setFont].includes(n)));
  const hasImages=ops.fnArray.some(n=>[OPS.paintImageXObject,OPS.paintInlineImageXObject,OPS.paintImageMaskXObject,OPS.paintImageXObjectRepeat,OPS.paintImageMaskXObjectRepeat,OPS.paintSolidColorImageMask].includes(n));
  const hasVectors=ops.fnArray.some(n=>[OPS.constructPath,OPS.shadingFill,OPS.stroke,OPS.fill,OPS.eoFill].includes(n));
  kind=hasImages?(hasVectors?'mixed':'raster'):'vector';
  const canvas=createCanvas(w,h);
  await p.render({canvasContext:canvas.getContext('2d'),viewport:p.getViewport({scale}),background:'rgba(0,0,0,0)'}).promise;
  png=canvas.toBuffer('image/png');await doc.destroy?.();
  // A bitmap-only PDF with a soft mask can composite differently over clear
  // acrylic and a shaded proof. Use one transparent image for both surfaces.
  // Keep every PDF with paths as a PDF Form XObject at its original precision.
  if(kind==='raster')pdf=null;
 }
 guard(png.length<=4*1024*1024);
 const pixels=await sharp(png).ensureAlpha().raw().toBuffer();guard(pixels.some((a,i)=>i%4===3&&a>0));
 process.stdout.write(JSON.stringify({preview:png.toString('base64'),embedded:pdf?.toString('base64'),kind}));
}
run().catch(e=>{process.exitCode=1});
