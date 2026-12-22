import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {studio} from './routes.mjs';
import {epsSource} from './eps.mjs';
import {createPhotoOrderStore} from '../photo-id/store.mjs';
import {normalizeArtwork} from '../photo-id-pilot/artwork.mjs';
import {limits,scene} from '../public/badge-preview/studio.js';
import {validateBadgeLogo} from '../public/badge-preview/logo-validation.js';

const eps=Buffer.from('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 10 20 210 120\n%%EndComments\n1 0 0 setrgbcolor 50 40 120 60 rectfill\nshowpage\n%%EOF\n');
const type='application/postscript';
const logo={role:'logo',filename:'shape.EPS',type,bytes:eps};
const style={layout:'rule',primary:'#112233',accent:'#cdcdcd',ink:'#112233',sub:'#112233',paper:'#ffffff',
  ...Object.fromEntries(Object.keys(limits).map(k=>[k,k.endsWith('Size')?100:0]))};

test('Fitted PDF logo at a fractional pixel boundary can reach review',()=>{
  const plan=scene(style,{name:'Test Person'},{width:1600,height:733},v=>v.length);
  assert.deepEqual(plan.warnings,[]);
  assert.ok(scene({...style,logoY:-1},{name:'Test Person'},{width:1600,height:733},v=>v.length).warnings.length);
});

test('Plain and binary EPS use their actual artwork, never the embedded bitmap',async()=>{
  const header=Buffer.alloc(30);
  header.writeUInt32BE(0xc5d0d3c6);
  header.writeUInt32LE(30,4);
  header.writeUInt32LE(eps.length,8);
  assert.deepEqual(epsSource(Buffer.concat([header,eps,Buffer.from('preview')])).ps,eps);
  assert.equal(epsSource(header),null);
  assert.equal(epsSource(Buffer.from('%!PS-Adobe-3.0\n%%BoundingBox: 0 0 2 2\n')),null);
  assert.equal(epsSource(Buffer.from(eps.toString().replace('210 120','0 0'))),null);
  assert.throws(()=>validateBadgeLogo(new Blob([Buffer.alloc(5*1024*1024+1)],{type})));
  validateBadgeLogo(new Blob([eps],{type}));
  await assert.rejects(normalizeArtwork({...logo,role:'portrait'}),e=>e.code==='USE_JPG_PNG_WEBP');
  await assert.rejects(normalizeArtwork({...logo,bytes:Buffer.from('not eps')}),e=>e.code==='VECTOR_EXPORT_REQUIRED');
});

test('ID job keeps the exact EPS download private and prints transparent artwork',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const owner={owner:'a'.repeat(64),email:'name@example.test',staff:false};
  const store=createPhotoOrderStore({db,base:'https://example.test',shopify:{configured:false}});
  const job=store.create(owner);
  const saved=await store.upload(owner,job.id,logo);
  assert.equal(saved.previewKind,'eps');
  assert.deepEqual([saved.width,saved.height],[3600,1800]);
  assert.throws(()=>store.original(owner,saved.id),e=>e.code==='PHOTO_STAFF_REQUIRED');
  const original=store.original({...owner,staff:true},saved.id);
  assert.match(original.filename,/\.eps$/);
  assert.deepEqual(original.bytes,eps);
  const image=await sharp(store.image(owner,saved.id)).ensureAlpha().raw().toBuffer();
  assert.equal(image[3],0);
  assert.equal(image[image.length/2+450*4+3],255);
  job.document.logo=saved.id;
  job.document.studio={...style,layout:'line',logoLuma:213};
  job.document.people[0].firstLine='Test Person';
  const pdf=await store.preview(owner,job.id,job.document);
  assert.equal(pdf.subarray(0,4).toString(),'%PDF');
});

test('Temporary logo preview accepts only same-origin vectors, returns a non-cacheable image',async t=>{
  const server=createServer((req,res)=>studio(req,res,new URL(req.url,origin)));
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const origin='http://127.0.0.1:'+server.address().port;
  t.after(()=>server.close());
  const send=(body,extra={})=>fetch(origin+'/badge-studio/vector-preview',{method:'POST',body,
    headers:{origin,'X-Badge-Preview':'logo','Content-Type':type,...extra}});
  assert.equal((await send(eps,{origin:'https://other.example'})).status,403);
  assert.equal((await send(eps,{'Content-Type':'text/plain'})).status,415);
  assert.equal((await send('invalid data')).status,422);
  const response=await send(eps);
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.equal(response.headers.get('content-type'),'image/png');
  const info=await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  assert.deepEqual([info.width,info.height],[900,450]);
});
