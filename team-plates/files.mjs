import {PDFDocument,PDFName,rgb,StandardFonts} from 'pdf-lib';
import {digest,check} from './model.mjs';
const ink=color=>rgb(...color.slice(1).match(/../g).map(n=>parseInt(n,16)/255));
const label=i=>String(i+1).padStart(3,'0');
export const filename=(plan,i)=>'RD-'+plan.layout.mount+'-10x2-'+label(i)+'-x'+plan.people[i].copies+'.pdf';
function pageFor(doc,width,height){
 const p=doc.addPage([width,height]);
 p.setCropBox(0,0,width,height);p.setTrimBox(0,0,width,height);p.setArtBox(0,0,width,height);
 return p;
}
async function base(plan,kind){
 const d=await PDFDocument.create();
 d.setTitle('Recognition Direct | '+kind+' | 10 x 2 in | '+plan.layout.mount);
 d.setSubject(kind==='Proof'?'Customer proof only. Review every employee before approving.':plan.ctx.productionNote);
 d.setCreator('Recognition Direct · Acrylic nameplates');
 d.catalog.getOrCreateViewerPreferences().setPrintScaling('None');
 if(plan.revision){
  const when=new Date(plan.created);
  d.setCreationDate(when);d.setModificationDate(when);
  d.setKeywords(['10x2','Revision '+plan.revision,plan.id]);
 }
 if(plan.art?.printVector){
  const [form]=await d.embedPdf(plan.art.printVector,[0]);
  return [d,{form}];
 }
 return [d,plan.art?await d.embedPng(plan.art.png):null];
}
function artwork(page,scene,img,x=0,y=0){
 if(img){
  const a=scene.art,placement={x:x+a.x,y:y+144-a.y-a.h,width:a.w,height:a.h};
  if(img.form)page.drawPage(img.form,placement);else page.drawImage(img,placement);
 }
 for(const item of scene.items)page.drawSvgPath(item.d,{x,y:y+144,scale:1,color:ink(item.color)});
}
export async function proof(plan){
 const [d,img]=await base(plan,'Proof'),font=await d.embedFont(StandardFonts.Helvetica),bold=await d.embedFont(StandardFonts.HelveticaBold);
 for(const [i,person]of plan.people.entries()){
  const p=pageFor(d,792,418);
  const say=(str,x,y,size=11,heading=false,color='#1b3559')=>p.drawText(str,{x,y,size,font:heading?bold:font,color:ink(color)});
  say('RECOGNITION DIRECT    /    CUSTOMER PROOF',36,375,11,true,'#2b4db6');
  say('Plate '+(i+1)+' of '+plan.people.length,663,375,11,true);
  say((plan.layout.mount==='desk'?'Desk nameplate with clear holder':'Wall nameplate without holder')+'   /   '+person.copies+(person.copies===1?' copy':' copies'),36,336,19,true);
  say('10 x 2 in. clear acrylic   |   Front view   |   Two polished chrome standoffs',36,313);
  p.drawRectangle({x:36,y:140,width:720,height:144,color:ink('#f3f7fa'),borderWidth:.85,borderColor:ink('#aebfcf')});
  for(const x of [72,720])p.drawCircle({x,y:212,size:.255*72,color:ink('#c2ccd6'),borderWidth:1,borderColor:ink('#8b99ab')});
  artwork(p,plan.sc[i],img,36,140);
  say('Please check every name, title, logo and copy count.',36,104,13,true);
  say('The pale background and silver hardware show placement only. Clear areas stay transparent.',36,81);
  say('We print the back with white behind the artwork. The finished plate reads from the front.',36,65);
  say('CUSTOMER PROOF   /   REVIEW ONLY   /   DO NOT PRINT',36,29,9,true,'#416098');
  say('Group '+plan.id.slice(0,10)+(plan.revision?'   /   Rev '+plan.revision:''),560,29,9);
 }
 return Buffer.from(await d.save());
}
export async function platePdf(plan,i){
 check(Number.isInteger(i)&&i>=0&&i<plan.people.length,'Unknown nameplate.',404);
 const [d,img]=await base(plan,'Plate '+label(i));
 const p=pageFor(d,720,144);
 artwork(p,plan.sc[i],img);
 const pdf=Buffer.from(await d.save());
 check(pdf.length<=5*1024*1024,'Your finished plate PDF is over 5 MB. Try a smaller logo.');
 return pdf;
}
