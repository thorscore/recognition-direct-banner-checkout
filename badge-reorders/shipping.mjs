import {address} from '../shipping/checkout-shipping.mjs';
import {CONTIGUOUS_US_STATES} from '../shipping/standard-order-recovery.mjs';
export const problem=(text,status=422,field='')=>Object.assign(new Error(text),{status,field,safe:true});

export const states=Object.freeze([...CONTIGUOUS_US_STATES].sort());
const labels={address1:'street address',address2:'apartment or suite',city:'city',provinceCode:'state',zip:'ZIP code',countryCode:'country'};
const scope='Standard shipping is available in the lower 48 states and Washington, DC.';
export function shipAddress(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!Object.hasOwn(labels,k)))
  throw problem('Check the shipping address.');
 const out={};
 for(const k of Object.keys(labels)){
  const v=k==='address2'&&!Object.hasOwn(raw,k)?'':raw[k];
  if(typeof v!=='string'||v.length>200||/[\p{C}\p{Zl}\p{Zp}<>]/u.test(v)||(!v.trim()&&k!=='address2'))
   throw problem('Enter a valid '+labels[k]+'.',422,k);
  out[k]=v.trim().replace(/ +/g,' ');
 }
 out.provinceCode=out.provinceCode.toUpperCase();
 out.countryCode=out.countryCode.toUpperCase();
 if(out.countryCode!=='US'||!CONTIGUOUS_US_STATES.has(out.provinceCode))throw problem(scope,422,'provinceCode');
 if(!/^\d{5}(-\d{4})?$/.test(out.zip)||out.zip.startsWith('00000'))throw problem('Enter a 5-digit ZIP code or ZIP+4.',422,'zip');
 return address(out);
}
export const sameShipTo=(a,b)=>Object.keys(labels).every(k=>(a[k]??'')===(b[k]??''));
