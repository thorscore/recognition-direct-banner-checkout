import test from 'node:test';
import assert from 'node:assert/strict';
import {attachments,lanyardColors,mountingFields,optionLabel} from './attachments.js';
import {ATTACHMENTS,LANYARD_COLORS,UNIT_PRICES_CENTS} from '../photo-id-pilot/shared/model.mjs';
import {requiresSlot} from '../photo-id-pilot/shared/mounting.mjs';
import {slotInPixels} from '../photo-id-pilot/shared/slot-geometry.mjs';
import {newDocument,checkDocument} from '../photo-id-pilot/document.mjs';
import {lineFor} from '../photo-id/shopify.mjs';
import {limits,templates,scene,studioSlot} from '../public/badge-preview/studio.js';

const style=layout=>({layout,primary:'#112233',accent:'#345678',ink:'#123456',sub:'#435465',paper:'#ffffff',
  ...Object.fromEntries(Object.keys(limits).map(k=>[k,k.endsWith('Size')?100:0]))});

test('Studio attachment menu agrees with photo ID pricing and mounting',()=>{
  assert.deepEqual(Object.keys(attachments).sort(),Object.keys(ATTACHMENTS).sort());
  assert.deepEqual(lanyardColors,LANYARD_COLORS);
  assert.deepEqual(Object.keys(attachments).map(optionLabel),['No attachment','1/2 in lanyard (+$2.00)',
    'Magnetic fastener (+$2.25)','Retractable reel (+$4.00)','Pin fastener (included)','Strap clip (included)']);
  for(const [fastener,opt] of Object.entries(attachments)){
    assert.equal(opt.cents,UNIT_PRICES_CENTS[fastener]);
    assert.equal(opt.slot,requiresSlot(fastener));
    for(const color of fastener==='lanyard'?lanyardColors:['blue']){
      const fields=mountingFields({fastener,lanyardColor:color});
      const d={...newDocument(),studio:style('header'),...fields};
      d.people[0].copies=10;
      const {document,price}=checkDocument(d);
      assert.equal(price.subtotalCents,10*(1250+opt.cents));
      assert.equal(document.punch,opt.slot?'punch':'unpunched');
      const line=lineFor({id:'test',document:JSON.stringify(document),quantity:10,unitCents:price.unitCents,side:d.printSides});
      const attrs=Object.fromEntries(line.customAttributes.map(({key,value})=>[key,value]));
      assert.equal(attrs.Attachment,opt.name);
      assert.equal(attrs['Punched slot'],opt.slot?'Included':undefined);
      assert.equal(attrs['Lanyard color']?.toLowerCase(),fastener==='lanyard'?color:undefined);
    }
  }
  assert.equal(lineFor({id:'existing',unitCents:1250,document:JSON.stringify(newDocument())}).customAttributes.length,1);
});

test('Studio previews and print files leave room for the standard slot on every ID layout',()=>{
  const slot=slotInPixels(undefined,72);
  assert.deepEqual(studioSlot,{x:slot.x,y:slot.y,w:slot.width,h:slot.height});
  for(const layout of Object.keys(templates.id)){
    for(const ratio of [1,2,4,6]){
      const render=punched=>scene(style(layout),{name:'Sample Name'},{width:100*ratio,height:100},()=>50,punched);
      const front=render(true);
      assert.deepEqual(front.warnings,[]);
      const logo=front.logoRect;
      assert.ok(logo.y>=slot.y+slot.height+2||logo.x>=slot.x+slot.width+2||logo.x+logo.w<=slot.x-2);
      assert.equal(render(false).slot,null);
      assert.equal(front.slot,studioSlot);
    }
  }
});
