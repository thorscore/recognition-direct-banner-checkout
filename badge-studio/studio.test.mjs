import test from 'node:test';
import assert from 'node:assert/strict';
import {templates,limits,validStudio,scene} from '../public/badge-preview/studio.js';
import {draftInput,normalizeDraft,initialDraft,priceDraft} from '../badge-designer/model.mjs';
import {newDocument,checkDocument} from '../photo-id-pilot/document.mjs';
import {cardPdf} from '../photo-id-pilot/pdf.mjs';

const style=layout=>({layout,primary:'#225588',accent:'#f08811',ink:'#112233',sub:'#334455',paper:'#ffffff',
  ...Object.fromEntries(Object.keys(limits).map(k=>[k,k.endsWith('Size')?100:0]))});
test('Studio settings survive name badge checkout and preserve pricing',()=>{
  for(const layout of Object.keys(templates.name)){
    const draft={...initialDraft('duets'),stockColor:'white',size:'1-5x3',quantity:10,people:[{name:'Test Example',title:'Assistant Treatment Coordinator',copies:10}],studio:style(layout)};
    const saved=draftInput(normalizeDraft(draft));
    assert.deepEqual(saved.studio,draft.studio);
    assert.equal(priceDraft(saved).totalCents,9750);
    assert.throws(()=>normalizeDraft({...draft,studio:{...draft.studio,logoX:600}}));
    assert.throws(()=>normalizeDraft({...draft,family:'standard'}));
  }
});
test('Photo studio settings are bounded, render on the proof and require real portrait files',async()=>{
  for(const layout of Object.keys(templates.id)){
    const doc={...newDocument(),studio:style(layout)};
    doc.people[0].firstLine='Example Name';doc.people[0].copies=10;
    assert.equal(checkDocument(doc).price.subtotalCents,12500);
    assert.throws(()=>checkDocument(doc,{complete:true}));
    assert.throws(()=>checkDocument({...doc,studio:style('rule')}));
    assert.equal((await cardPdf(doc,new Map())).subarray(0,4).toString(),'%PDF');
    assert.equal(validStudio({...doc.studio,primary:'blue'},true),false);
  }
});
test('Out-of-bounds logos and text get a review warning',()=>{
  assert.ok(scene({...style('header'),logoX:-50},{name:'One'}, {width:300,height:45},v=>v.length).warnings.length);
  assert.ok(scene(style('band'),{name:'Very long'},null,()=>900).warnings.length);
});
