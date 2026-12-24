import {clean,check,keys,layoutOptions,checkedLogo} from './model.mjs';
export function validateTeam(input){
 keys(input,['schema','label','options','logo','requestKey']);
 check(input.schema==='rd-plate-layout.v1'&&typeof input.requestKey==='string'&&/^[a-zA-Z0-9_-]{8,80}$/.test(input.requestKey),'Invalid layout.');
 const label=clean(input.label,60);check(label,'Name this layout first.');
 return {requestKey:input.requestKey,design:{schema:input.schema,label,options:layoutOptions(input.options),logo:checkedLogo(input.logo)}};
}
