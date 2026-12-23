import {parseMountPattern} from './aluminum-options.mjs';

export const products = Object.freeze({
  foamcore: {title:'Foam board sign', material:'3/16_foamcore', short:48, label:'3/16″ white foam board'},
  'pvc-board': {title:'PVC board sign', material:'1/8in_pvc', short:48, label:'1/8″ white PVC'},
  magnets: {title:'Car magnet', material:'30mil_matte_magnet', short:36, label:'30 mil matte magnet'}
});
export const supported = handle => Object.hasOwn(products,handle);
export const minMessage = 'Minimum size is 6 in. wide × 6 in. high (0.5 ft on each side).';
export const mountingChoices = Object.freeze({'0':'No grommets', C:'Grommets at all four corners', CT:'Grommets at the top two corners', custom_grommets:'Custom grommets'});

export function inches(handle, width, height, units) {
  if(!supported(handle)) throw Error('Choose a product.');
  if(!['inches','feet'].includes(units)) throw Error('Choose inches or feet.');
  const values=[width,height].map(x=>Number(x)*(units==='feet'?12:1));
  if(!values.every(v=>Number.isFinite(v)&&v>=6)) throw Error(minMessage);
  const limit=products[handle].short;
  if(Math.min(...values)>limit||Math.max(...values)>96)throw Error('The short side can be up to '+limit+' in. and the long side up to 96 in.');
  return values;
}
export function readPlacement(handle,values,span) {
  const {grommet:style,grommet_CUSTOM_VALUE:spec}=values;
  if(handle!=='pvc-board') {
    if(style!==undefined||spec!==undefined)throw Error('Remove mounting options for this product.');
    return null;
  }
  if(typeof style!=='string'||!Object.hasOwn(mountingChoices,style)) throw Error('Choose one of the available PVC grommet options.');
  if(style==='custom_grommets')return parseMountPattern('G',style,spec,span);
  if(spec!=null&&spec!=='')throw Error('Choose the grommet option again to clear the old placement.');
  return null;
}
export function boardMagnetOptions(handle,values,width,height,units) {
  if(!supported(handle))return {};
  const [span]=inches(handle,width,height,units);
  if(values.material!==products[handle].material||values.print!=='uv') throw Error('Choose the listed material and print finish.');
  if(handle==='magnets'){
    if(values.sides!=null&&values.sides!=='1')throw Error('Car magnets are printed on the front only.');
    if(!['R','S'].includes(values.cornerstyle))throw Error('Choose straight or ½-inch rounded corners.');
  }else{
    if(!['1','2'].includes(values.sides)||values.cornerstyle!=null)throw Error('Choose one or two printed sides for the board.');
  }
  const location=readPlacement(handle,values,span);
  return location?{pvcMounting:location}:{};
}
