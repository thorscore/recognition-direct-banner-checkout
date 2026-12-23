import {logoStyle} from './layout.js';
import {attachments,mountingFields} from './attachments.js';
import {CATALOG_VERSION,TIERS} from '/badge-preview/catalog.js';
export function price(state){
  const qty=state.people.reduce((sum,p)=>sum+p.copies,0);
  const tier=TIERS.findLast(t=>qty>=t.min);
  const cents=state.id?1250+attachments[state.fastener].cents:(tier?tier.unframed+(state.fastener==='magnetic'?tier.magnet:0):0);
  return {qty,cents,total:qty*cents};
}
const messages={
  ORDER_EMAIL_MISMATCH:'Use the email you signed in with, or open your letter link in a private browser window.',
  CONTACT_PHONE_INVALID:'Check the phone number or leave it blank.',
  EMAIL_INVALID:'Check your email address.',
  ARTWORK_PREVIEW_BUSY:'The artwork preview is busy. Please try again in a minute.',
  ARTWORK_COULD_NOT_BE_READ:'Check your logo and export a fresh PDF, SVG or PNG.',
  SVG_SELF_CONTAINED_REQUIRED:'Use an SVG with embedded artwork and no external links.',
  PDF_UNLOCKED_REQUIRED:'Use an unlocked PDF with your logo on page one.',
  LOGO_INVALID:'We couldn’t read this logo. Please try another file.',
  PHOTO_STORAGE_FULL:'Please email us for help with a large team.',
  SHIPPING_ESTIMATES_DISABLED:'Online estimates are unavailable. Please email us for help.',
  ORDER_PICKUP_UNAVAILABLE:'Pickup is temporarily unavailable. Choose shipping or try again later.',
  SHIPPING_EXPIRED:'The estimate expired. Get a new estimate before checkout.',
  SHIPPING_CHANGED:'Your order changed. Please confirm delivery again.',
  SHIPPING_QUOTE_REQUIRED:'Please email us for a shipping quote before payment.',
  SHIPPING_REVIEW_PENDING:'We need to review this shipping address. Please email us before payment.',
  TEXT_DOES_NOT_FIT:'Some text does not fit. Shorten it or reduce the lettering size.',
  SIGN_IN_REQUIRED:'This browser could not keep your visit active. Allow first-party cookies and reopen the letter link.'
};
async function request(path,data,session,role){
  const headers={};
  if(session)headers['X-Photo-Session']=session;
  if(role){
    headers['Content-Type']=data.type;headers['X-Photo-Role']=role;
    headers['X-Photo-Filename']=encodeURIComponent(data.name||'logo.png');
  } else if(data)headers['Content-Type']='application/json';
  const res=await fetch(path,{method:data?'POST':'GET',headers,body:role?data:JSON.stringify(data),cache:'no-store',credentials:'same-origin'});
  const result=await res.json();
  if(!res.ok)throw Error(messages[result.error]||'We couldn’t confirm these details. Check your address and badge files, or email roth@recognition-direct.com for help.');
  return result;
}
export function checkoutClient(){
  const photo='/photo-id/api', name='/api/badge-design-account';
  let session,job,uploads=new WeakMap(),key,payload,quote,stamp;
  async function upload(file,role){
    if(!file)return null;
    if(!uploads.has(file)){
      const data=await request(photo+'/jobs/'+job.id+'/assets',file,session,role);
      uploads.set(file,data.id);
    }
    return uploads.get(file);
  }
  async function prepare(s,details){
    const {email,contact,destination,delivery,notes}=details;
    const {qty,total}=price(s);
    if(s.id){
      if(!session){
        await request(photo+'/guest',{});
        const info=await request(photo+'/session');
        if(!info.checkoutConfigured||!info.shippingMode)throw Error('Photo ID checkout is temporarily unavailable. Please email us for help.');
        if(!info.guest&&info.owner!==email)throw Error(messages.ORDER_EMAIL_MISMATCH);
        session=info.session;
      }
      if(!job)job=await request(photo+'/jobs',{},session);
      const logo=await upload(s.logo?.file,'logo'),people=[];
      for(const p of s.people)people.push({id:p.id,firstLine:p.name.trim(),secondLine:p.title.trim(),copies:p.copies,photo:await upload(p.photo.file,'portrait'),organization:'',crop:p.crop});
      const document={...job.document,layout:'clean-header.v1',orientation:'landscape',studio:logoStyle(s.style,s.logo),organization:contact.company,logo,logoScale:s.style.logoSize,
        logoNotes:notes,color:s.style.primary,secondaryColor:s.style.accent,people,...mountingFields(s),delivery,printSides:'front-only'};
      const path=photo+'/jobs/'+job.id;
      job=await request(path,{document,expectedRevision:job.revision},session);
      if(job.price.subtotalCents!==total)throw Error('The photo ID price changed. Please reload to review it.');
      payload={expectedRevision:job.revision,email,contact};
      quote=await request(path+'/shipping-quote',{...payload,destination},session);
    }else{
      const configuration={family:'duets',size:'1-5x3',stockColor:'white',frame:'none',fastener:s.fastener,dome:false,quantity:qty,expressOne:false,
        organization:contact.company,people:s.people.map(p=>({name:p.name.trim(),title:p.title.trim(),copies:p.copies})),
        notes,delivery,textColor:s.style.ink,layout:'logo-top',textAlignment:'center',studio:logoStyle(s.style,s.logo)};
      const current=JSON.stringify([configuration,email,contact,destination,s.logo?.id]);
      if(current!==stamp){stamp=current;key=crypto.randomUUID();}
      payload={key,email,contact,configuration,subtotalCents:total,catalogVersion:CATALOG_VERSION,
        logo:s.logo?{type:s.logo.file.type,base64:s.logo.base64}:null,logoScale:1,destination};
      quote=await request(name+'/shipping-quote',payload);
    }
    if(!quote?.id||!Number.isSafeInteger(quote.cents)||quote.cents<0)throw Error('Please check the delivery details again.');
    return quote.cents;
  }
  async function submit(){
    if(!quote)throw Error('Confirm shipping or pickup again.');
    const result=await request(job?photo+'/jobs/'+job.id+'/checkout':name+'/checkout',{...payload,shippingQuoteId:quote.id},session);
    const url=new URL(job?result.checkout?.url:result.checkoutUrl);
    if(!['https://f375fe-2d.myshopify.com','https://recognition-direct.com'].includes(url.origin)||url.username||url.password||!/^\/(?:\d+\/)?invoices\/[a-z\d_-]+\/?$/i.test(url.pathname))throw Error('We couldn’t confirm the Shopify link. Email us before trying again.');
    return url.href;
  }
  return {prepare,submit};
}
