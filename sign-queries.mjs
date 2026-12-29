// Only called for a recent matched sign reservation through the checkout app.
export const recentQuery=`query PrivateRecentRepeat($id:ID!){
 shop{myshopifyDomain}
 order(id:$id){id name test email createdAt updatedAt fullyPaid cancelledAt displayFinancialStatus

  currentSubtotalPriceSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}} currentShippingPriceSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}} currentTotalTaxSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}} currentTotalPriceSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}}
  totalReceivedSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}} totalOutstandingSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}} totalRefundedSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}} currentTotalDiscountsSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}}
  transactionsCount{count precision} transactions(first:100){id kind status processedAt test amountSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}}}
  refunds(first:1){id}
  events(first:100){pageInfo{hasNextPage} nodes{id createdAt ...on BasicEvent{action subjectId subjectType}}}
  shippingLine{title} shippingAddress{address1 address2 city provinceCode zip countryCodeV2} lineItems(first:11){pageInfo{hasNextPage} nodes{id customAttributes{key value} quantity currentQuantity originalUnitPriceSet {shopMoney{amount currencyCode} presentmentMoney{amount currencyCode}}}}
 }}`;
export const routesQuery=`query VerifySignReceiver($uri:String!){
 shop{myshopifyDomain}
 webhookSubscriptions(first:100,uri:$uri){pageInfo{hasNextPage} nodes{topic uri format includeFields filter}}
}`;
