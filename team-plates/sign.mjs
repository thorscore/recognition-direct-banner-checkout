// Final plate dimensions and drilling confirmed by the owner for both mounting options.
export const handle='custom-acrylic-desk-wall-nameplates';
export const geometry=Object.freeze({width:10,height:2,thickness:.25,x:[.5,9.5],y:1,hole:.31,cap:.51,barrel:.75,clearance:.125,safe:[.88,.125,9.12,1.875]});
export const safeZone=()=>({x:.5,y:.5,w:.824,h:.875});
export const sku='STF0112CP';
export const printRecipe=Object.freeze({
  surface:'rear',suppliedView:'front-readable',scale:1,mirrorInFile:false,mirrorAtPrinter:true,
  whiteInk:'artwork-only',clearAreas:'transparent',proofRequired:true,
  note:'Front-readable at 100%. Reverse print the back of the plate. Mirror once at the printer or RIP. White ink behind artwork only. Keep clear areas transparent.'
});
export const templateRoot=c=>'RD-10x2in-acrylic-'+c.mount;
export const mountingNote=()=> 'Keep all names, logos and images inside the dashed 8.24″ × 1.75″ area. Leave at least ⅛″ clear around each chrome cap. The rings show the holes, caps and clearance. Guides don’t print.';
export const instructions=c=>'Design the 10″ × 2″ clear acrylic '+c.mount+' nameplate as viewed from the front. Use a transparent background unless a background is requested. We print white ink behind artwork only. Keep empty spaces transparent, with no simulated checkerboard. Keep lettering and logos between 0.88″ and 9.12″ horizontally and 0.125″ and 1.875″ vertically. The hardware centers are 0.50″ and 9.50″ from the left, 1″ from the top. Keep a 0.38″ radius clear at each center. Omit the holder, wall, standoffs, guides and holes. Do not mirror the artwork.';
export function context(mount){
 if(!['desk','wall'].includes(mount))throw Error('Choose a mount.');
 const desk=mount==='desk';
 const mountText=desk?'Desk · Clear bent holder and 2 standoffs':'Wall · 2 standoffs without a holder';
 const material='¼″ clear acrylic · Full color';
 const sizeLabel='10″ wide × 2″ tall';
 return {handle,mount,field:'properties[Logo or artwork]',sizing:[10,2],sizeLabel,sku:'',orientation:'Landscape',material,mountText,double:false,radius:0,part:'',cornerText:'',opts:{mount:{value:mount,label:mountText}},
  name:desk?'Acrylic Desk Nameplate':'Acrylic Wall Nameplate',geometry,standoffs:{sku,quantity:2},holder:desk?{width:10.5,height:2.5,style:'Clear bent acrylic with rear foot'}:null,
  hint:'The dashed area and chrome caps won’t print.',preset:['YOUR NAME','Your title',''],filename:templateRoot({mount})+'-design.pdf',
  printRecipe,productionNote:mountText+' / Two '+sku+' / '+printRecipe.note+' Confirm proof approval before production.'};
}
