import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {MAX_UNITS,PRODUCT,MARKER,eligibleCart,validQuote,launchAllowed,buildProductionPack} from '../tumbler-private/native-client.mjs';
import {LAUNCH_MAX_UNITS,launchControl} from '../tumbler-private/launch.mjs';
import {variants} from '../tumbler-private/variants.mjs';
import {fixture,actor,policyPdf} from './tumbler-private-fixture.mjs';
import {sha,readStoredArchive} from '../tumbler-private/workflow.mjs';

const line=(quantity,productId=PRODUCT)=>({product_id:productId,quantity,properties:{_rd_tumbler_preview:MARKER,'Production originals':'https://cdn.shopify.com/s/files/1/production.zip',_rd_original_pack_sha256:'a'.repeat(64)}});
const cart=items=>({currency:'USD',items});

test('one/two pilot accepts two colors but rejects aggregate excess and mixed carts without mutating them',()=>{
 assert.equal(MAX_UNITS,2);assert.equal(LAUNCH_MAX_UNITS,2);
 for(const items of [[line(1)],[line(2)],[line(1),line(1)]])assert.equal(eligibleCart(cart(items),{production:true}).ok,true);
 for(const items of [[line(3)],[line(4)],[line(2),line(1)],[line(1),line(1,'other-product')]]){const data=cart(items),before=structuredClone(data);assert.equal(eligibleCart(data,{production:true}).ok,false);assert.deepEqual(data,before);}
 for(const quantity of [0,1.5,-1])assert.equal(eligibleCart(cart([line(quantity)])).ok,false);
});

test('price validation cannot admit a third tumbler through a matching price response',()=>{
 for(const quantity of [1,2])assert.equal(validQuote({unitPrice:23,totalPrice:23*quantity},quantity,2300),true);
 for(const quantity of [3,4])assert.equal(validQuote({unitPrice:23,totalPrice:23*quantity},quantity,2300),false);
});

test('customer activation requires the two-unit server contract as well as both existing launch gates',()=>{
 const status={enabled:true,productId:PRODUCT,version:'20oz-v1',maxUnits:2};
 assert.equal(launchAllowed({role:'main'},true,status),true);
 assert.equal(launchAllowed({role:'main'},true,{...status,maxUnits:4}),false);
 assert.equal(launchAllowed({role:'main'},true,{...status,maxUnits:undefined}),false);
 assert.equal(launchAllowed({role:'main'},false,status),false);
 assert.equal(launchAllowed({role:'main'},true,{...status,enabled:false}),false);
});

test('server staging keeps launch disabled and limits new admissions to one or two',()=>{
 const db=new DatabaseSync(':memory:'),env={},control=launchControl({db,env,variants});
 assert.equal(control.status().enabled,false);assert.equal(control.status().maxUnits,2);assert.equal(control.status().markupCents+control.status().handlingCents,0);
 env.TUMBLER_20OZ_LAUNCH_ENABLED='true';assert.equal(control.status().enabled,false);control.set(true);
 for(const quantity of [1,2])assert.equal(control.admit({sku:'LTM7252',quantity,email:'pilot@example.com'}).quantity,quantity);
 for(const quantity of [3,4,0,1.5])assert.throws(()=>control.admit({sku:'LTM7252',quantity,email:'pilot@example.com'}),/SCOPE_INVALID/);
 control.set(false);assert.equal(control.status().enabled,false);db.close();
});

test('one/two archives retain original bytes and proof hold, while oversized pilot archives are rejected',async()=>{
 const original=Buffer.from('SYNTHETIC PILOT ORIGINAL ARTWORK'),input={configurationId:'00000000-0000-4000-8000-000000000010',variantId:'67837135421736',sku:'LTM7252',color:'Black',unitCents:2300,artwork:new File([original],'pilot-sample.svg'),limitedLaunch:true};
 for(const quantity of [1,2]){const pack=await buildProductionPack({...input,quantity});assert.equal(pack.manifest.quantity,quantity);assert.equal(pack.manifest.productionReleaseAllowed,false);assert.equal(pack.manifest.proofRequired,true);const entries=readStoredArchive(Buffer.from(await pack.file.arrayBuffer()));assert.deepEqual(entries.get('originals/logo/pilot-sample.svg'),original);}
 for(const quantity of [3,4])await assert.rejects(buildProductionPack({...input,quantity}),/Invalid private production configuration/);
});

test('simulated two-tumbler shipping and free pickup preserve originals through proof approval',async t=>{
 for(const pickup of [false,true]){const f=await fixture(await fs.mkdtemp(join(os.tmpdir(),'rd-two-unit-pilot-')),{pickup});t.after(()=>f.close());
  if(!pickup){f.order.shippingCents=1154;f.order.totalCents=f.order.captureCents=f.order.subtotalCents+f.order.shippingCents+f.order.taxCents;}
  const {jobIds:[id]}=await f.paid();const job=f.workflow.job(id);assert.equal(job.shippingCents,pickup?0:1154);assert.equal(job.markupCents+job.handlingCents,0);
  const prepared=await f.workflow.attachProof(actor,id,policyPdf),sent=await f.workflow.sendProof(actor,id,policyPdf,'sample@example.com');await f.workflow.approve({jobId:id,token:sent.token,revision:prepared.revision,digest:prepared.sha256,checked:true});
  const packet=await f.workflow.productionPacket(actor,id);assert.equal(packet.productionReleaseAllowed,false);assert.equal(packet.delivery.method,pickup?'PICK_UP':'SHIP');assert.equal(packet.originals.length,2);assert.equal(packet.originals[0].sha256,sha(f.record.originals[0].bytes));assert.equal(packet.archiveSha256,sha(f.archive));
 }
});
