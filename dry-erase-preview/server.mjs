import {createServer, request} from 'node:http';
import {spawn} from 'node:child_process';
import {readFile, mkdir, readdir} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {assertDryEraseMagnetCartSizes} from '../catalog-size-validation.mjs';

const root=resolve(import.meta.dirname,'..');
const port=Number(process.env.PORT||18777), innerPort=Number(process.env.DRY_PREVIEW_INNER_PORT||18778);
const base=(process.env.RENDER_EXTERNAL_URL||process.env.APP_BASE_URL||`http://127.0.0.1:${port}`).replace(/\/$/,'');
const token=process.env.DRY_PREVIEW_ACCESS_TOKEN;
if(!token||token.length<24) throw Error('Private preview requires an access token');
if(process.env.SHOPIFY_ACCESS_TOKEN||process.env.SHOPIFY_CLIENT_SECRET||process.env.SMTP_PASS) throw Error('Private preview must not have production credentials');
const session=randomBytes(32).toString('hex');
const child=spawn(process.execPath,['--import',new URL('./network-guard.mjs',import.meta.url).href,'server.mjs'],{
 cwd:root,windowsHide:true,stdio:'inherit',env:{
  PATH:process.env.PATH||process.env.Path,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,
  PORT:String(innerPort),APP_BASE_URL:base,MOCK_SHOPIFY:'true',MAX_FILE_MB:'10',
  EXPRESS_ONE_ENABLED:'false',SHOPIFY_SHIPPING_ESTIMATES:'false',TUMBLER_PRIVATE_PREVIEW_ENABLED:'false'
 }});
