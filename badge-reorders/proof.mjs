import {PDFDocument,StandardFonts,rgb,moveTo,lineTo,closePath,clip,endPath,appendBezierCurve as curve,
 pushGraphicsState,popGraphicsState} from 'pdf-lib';
const color=hex=>rgb(...hex.match(/../g).map(s=>parseInt(s,16)/255));
const navy=color('102844'),teal=color('056e66'),soft=color('516579'),blue=color('2448b1'),paper=color('f1f6fa');
function roundCorners(page,x,y,w,h,r){
 const l=x,t=y+h,b=y,a=x+w,k=.55228475*r;
 page.pushOperators(pushGraphicsState(),moveTo(l+r,b),lineTo(a-r,b),curve(a-r+k,b,a,b+r-k,a,b+r),
  lineTo(a,t-r),curve(a,t-r+k,a-r+k,t,a-r,t),lineTo(l+r,t),curve(l+r-k,t,l,t-r+k,l,t-r),
  lineTo(l,b+r),curve(l,b+r-k,l+r-k,b,l+r,b),closePath(),clip(),endPath());
}
export async function reviewPdf({pdfArt,inspectRoster,company,proofSpec},rows){
 const {people,quantity,revision}=inspectRoster(rows);
 const src=await PDFDocument.load(await pdfArt(people,'trim'),{updateMetadata:false});
 const proof=await PDFDocument.create();
 // Copy the shared print color profiles just once on multi-name team proofs.
 const faces=proofSpec?await proof.embedPages(src.getPages()):null;
 const reg=await proof.embedFont(StandardFonts.Helvetica),bold=await proof.embedFont(StandardFonts.HelveticaBold);
 const label=revision.slice(0,10).toUpperCase(),pages=Math.ceil(people.length/6);
 proof.setTitle('Badge proof '+label);proof.setAuthor('Recognition Direct');
 proof.setSubject('Review only. No production authorization, order or payment.');
 for(let n=0;n<pages;n++){
  const page=proof.addPage([612,792]);
  const title=(t,x,y,size=11,col=navy,font=reg)=>page.drawText(t,{font,x,y,size,color:col});
  const toRight=(t,right,y,size,col,font=reg)=>title(t,right-font.widthOfTextAtSize(t,size),y,size,col,font);
  const rule=(y,thickness=.75,col=color('c5d3df'))=>page.drawLine({start:{x:42,y},end:{x:570,y},thickness,color:col});
  title('RECOGNITION DIRECT',42,747,11,blue,bold);
  toRight('BADGE PROOF  /  FOR REVIEW ONLY',570,747,9,teal,bold);rule(733,1.5,blue);
  const headlineSize=proofSpec?Math.min(28,344/bold.widthOfTextAtSize(company,1)):28;
  title(company,42,694,headlineSize,navy,bold);
  toRight(quantity+' badge'+(quantity===1?'':'s')+'   /   '+people.length+' name'+(people.length===1?'':'s'),570,696,12,teal,bold);
  title(proofSpec?.line1??'3 × 1½ in. full-color badges   ·   Clear epoxy dome   ·   Magnetic fastener',42,670,11.5);
  title(proofSpec?.line2??'Frameless 1/16 in. base   ·   1/8 in. rounded corners   ·   Front view at actual size',42,652,10.5,soft);
  for(let i=n*6;i<Math.min((n+1)*6,people.length);i++){
   const pos=i-n*6,col=pos%2,row=Math.floor(pos/2),x=42+col*272,y=478-row*169;
   const bg=faces?faces[i]:await proof.embedPage(src.getPage(i)),w=216,h=108;
   page.drawRectangle({x,y,width:256,height:152,color:paper});
   roundCorners(page,x+20,y+33,w,h,proofSpec?.radius??9);
   if(proofSpec?.whiteFace)page.drawRectangle({x:x+20,y:y+33,width:w,height:h,color:rgb(1,1,1)});
   page.drawPage(bg,{x:x+20,y:y+33,width:w,height:h});page.pushOperators(popGraphicsState());
   title('Badge '+String(i+1).padStart(2,'0'),x+20,y+12,10,soft,bold);
   toRight(people[i].copies+(people[i].copies===1?' copy':' copies'),x+236,y+12,10,teal,bold);
  }
  rule(121);title('Review names, titles and quantities before approving the proof.',42,100,11.2,navy,bold);
  title('Printed at 100%, each face measures 3 × 1½ in. Approval is required before printing.',42,81,10,soft);
  rule(64);title('Artwork reference '+label,42,44,9.5,soft,bold);toRight('Page '+(n+1)+' of '+pages,570,44,9.5,soft);
 }
 return Buffer.from(await proof.save({useObjectStreams:false}));
}
