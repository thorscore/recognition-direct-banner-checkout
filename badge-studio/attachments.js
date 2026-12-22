export const attachments = Object.freeze({
  none:    {name:'No attachment',     cents:0,   slot:false},
  lanyard: {name:'1/2 in lanyard',    cents:200, slot:true},
  magnet:  {name:'Magnetic fastener', cents:225, slot:false},
  reel:    {name:'Retractable reel',  cents:400, slot:true},
  pin:     {name:'Pin fastener',      cents:0,   slot:false},
  strap:   {name:'Strap clip',        cents:0,   slot:true}
});
export const lanyardColors = ['red','orange','yellow','green','blue','purple','black','white'];
export const colorLabel = color => color[0].toUpperCase()+color.slice(1);
export function optionLabel(key) {
  const {name,cents}=attachments[key];
  if (key==='none') return name;
  return name+(cents?' (+$'+(cents/100).toFixed(2)+')':' (included)');
}
export function mountingFields(state) {
  const attachment=state.fastener;
  return {attachment, punch:attachments[attachment].slot?'punch':'unpunched',
    lanyardColor:attachment==='lanyard'?state.lanyardColor:'blue'};
}