child.once('exit',code=>{if(code)process.exit(code);});
process.on('SIGTERM',()=>{child.kill();process.exit(0);});
process.on('SIGINT',()=>{child.kill();process.exit(0);});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const equal=(a,b)=>typeof a==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const banner='<aside class="private-note">PRIVATE TEST · No payment, Shopify order, production submission or email can be sent. Use fictional details and sample artwork only.</aside>';
const style='<style>html{font-size:62.5%}body{font:1.6rem/1.5 Arial,sans-serif;margin:0;color:#18212f;background:#fff}header{padding:1.5rem max(2rem,calc((100vw - 1200px)/2));border-bottom:1px solid #dae0e9;display:flex;justify-content:space-between;gap:1rem}header a{color:#1b3b8e;font-weight:700}.private-note{padding:1rem 2rem;background:#fff4dc;color:#4d3e12;font-size:1.4rem}.page-width,main{max-width:1200px;padding:0 2rem;margin:auto}main{padding:2rem}a{color:#2348a9}button{cursor:pointer}table{width:100%;border-collapse:collapse}td,th{padding:.8rem;border-bottom:1px solid #dce2ed;text-align:left;overflow-wrap:anywhere}.review{max-width:850px;margin:2rem auto;padding:2rem;border:1px solid #d9dee7;border-radius:10px}.review dt{font-weight:bold}.review dd{margin:0 0 1rem}.review a{display:inline-block;padding:1rem}.scroll{overflow:auto}@media(max-width:600px){header{font-size:1.4rem}.review{margin:1rem;padding:1.5rem}td,th{padding:.6rem;font-size:1.4rem}}</style>';
const header='<header><strong>Recognition Direct</strong><a href="/products/dry-erase-magnet">Dry Erase Magnet preview</a></header>';
const wrap=body=>'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Recognition Direct · Private magnet preview</title>'+style+'</head><body>'+header+banner+body+'</body></html>';
async function cart(id){if(!/^[a-zA-Z0-9-]{10,80}$/.test(id||''))throw Error('Invalid test cart');return JSON.parse(await readFile(join(root,'data/custom-carts',id+'.json'),'utf8'));}
async function evidence(c){
 assertDryEraseMagnetCartSizes(c.items);
 return Promise.all(c.items.map(async item=>{
  const record=JSON.parse(await readFile(join(root,'data/orders',item.orderId+'.json'),'utf8'));
  const line=item.draftInput.lineItems[0];
  return {title:line.title,quantity:line.quantity,unitPrice:line.originalUnitPriceWithCurrency,
   attributes:line.customAttributes,dryEraseMagnet:record.dryEraseMagnet,deliveryMethod:record.deliveryMethod,
   shipping:item.draftInput.shippingLine??null,proofRequired:true,uploads:record.uploads||record.files||[],
   isolatedRecord:item.orderId};
 }));
}
createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,base);
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');res.setHeader('Cache-Control','no-store');
  if(url.pathname==='/health'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({privatePreview:true,payments:false,shopifyWrites:false,productionWrites:false}));}
  if(url.pathname==='/robots.txt'){res.writeHead(200,{'Content-Type':'text/plain'});return res.end('User-agent: *\nDisallow: /\n');}
  if(equal(url.searchParams.get('access'),token)){
   res.writeHead(303,{'Location':'/products/dry-erase-magnet','Set-Cookie':`dryPreview=${session}; Path=/; HttpOnly; SameSite=Lax${base.startsWith('https:')?'; Secure':''}`});return res.end();
  }
  if(!equal(req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('dryPreview='))?.slice(11),session)){
   res.writeHead(401,{'Content-Type':'text/html;charset=utf-8'});return res.end(wrap('<main><h1>Private preview</h1><p>Open the private review link to enter.</p></main>'));
  }
  if(req.method==='GET'&&['/','/products/dry-erase-magnet'].includes(url.pathname)){
   const html=await readFile(join(import.meta.dirname,'product.html'),'utf8');
   res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});return res.end(wrap(html.replaceAll('__PREVIEW_ORIGIN__',base)));
  }
  if(req.method==='GET'&&url.pathname==='/assets/rd-dry-erase-minimum.js'){
   res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(await readFile(join(import.meta.dirname,'minimum.js')));
  }
  if(req.method==='GET'&&url.pathname==='/private-evidence'){
   const c=await cart(url.searchParams.get('cart'));res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({source:'Isolated saved production and draft inputs; not a Shopify order',cartId:c.id,status:c.status,items:await evidence(c)},null,2));
  }
  if(req.method==='GET'&&url.pathname==='/mock-checkout'){
   const c=await cart(url.searchParams.get('id'));const items=await evidence(c);
   let subtotal=0;
   const rows=items.map(item=>{subtotal+=Number(item.unitPrice.amount)*item.quantity;return '<section class="review"><h2>'+esc(item.title)+'</h2><dl><dt>Quantity</dt><dd>'+item.quantity+'</dd>'+item.attributes.filter(a=>['Product Size','Corner Style','Corner Radius','Material','Lamination'].includes(a.key)).map(a=>'<dt>'+esc(a.key)+'</dt><dd>'+esc(a.value)+'</dd>').join('')+'<dt>Unit price</dt><dd>$'+Number(item.unitPrice.amount).toFixed(2)+'</dd></dl></section>';}).join('');
   const pickup=items.every(i=>String(i.deliveryMethod).toLowerCase().includes('pickup'));
   const shippingAmount=Math.max(0,...items.map(i=>Number(i.shipping?.priceWithCurrency?.amount??0)));
   if(pickup&&shippingAmount!==0)throw Error('Pickup must remain free');
   if(!pickup&&shippingAmount!==19.95)throw Error('Unexpected test shipping amount');
   res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});return res.end(wrap('<main><h1>Private checkout handoff review</h1><p>The real saved cart reached the payment handoff. This isolated preview replaces Shopify payment with this read-only review; no Shopify checkout or order is created.</p>'+rows+'<section class="review"><h2>Order summary</h2><p>Products: $'+subtotal.toFixed(2)+'</p><p>'+ (pickup?'Free pickup · 8680 Troy St., Spring Valley, CA 91977 · $0.00':'Standard shipping · lower 48 + DC · $19.95 once per order')+'</p><p>Tax is calculated by Shopify at actual checkout. Preview markup: $0; handling: $0.</p><p>Artwork and exact radius remain in the isolated production record. A PDF proof is required before production.</p><a href="/private-evidence?cart='+esc(c.id)+'">Inspect saved radius and production handoff</a><a href="/products/dry-erase-magnet">Test another configuration</a><p><strong>Stopped before payment. No payment button is available.</strong></p></section></main>'));
  }
  const permitted=(req.method==='GET'&&['/api/catalog-product','/custom-order-cart'].includes(url.pathname))||
   (req.method==='POST'&&['/api/catalog-price','/api/catalog-checkout','/api/custom-order-cart/checkout','/api/custom-order-cart/remove'].includes(url.pathname))||
   (req.method==='GET'&&url.pathname.startsWith('/uploads/'));
  if(!permitted){res.writeHead(404);return res.end('Not available in this private preview');}
  if(url.pathname==='/api/catalog-product'&&url.searchParams.get('handle')!=='dry-erase-magnet'){res.writeHead(403);return res.end('Dry Erase Magnet only');}
  const upstream=request({hostname:'127.0.0.1',port:innerPort,path:url.pathname+url.search,method:req.method,headers:{...req.headers,host:new URL(base).host}},up=>{
   const headers={...up.headers,'x-robots-tag':'noindex, nofollow','cache-control':'no-store'};
   if(String(headers['content-type']).includes('text/html')){
    const chunks=[];up.on('data',c=>chunks.push(c));up.on('end',()=>{let body=Buffer.concat(chunks).toString('utf8');body=body.replace('<body>','<body>'+banner).replaceAll('https://recognition-direct.com/pages/custom-order-cart',base+'/custom-order-cart');delete headers['content-length'];res.writeHead(up.statusCode,headers);res.end(body);});
   }else{res.writeHead(up.statusCode,headers);up.pipe(res);}
  });
  upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503);res.end('Private test server is starting. Refresh in a moment.');});req.pipe(upstream);
 }catch(error){res.writeHead(400,{'Content-Type':'text/plain;charset=utf-8'});res.end(error.message);}
}).listen(port,'0.0.0.0',()=>console.log('Private Dry Erase Magnet preview listening; payments and production writes disabled.'));
