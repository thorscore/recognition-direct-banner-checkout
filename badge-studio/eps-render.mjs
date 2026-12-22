// Run the unmodified Ghostscript WebAssembly CLI against an in-memory filesystem.
// Only the pinned distribution's own loader is JavaScript. Art is binary stdin.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const width=Number(process.argv[2]),height=Number(process.argv[3]);
if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=3600))process.exit(1);
const wasm=new URL(import.meta.resolve('@wasm-zoo/ghostscript/gs-core.wasm'));
const loader=readFileSync(new URL('gs-core.js',wasm),'utf8');
const factory=runInNewContext(loader+'\ncreateGhostscriptCore',{TextEncoder,TextDecoder},
  {codeGeneration:{strings:false,wasm:true}});
const silent=()=>{};
const gs=await factory({wasmBinary:readFileSync(wasm),print:silent,printErr:silent});
const fs=gs.FS;
const source=readFileSync(0);
if(!source.length||source.length>5*1024*1024)process.exit(1);
fs.writeFile('/logo.eps',source);
let remaining=56*1024*1024;
const write=fs.write.bind(fs);
fs.write=(stream,buffer,offset,length,position,...rest)=>{
  if((remaining-=length)<0||position>56*1024*1024)throw Error('EPS output too large');
  return write(stream,buffer,offset,length,position,...rest);
};
const code=gs.callMain(['-q','-dSAFER','-dBATCH','-dNOPAUSE','-dLastPage=1',
  '-dEPSFitPage','-dFIXEDMEDIA','-g'+width+'x'+height,'-r144',
  '-sDEVICE=pngalpha','-sOutputFile=/logo.png','/logo.eps']);
if(code!==0)process.exit(1);
process.stdout.write(fs.readFile('/logo.png'));
