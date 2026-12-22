import test from 'node:test';
import assert from 'node:assert/strict';
import {limits,measureInk,scene,templates,validStudio} from '../public/badge-preview/studio.js';
import {checkDocument,newDocument} from '../photo-id-pilot/document.mjs';

const style=layout=>({layout,primary:'#152b49',accent:'#ef7711',paper:'#ffffff',ink:'#151515',sub:'#151515',
  ...Object.fromEntries(Object.keys(limits).map(k=>[k,k.endsWith('Size')?100:0]))});
const mark={width:480,height:140};
const draw=(s,punched=false,logo=mark)=>scene(s,{name:'Test Operator'},logo,t=>t.length,punched);
const backing=plan=>plan.blocks.find(block=>block.radius);

test('Logo analysis ignores transparent margins, faint edges and opaque artwork',()=>{
  const clear=[0,0,0,0],white=[255,255,255,255],black=[0,0,0,255];
  assert.equal(measureInk([...clear,...white,0,0,0,25]),1000);
  assert.equal(measureInk([...clear,...black,255,255,255,45]),0);
  assert.equal(measureInk([...clear,255,0,0,255]),213);
  assert.equal(measureInk([...white,...black]),null);
  assert.equal(measureInk(clear),null);
});

test('Transparent marks stay legible across ID layouts without covering the slot',()=>{
  for(const layout of Object.keys(templates.id))for(const punched of [false,true]){
    const darkHeader=['header','wide'].includes(layout);
    const s=style(layout);
    const old=draw(s,punched);
    assert.equal(backing(old),undefined);
    assert.deepEqual(draw({...s,logoLuma:darkHeader?1000:0},punched),old);
    const plan=draw({...s,logoLuma:darkHeader?0:1000},punched);
    const bg=backing(plan),r=plan.logoRect;
    assert.equal(bg.fill,darkHeader?s.paper:s.primary);
    assert.ok(bg.x<=r.x && bg.y<=r.y && bg.x+bg.w>=r.x+r.w && bg.y+bg.h>=r.y+r.h);
    assert.ok(bg.x>=0 && bg.x+bg.w<=plan.width && bg.y>=0 && bg.y+bg.h<plan.height);
    assert.deepEqual(plan.warnings,[]);
    if(punched)assert.ok(bg.y>plan.slot.y+plan.slot.h);
    if(layout==='side')assert.ok(bg.x>102 && bg.y+bg.h<63);
  }
});

test('Logo backing adapts to color edits and vanishes on removal',()=>{
  const s={...style('line'),logoLuma:1000};
  assert.equal(backing(draw({...s,primary:'#fafafa'})).fill,'#142033');
  assert.equal(backing(draw({...s,paper:'#131313'})),undefined);
  assert.equal(backing(draw(s,false,null)),undefined);
  assert.equal(backing(draw({...s,layout:'header',logoY:22})).fill,s.primary);
});

test('ID and name badge designs can store bounded ink measurements without changing older layouts',()=>{
  const studio={...style('side'),logoLuma:1000};
  const doc={...newDocument(),studio};
  doc.people[0].firstLine='Test Operator';
  doc.people[0].copies=10;
  const saved=checkDocument(doc);
  assert.deepEqual(saved.document.studio,studio);
  assert.equal(saved.price.subtotalCents,12500);
  for(const logoLuma of [-1,1001,0.1,null,'0'])assert.throws(()=>checkDocument({...doc,studio:{...studio,logoLuma}}));
  assert.equal(validStudio({...studio,extra:0},true),false);
  for(const layout of Object.keys(templates.name)){
    assert.equal(validStudio({...style(layout),logoLuma:1001},false),false);
    assert.equal(backing(draw({...style(layout),logoLuma:1000})).fill,studio.primary);
    assert.equal(backing(draw({...style(layout),logoLuma:0})),undefined);
    assert.equal(backing(draw(style(layout))),undefined);
  }
});
