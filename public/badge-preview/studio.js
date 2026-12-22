// All geometry uses points, from the upper left of the cut card.
export const templates = {
  id: {header:'Color header', wide:'Wide header', side:'Portrait panel', line:'Light header', split:'Two-tone edge'},
  name: {rule:'Fine divider', band:'Title band', double:'Double accent', edge:'Two-tone edge', base:'Bottom accent'}
};
export const limits = {logoSize:[35,140],nameSize:[65,135],titleSize:[65,135],logoX:[-50,50],logoY:[-30,30],nameX:[-45,45],nameY:[-30,30],titleX:[-45,45],titleY:[-30,30]};
export function validStudio(s,id) {
  const colors=['primary','accent','ink','sub','paper'];
  return !!s && typeof s==='object' && !Array.isArray(s) &&
    typeof s.layout==='string' && Object.hasOwn(id?templates.id:templates.name,s.layout) &&
    colors.every(k=>typeof s[k]==='string' && /^#[0-9a-f]{6}$/i.test(s[k])) &&
    Object.entries(limits).every(([k,[a,b]])=>Number.isInteger(s[k])&&s[k]>=a&&s[k]<=b) &&
    (!Object.hasOwn(s,'logoLuma') || (Number.isInteger(s.logoLuma) && s.logoLuma>=0 && s.logoLuma<=1000)) &&
    Object.keys(s).length===colors.length+Object.keys(limits).length+1+Number(Object.hasOwn(s,'logoLuma'));
}
// Store the measured logo ink with new ID and vector logo designs. Older approved proofs retain their geometry.
const channel=Array.from({length:256},(_,v)=>v<=10?v/3294.6:((v/255+.055)/1.055)**2.4);
const luma=(r,g,b)=>.2126*channel[r]+.7152*channel[g]+.0722*channel[b];
const surfaceLuma=hex=>luma(...hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)));
const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
export function measureInk(rgba){
  // Ignore clear margins and weight antialiased edges by coverage.
  const histogram=new Uint32Array(1001);
  let weight=0,clear=0;
  for(let i=0;i<rgba.length;i+=4){
    const alpha=rgba[i+3];
    if(alpha<24){clear++;continue;}
    histogram[Math.round(luma(rgba[i],rgba[i+1],rgba[i+2])*1000)]+=alpha;
    weight+=alpha;
  }
  if(!weight||clear<rgba.length/400)return null;
  let seen=0;
  return histogram.findIndex(n=>(seen+=n)>=weight/2);
}
const inkCache=new WeakMap();
export function logoStyle(style,art){
  if(!art||(!art.vector&&!Object.hasOwn(templates.id,style.layout)))return style;
  const logo=art.img;
  if(!inkCache.has(logo)){
    const canvas=document.createElement('canvas'),scale=Math.min(1,256/Math.max(logo.width,logo.height));
    canvas.width=Math.max(1,Math.round(logo.width*scale));
    canvas.height=Math.max(1,Math.round(logo.height*scale));
    const ctx=canvas.getContext('2d');
    ctx.drawImage(logo,0,0,canvas.width,canvas.height);
    inkCache.set(logo,measureInk(ctx.getImageData(0,0,canvas.width,canvas.height).data));
  }
  const logoLuma=inkCache.get(logo);
  return logoLuma===null?style:{...style,logoLuma};
}
function logoBackingFill(s,r,blocks){
  if(!Number.isInteger(s.logoLuma))return null;
  const ink=s.logoLuma/1000;
  // Inspect the visible color under the mark, including when the customer moves it across a band.
  const covers=(b,x,y)=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h;
  const low=[.02,.5,.98].some(dx=>[.02,.5,.98].some(dy=>{
    const b=blocks.findLast(b=>covers(b,r.x+dx*r.w,r.y+dy*r.h));
    return b&&contrast(ink,surfaceLuma(b.fill))<3;
  }));
  if(!low)return null;
  const light=contrast(ink,1), dark=contrast(ink,surfaceLuma('#142033'));
  if(light>=dark)return '#ffffff';
  return contrast(ink,surfaceLuma(s.primary))>=3?s.primary:'#142033';
}
function logoBacking(r,slot,fill){
  const px=5,py=3.5;
  let top=r.y-py;
  if(slot&&r.y>=slot.y+slot.h&&r.x-px<slot.x+slot.w&&r.x+r.w+px>slot.x)top=Math.max(top,slot.y+slot.h+1);
  return {x:r.x-px,y:top,w:r.w+px*2,h:r.y+r.h+py-top,fill,radius:3};
}
// Centered 9/16 by 1/8 inch slot with a 1/8 inch top margin on a landscape ID.
export const studioSlot=Object.freeze({x:101.25,y:9,w:40.5,h:9});
export function scene(s,person,logo,measure,punched=false) {
  const id=Object.hasOwn(templates.id,s.layout);
  if(!validStudio(s,id)) throw Error('Invalid badge settings');
  const width=id?243:216,height=id?153:108,blocks=[],lines=[],warnings=[];
  const slot=id&&punched?studioSlot:null;
  const {layout:l,primary:p,accent:a,ink,sub}=s;
  let portrait=null,logoRect=null;
  const block=(x,y,w,h,fill)=>blocks.push({x,y,w,h,fill});
  const box=(x,y,w,h)=>{
    if(!logo)return;
    const place=(left,available,maxHeight=h)=>{
      const scale=Math.min(available/logo.width,maxHeight/logo.height)*s.logoSize/100;
      const lw=logo.width*scale,lh=logo.height*scale;
      return {x:left+(available-lw)/2+s.logoX,y:y+(h-lh)/2+s.logoY,w:lw,h:lh};
    };
    let r=place(x,w);
    const fill=logoBackingFill(s,r,blocks);
    // On the portrait panel leave room on both sides for the backing and the divider.
    if(fill&&l==='side')r=place(112.5,120);
    if(fill&&l==='rule')r=place(x,w,38);
    logoRect=r;
    if(slot && r.x<slot.x+slot.w+2 && r.x+r.w>slot.x-2 && r.y<slot.y+slot.h+2 && r.y+r.h>slot.y-2){
      const top=slot.y+slot.h+2;
      const ratio=Math.min(1,(y+h-top)/r.h);
      r.x+=r.w*(1-ratio)/2;
      r.w*=ratio;r.h*=ratio;r.y=top;
    }
    if(fill)blocks.push(logoBacking(r,slot,fill));
    if(r.x<-.000001||r.x+r.w>width+.05||r.y<-.000001||r.y+r.h>height+.05)warnings.push('Move the logo inside the badge or reduce its size.');
  };
  const line=(key,value,x,y,max,size,fill,bold,align=id?'left':'center')=>{
    if(!value)return;
    x+=s[key+'X']; y+=s[key+'Y'];
    size*=s[key+'Size']/100;
    const available=Math.min(max,align==='left'?width-x-4:2*Math.min(x-4,width-x-4));
    while(size>7 && measure(value,size,bold)>available)size-=.25;
    if(measure(value,size,bold)>available+.01||x<2||y-size*.85<1||y+size*.25>height-1)warnings.push('Shorten or reposition the '+key+' so it fits.');
    lines.push({key,value,x,y,size,fill,bold,align});
  };
  const name=(x,y,w,size,str=person.name)=>line('name',str,x,y,w,size,ink,true);
  const title=(x,y,w,size,bold=false)=>line('title',person.title,x,y,w,size,sub,bold);
  block(0,0,width,height,s.paper);
  if(l==='header'||l==='wide'){
    block(0,0,243,52,p);block(0,52,243,2.5,a);box(12,6,l==='wide'?186:147,40);
    portrait=[10,62,69,83]; name(91,98,146,23.5);title(91,119,146,14);block(92,130,32,2.3,a);
  } else if(l==='side'){
    block(0,0,99,153,p);block(99,0,3,153,a);portrait=[8,11,83,130];box(102,3,135,55);
    block(114,63,110,1,'#c9dcce');
    const [first,...rest]=person.name.trim().split(/\s+/);
    name(114,rest.length?87:100,122,23,first);name(114,111,122,23,rest.join(' '));title(114,134,122,14);
  } else if(l==='line'){
    box(14,5,178,44);block(0,53,243,2,a);portrait=[10,62,69,84];
    name(90,101,146,23.2);title(91,122,146,13.5);
  } else if(l==='split'){
    block(0,0,171,7,p);block(171,0,72,7,a);portrait=[10,18,88,125];box(110,17,121,45);
    name(110,95,127,21.8);title(111,115,126,14);block(111,129,34,2.2,a);
  } else if(l==='rule'){
    box(45,0,126,46);block(24,47,168,.7,a);name(108,72,200,22.4);title(108,91,200,13);block(0,103,216,5,p);
  } else if(l==='band'){
    box(23,7,170,33);block(21,46,174,.75,a);name(108,71,200,23.5);block(0,79,216,29,p);title(108,97,200,11.6,true);
  } else if(l==='double'){
    box(24,11,168,25.2);block(0,44,216,1.6,a);name(108,71,200,23.2);title(108,91,200,13.5);block(0,103,216,5,a);
  } else if(l==='edge'){
    block(0,0,216,6,p);block(0,0,34,6,a);box(26,16,164,20);name(108,68,200,23);block(31,77,154,.9,'#c6dce0');title(108,95,200,13);
  } else {
    box(53,4,110,48);name(108,75,200,21.5);title(108,93,200,12.5);block(0,103,216,5,a);
  }
  return {width,height,portrait,logoRect,blocks,lines,warnings,slot};
}
export function paint(canvas,style,person,logo,portrait,ppi=300,punched=false){
  const ctx=canvas.getContext('2d');
  const font=(size,bold)=>(bold?'700 ':'400 ')+size+(Object.hasOwn(templates.id,style.layout)?'px Studio, Arial, sans-serif':'px Arial, sans-serif');
  const plan=scene(style,person,logo,(v,size,bold)=>{ctx.font=font(size,bold);return ctx.measureText(v).width;},punched);
  const k=ppi/72;
  canvas.width=Math.round(plan.width*k);canvas.height=Math.round(plan.height*k);
  ctx.scale(k,k);ctx.beginPath();ctx.roundRect(0,0,plan.width,plan.height,9);ctx.clip();
  for(const b of plan.blocks){
    ctx.fillStyle=b.fill;
    if(b.radius){ctx.beginPath();ctx.roundRect(b.x,b.y,b.w,b.h,b.radius);ctx.fill();}
    else ctx.fillRect(b.x,b.y,b.w,b.h);
  }
  if(plan.portrait){
    const [x,y,w,h]=plan.portrait;
    ctx.save();ctx.beginPath();ctx.roundRect(x,y,w,h,5);ctx.clip();
    if(portrait){
      if(person.photo){
        const {zoom,x:u,y:v}=person.crop;
        const sw=Math.min(portrait.width,portrait.height*w/h)/zoom,sh=sw*h/w;
        ctx.drawImage(portrait,(portrait.width-sw)*u,(portrait.height-sh)*v,sw,sh,x,y,w,h);
      }else{
        const cover=Math.max(w/207,h/259);
        ctx.drawImage(portrait,51+(207-w/cover)/2,99,w/cover,h/cover,x,y,w,h);
        ctx.fillStyle=style.primary;ctx.fillRect(x,y+h-18,w,18);ctx.font=font(10,true);ctx.fillStyle='#fff';ctx.textAlign='center';ctx.fillText('SAMPLE',x+w/2,y+h-5);
      }
    }
    ctx.restore();
  }
  if(logo){const b=plan.logoRect;ctx.drawImage(logo,b.x,b.y,b.w,b.h);}
  for(const r of plan.lines){ctx.fillStyle=r.fill;ctx.font=font(r.size,r.bold);ctx.textAlign=r.align;ctx.fillText(r.value,r.x,r.y);}
  if(plan.slot){
    const b=plan.slot;
    ctx.save();ctx.beginPath();ctx.roundRect(b.x,b.y,b.w,b.h,b.h/2);
    ctx.fillStyle='#f5f8fc';ctx.fill();ctx.lineWidth=.6;ctx.setLineDash([2,1]);
    ctx.strokeStyle='#515e70';ctx.stroke();ctx.restore();
  }
  return plan;
}
