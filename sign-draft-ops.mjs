export const readQuery=`query ScopedRepeatDraftCheck($id:ID!){draftOrder(id:$id){id name status invoiceSentAt completedAt updatedAt createdAt visibleToCustomer invoiceUrl email phone order { id } tags
 acceptAutomaticDiscounts allowDiscountCodesInCheckout taxExempt reserveInventoryUntil
 totalQuantityOfLineItems subtotalPriceSet { shopMoney { amount currencyCode } }
 totalDiscountsSet { shopMoney { amount currencyCode } }
 totalTaxSet { shopMoney { amount currencyCode } }
 totalShippingPriceSet { shopMoney { amount currencyCode } }
 totalPriceSet { shopMoney { amount currencyCode } }
 shippingLine { title custom originalPriceSet { shopMoney { amount currencyCode } } }
 shippingAddress { address1 address2 city zip provinceCode countryCodeV2 }
 customAttributes { key value } 
 lineItems(first:11) { nodes { title quantity custom requiresShipping taxable originalUnitPriceSet { shopMoney { amount currencyCode } } customAttributes {key value} } pageInfo { hasNextPage } }}}`;
export const saveQuery=`mutation ScopedRepeatOpen($input:DraftOrderInput!){draftOrderCreate(input:$input){draftOrder{id} userErrors{field message}}}`;
export const calcQuery=`mutation ScopedRepeatQuote($input: DraftOrderInput!) {
  draftOrderCalculate(input: $input) {
    calculatedDraftOrder {
      lineItems { quantity customAttributes { key value } originalUnitPriceWithCurrency { amount currencyCode } }
      subtotalPriceSet { shopMoney { amount currencyCode } }
      totalPriceSet { shopMoney { amount currencyCode } }
      totalTaxSet { shopMoney { amount currencyCode } }
      shippingLine { title originalPriceSet { shopMoney { amount currencyCode } } }
    }
    userErrors { field message }
  }
}`;
