// Read-only reconciliation. Sales, tax, shipping and pickup stay in Shopify.
import {SHOP,cents} from '../../tumbler-private/shopify.mjs';
import {catalog,check} from '../model.mjs';
export {SHOP};
const READ_ORDER=`query ReadTeamNameplatePayment($id: ID!) {
  shop { myshopifyDomain }
  order(id:$id) {
    id name test email fullyPaid cancelledAt displayFinancialStatus displayFulfillmentStatus
    totalOutstandingSet { shopMoney { amount currencyCode } }
    totalRefundedSet { shopMoney { amount currencyCode } }
    refunds(first:1) { id }
    lineItems(first:100) {
      pageInfo { hasNextPage }
      nodes {
        id quantity currentQuantity variant { id }
        originalUnitPriceSet { shopMoney { amount currencyCode } }
        customAttributes { key value }
      }
    }
  }
}`;
const CATALOG=`query CurrentTeamNameplateCatalog($ids:[ID!]!) {
  shop { myshopifyDomain currencyCode }
  nodes(ids:$ids) {
    ... on ProductVariant { id title price availableForSale product { handle status } }
  }
}`;
const SUBSCRIPTIONS=`query CheckNameplateReceiver($uri:String!) {
  webhookSubscriptions(first:100,uri:$uri){ pageInfo {hasNextPage} nodes{topic uri} }
}`;
export const product='https://recognition-direct.com/products/'+catalog.handle;
export const variantId=id=>'gid://shopify/ProductVariant/'+id;
export const orderId=id=>'gid://shopify/Order/'+id;
export const receiver='/private-tumbler/webhooks';
const checkStore=ok=>check(ok,'Please check the latest nameplate price and availability again.',503);

export function shopify(graphql,base,now=Date.now){
 let last=null,pending=null;
 async function checkCatalog(){
  const all=catalog.variants,ids=all.map(a=>variantId(a.id));
  const {shop,nodes}=await graphql(CATALOG,{ids});
  checkStore(shop?.myshopifyDomain===SHOP&&shop.currencyCode==='USD');
  return all.map(v=>{
   const n=nodes.find(n=>n?.id===variantId(v.id));
   checkStore(n&&n.title===v.title&&cents(n.price)===v.price&&n.product?.handle===catalog.handle&&n.product.status==='ACTIVE');
   return {...v,available:n.availableForSale===true};
  });
 }
 async function health(){
  if(last&&now()-last.at<60000)return last;
  if(!pending)pending=(async()=>{
   const uri=new URL(receiver,base).href;
   const {webhookSubscriptions:r}=await graphql(SUBSCRIPTIONS,{uri});
   const receiverOK=!r?.pageInfo?.hasNextPage&&['ORDERS_PAID','ORDERS_CANCELLED','REFUNDS_CREATE'].every(topic=>r.nodes.filter(n=>n.topic===topic&&n.uri===uri).length===1);
   const variants=await checkCatalog();
   return last={receiverOK,at:now(),variants};
  })().finally(()=>{pending=null});
  return pending;
 }
 async function read(id){
  check(/^\d{1,16}$/.test(id),'Check the order number.');
  const data=await graphql(READ_ORDER,{id:orderId(id)});
  check(data?.shop?.myshopifyDomain===SHOP&&data.order?.id===orderId(id),'Unable to verify this order with Shopify. Contact the shop.',503);
  return data.order;
 }
 return {read,health};
}

export function bind(v,plan,proofHash,recipeHash,slot){
 const a=plan.line;
 const seal=v.mac('line',JSON.stringify([SHOP,slot,plan.id,plan.revision,proofHash,recipeHash,a.id,a.quantity,plan.unit]));
 return {id:a.id,quantity:a.quantity,properties:{...a.properties,'Team reference':plan.id.slice(0,8).toUpperCase(),
  _RD_plate_rev:String(plan.revision),_RD_plate_slot:slot,_RD_plate_link:seal}};
}
