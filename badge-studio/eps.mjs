import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// Only accept encapsulated artwork with a finite bounding box, including
// Windows EPS with a separate TIFF/WMF preview. Never use that thumbnail.
export function epsSource(bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length<20||bytes.length>5*1024*1024)return null;
  let ps=bytes;
  if(bytes.readUInt32BE(0)===0xc5d0d3c6){
    const start=bytes.readUInt32LE(4),size=bytes.readUInt32LE(8);
    if(start<30||!size||start+size>bytes.length)return null;
    ps=bytes.subarray(start,start+size);
  }
  const header=ps.subarray(0,65536).toString('latin1');
  if(!/^%!PS-Adobe-\d+(?:\.\d+)?[ \t]+EPSF-\d+(?:\.\d+)?[ \t]*[\r\n]/.test(header))return null;
  const line=/^%%BoundingBox:[ \t]*([^\r\n]{1,128})/m;
  let box=header.match(line)?.[1]?.trim();
  if(box==='(atend)'){
    const tail=ps.subarray(-65536).toString('latin1');
    box=tail.slice(tail.lastIndexOf('%%BoundingBox:')).match(line)?.[1]?.trim();
  }
  if(!box||!/^[-+.\d \t]+$/.test(box))return null;
  const dims=box.split(/\s+/).map(Number);
  if(dims.length!==4||!dims.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6))return null;
  const w=dims[2]-dims[0],h=dims[3]-dims[1];
  if(w<=0||h<=0||Math.max(w/h,h/w)>200)return null;
  const scale=3600/Math.max(w,h);
  return {ps,width:Math.round(w*scale),height:Math.round(h*scale)};
}

const cli=fileURLToPath(new URL('./eps-render.mjs',import.meta.url));
export function epsArtwork(bytes){
  const source=epsSource(bytes);
  if(!source)throw Error('Invalid EPS');
  const {ps,width,height}=source;
  return new Promise((resolve,reject)=>{
    // Fixed CLI, no shell or inherited credentials. One short-lived WebAssembly
    // process per file, with separate bounds for JS, linear memory and output.
    const child=execFile(process.execPath,[
      '--wasm-max-mem-pages=2048','--max-old-space-size=96',cli,String(width),String(height)
    ],{env:{},windowsHide:true,timeout:15000,killSignal:'SIGKILL',encoding:'buffer',maxBuffer:54*1024*1024},
    (error,normalized)=>{
      if(error||normalized.length<33||normalized.readUInt32BE(0)!==0x89504e47||
         normalized.readUInt32BE(16)!==width||normalized.readUInt32BE(20)!==height){
        reject(Error('Invalid EPS rendering'));
      }else resolve({normalized,width,height});
    });
    child.stdin.on('error',()=>child.kill('SIGKILL'));
    child.stdin.end(ps);
  });
}
