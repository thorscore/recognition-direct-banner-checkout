import {familyCatalog,familyAttachment,familyRequested,familyItems} from "./rd-pc-designer.mjs";
import {bottleSizes,waterCatalog,waterAttachment,waterRequested} from "./water-design.mjs";
import {ring20,ring20Requested,ring20Attachment,ring20Title,ring20Catalog} from "./ring20-design.mjs";
import { bottle32Attachment, catalogBottleDesigner } from "./bottle32-design.mjs";
import { createServer } from "node:http";
import {shippingReleaseConfig} from "./shipping/release-config.mjs";
import {createQuotedCartDraft} from "./shipping/pickup-checkout.mjs";
import {cartStorage} from "./shipping/cart-storage.mjs";
import {cartCheckout} from "./shipping/cart-checkout.mjs";
import {syncCartRecords} from "./shipping/cart-records.mjs";
import {verifyQuotedCheckout} from "./shipping/verify-checkout.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { bannerOrderSource } from "./banner-order-source.mjs";
import { customCartAnalyticsItem, confirmedSignCartAddition } from "./custom-cart-analytics.mjs";
import { customCartReviewLines } from "./custom-cart-review.mjs";
import { storefrontCartUrl, cartFrameBridge } from "./storefront-cart.mjs";
import { expressOneOrderSplit } from "./express-one-order-split.mjs";
import { assertCartDelivery, SPRING_VALLEY_PICKUP_LABEL, validateDeliveryMethod } from "./delivery-policy.mjs";
import { createCatalogQuoteHandler } from "./catalog-quotes.mjs";
import { dryEraseDimensions, dryEraseCorner, DRY_ERASE_CORNER_OPTIONS } from "./catalog-size-validation.mjs";
import { aluminumOptions } from "./aluminum-options.mjs";
import { boardMagnetOptions } from "./board-magnet-options.mjs";
import { awardShoppingPageHtml } from "./award-shopping.mjs";
import { serveAwardSitemap } from "./award-sitemap.mjs";
import { serveBadgeProductionAsset } from "./badge-production-assets.mjs";
import { ATTRIBUTION_CONSENT_COOKIE, clearOrderAttribution, mergeOrderAttribution, orderAttributionAttributes, readOrderAttribution } from "./order-attribution.mjs";
import { BANNER_DRINKWARE_SOURCE, cartDeliveryChoice, hasEligibleBanner, isBannerDrinkwareAddition, loadCartDrinkware } from "./cart-drinkware.mjs";

const PORT = Number(process.env.PORT || 8787);
const APP_BASE_URL = (process.env.APP_BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, "");
const SHOPIFY_SHOP = process.env.SHOPIFY_SHOP || "f375fe-2d";
const SHOPIFY_CLIENT_ID = process.env.SHOPIFY_CLIENT_ID || "";
const SHOPIFY_CLIENT_SECRET = process.env.SHOPIFY_CLIENT_SECRET || "";
const SHOPIFY_ACCESS_TOKEN = process.env.SHOPIFY_ACCESS_TOKEN || "";
const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-04";
const MOCK_SHOPIFY = process.env.MOCK_SHOPIFY === "true";
const SHIPPING_ESTIMATES = process.env.SHOPIFY_SHIPPING_ESTIMATES === 'true';
const SHIPPING_INTEGRATION_PREVIEW = process.env.SHIPPING_INTEGRATION_PREVIEW === 'true';
if(SHIPPING_INTEGRATION_PREVIEW&&(!MOCK_SHOPIFY||!SHIPPING_ESTIMATES||SHOPIFY_CLIENT_SECRET||SHOPIFY_ACCESS_TOKEN))throw Error('Integration preview requires mock mode, shipping estimates and no Shopify credentials');
shippingReleaseConfig(process.env);
const expressOnePortal = process.env.EXPRESS_ONE_ENABLED === "true"
  ? await (await import("./express-one-portal.mjs")).createExpressOneHandler({shopify:MOCK_SHOPIFY ? undefined:{graphql:shopifyGraphql,shop:SHOPIFY_SHOP}})
  : null;
const DATA_DIR = SHIPPING_INTEGRATION_PREVIEW ? process.env.SHIPPING_INTEGRATION_DATA_DIR : join(import.meta.dirname, "data");
const PUBLIC_DIR = join(import.meta.dirname, "public");
const CATALOG_FILE = join(import.meta.dirname, "catalog", "catalog-inventory.json");
const PREMIER_AWARDS_FILE = join(import.meta.dirname, "catalog", "premier-baseball-softball-resin-trophies.json");
const PREMIER_SOCCER_AWARDS_FILE = join(import.meta.dirname, "catalog", "premier-soccer-resin-trophies.json");
const PREMIER_ACRYLIC_AWARDS_FILE = join(import.meta.dirname, "catalog", "premier-acrylic-awards.json");
const PREMIER_AWARD_PLAQUES_FILE = join(import.meta.dirname, "catalog", "premier-award-plaques.json");
const PREMIER_EXECUTIVE_AWARDS_FILE = join(import.meta.dirname, "catalog", "premier-executive-awards.json");
const PREMIER_GLASS_CRYSTAL_AWARDS_FILE = join(import.meta.dirname, "catalog", "premier-glass-crystal-awards.json");
const PREMIER_AWARD_CLOCKS_FILE = join(import.meta.dirname, "catalog", "premier-award-clocks.json");
const PREMIER_OFFICE_ACCESSORIES_FILE = join(import.meta.dirname, "catalog", "premier-office-accessories.json");
const PREMIER_CUTTING_BOARDS_FILE = join(import.meta.dirname, "catalog", "premier-cutting-boards.json");
const PREMIER_BISON_RIVER_KNIVES_FILE = join(import.meta.dirname, "catalog", "premier-bison-river-knives.json");
const PREMIER_AWARD_DRINKWARE_FILE = join(import.meta.dirname, "catalog", "premier-award-drinkware.json");
const POLAR_CAMEL_FILE = join(import.meta.dirname, "catalog", "polar-camel.json");
const OLD_CATALOG_BASE_URL = "https://recognition-direct.bs.run";
const UPLOAD_DIR = join(DATA_DIR, "uploads");
const ORDER_DIR = join(DATA_DIR, "orders");
const CUSTOM_CART_DIR = join(DATA_DIR, "custom-carts");
const EXPRESS_ONE_FILE = join(DATA_DIR, "express-one-customers.json");
const EXPRESS_ONE_RELEASE_DIR = join(DATA_DIR, "express-one-releases");
const EXPRESS_ONE_EMAIL_DIR = join(DATA_DIR, "express-one-email-queue");
const EXPRESS_ONE_SHIPPING_ESTIMATE = 12.95;
const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 100);
const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
const MAX_BODY_BYTES = (MAX_FILE_MB + 10) * 1024 * 1024;
const SHOPIFY_DRAFT_NOTE_LIMIT = 5000;
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || "https://recognition-direct.com,https://www.recognition-direct.com,https://recognition-direct.bs.run,http://localhost:4173")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);
ALLOWED_ORIGINS.add(APP_BASE_URL);
const ALLOWED_FILE_EXTENSIONS = new Set([".pdf", ".ai", ".eps", ".psd", ".jpg", ".jpeg", ".png", ".txt", ".csv"]);
const PICKUP_TAX_ADDRESS = {
  company: "Recognition Direct",
  firstName: "Recognition",
  lastName: "Direct",
  address1: "8680 Troy Street",
  city: "Spring Valley",
  provinceCode: "CA",
  zip: "91977",
  countryCode: "US",
  phone: "619-465-0055",
};
const CATALOG_PRICE_OVERRIDES = new Map([
  ["13oz-vinyl-banner", { squareFootRate: 2.5 }],
  ["fabric-block-out", { squareFootRate: 10 }],
]);
const YARD_SIGN_H_STAKE_HANDLE = "yard-sign-and-h-stake";
const YARD_SIGN_H_STAKE_SIZES = [
  { key: "18x24", label: '18" x 24"', unitPrice: 16, doubleSidedUnitPrice: 22, default: true },
  { key: "12x18", label: '12" x 18"', unitPrice: 12, doubleSidedUnitPrice: 16 },
];
const YARD_SIGN_PRINT_SIDES = [
  { key: "1", label: "One-sided", default: true },
  { key: "2", label: "Two-sided" },
];
const YARD_SIGN_STAKE_CHOICES = [
  { key: "with-stake", label: "With H-stake", package: "Yard Sign with H-Stake" },
  { key: "without-stake", label: "Without H-stake", package: "Yard Sign Only" },
];
const ALUMINUM_SIGN_HANDLE = "aluminum-sign";
const ALUMINUM_SIGN_SIZES = [
  { key: "12x18", label: '12" x 18"', oldBasePrice: 26.4, unitPrice: 29.7, default: true },
  { key: "18x24", label: '18" x 24"', oldBasePrice: 39.6, unitPrice: 44.55 },
  { key: "24x36", label: '24" x 36"', oldBasePrice: 79.2, unitPrice: 89.1 },
  { key: "18x12", label: '18" x 12"', oldBasePrice: 26.4, unitPrice: 29.7 },
  { key: "24x18", label: '24" x 18"', oldBasePrice: 39.6, unitPrice: 44.55 },
  { key: "36x24", label: '36" x 24"', oldBasePrice: 79.2, unitPrice: 89.1 },
];
const REFLECTIVE_ALUMINUM_SIGN_HANDLE = "reflective-aluminum-sign";
const REFLECTIVE_ALUMINUM_SIGN_SIZES = [
  { key: "12x18", label: '12" x 18"', oldBasePrice: 42.9, unitPrice: 45, default: true },
  { key: "18x24", label: '18" x 24"', oldBasePrice: 53.9, unitPrice: 65 },
  { key: "24x36", label: '24" x 36"', oldBasePrice: 93.5, unitPrice: 135 },
  { key: "18x12", label: '18" x 12"', oldBasePrice: 42.9, unitPrice: 45 },
  { key: "24x18", label: '24" x 18"', oldBasePrice: 53.9, unitPrice: 65 },
  { key: "36x24", label: '36" x 24"', oldBasePrice: 93.5, unitPrice: 135 },
];
const FIXED_CATALOG_SIZE_SETS = new Map([
  [ALUMINUM_SIGN_HANDLE, ALUMINUM_SIGN_SIZES],
  [REFLECTIVE_ALUMINUM_SIGN_HANDLE, REFLECTIVE_ALUMINUM_SIGN_SIZES],
]);
const DEFAULT_NAME_BADGE_BASE_PRICE_BREAKS = "1:12.00,10:11.50,25:11.00,50:10.00,100:9.50,250:8.75,500:8.50,1000:8.00";
const DEFAULT_NAME_BADGE_NO_FRAME_PRICE_BREAKS = "1:8.00,10:7.50,25:7.00,50:6.00,100:5.50,250:5.25,500:5.00,1000:4.50";
const DEFAULT_NAME_BADGE_MAGNET_PRICE_BREAKS = "1:2.25,10:2.25,25:2.25,50:2.25,100:1.90,250:1.90,500:1.75,1000:1.50";
const DEFAULT_NAME_BADGE_DOME_PRICE_BREAKS = "1:4.00,10:4.00,25:4.00,50:3.50,100:3.50,250:3.00,500:2.50,1000:2.50";
const NAME_BADGE_BASE_PRICE_BREAKS = parseNameBadgePriceBreaks(process.env.NAME_BADGE_BASE_PRICE_BREAKS || DEFAULT_NAME_BADGE_BASE_PRICE_BREAKS);
const NAME_BADGE_NO_FRAME_PRICE_BREAKS = parseNameBadgePriceBreaks(process.env.NAME_BADGE_NO_FRAME_PRICE_BREAKS || DEFAULT_NAME_BADGE_NO_FRAME_PRICE_BREAKS);
const NAME_BADGE_MAGNET_PRICE_BREAKS = parseNameBadgePriceBreaks(process.env.NAME_BADGE_MAGNET_PRICE_BREAKS || DEFAULT_NAME_BADGE_MAGNET_PRICE_BREAKS);
const NAME_BADGE_DOME_PRICE_BREAKS = parseNameBadgePriceBreaks(process.env.NAME_BADGE_DOME_PRICE_BREAKS || DEFAULT_NAME_BADGE_DOME_PRICE_BREAKS);
const SOLAR_PLACARD_PRODUCTS = [
  { key: "placard-6x6", title: '6" x 6" Solar Placard', type: "placard", size: '6" x 6"', image: "placard-6x6.png", featured: true, unitPrice: 17 },
  { key: "placard-8x6", title: '8" x 6" Solar Placard', type: "placard", size: '8" x 6"', image: "placard-8x6.png", featured: true, unitPrice: 17 },
  { key: "placard-8x8", title: '8" x 8" Solar Placard', type: "placard", size: '8" x 8"', image: "placard-8x8.png", unitPrice: 20 },
  { key: "placard-10x10", title: '10" x 10" Solar Placard', type: "placard", size: '10" x 10"', image: "placard-10x10.png", unitPrice: 25 },
  { key: "placard-12x12", title: '12" x 12" Solar Placard', type: "placard", size: '12" x 12"', image: "placard-12x12.png", unitPrice: 30 },
  { key: "placard-10x7-5", title: '10" x 7.5" Solar Placard', type: "placard", size: '10" x 7.5"', image: "placard-10x7-5.png", unitPrice: 25 },
  { key: "placard-12x9", title: '12" x 9" Solar Placard', type: "placard", size: '12" x 9"', image: "placard-12x9.png", unitPrice: 30 },
  { key: "plate-1x4", title: '1" x 4" Solar Plate', type: "plate", size: '1" x 4"', image: "plate-any-text-4x1.png", unitPrice: 4 },
  { key: "plate-1-5x4", title: '1.5" x 4" Solar Plate', type: "plate", size: '1.5" x 4"', image: "plate-any-text-4x1-5.png", unitPrice: 4.5 },
  { key: "plate-1-5x6", title: '1.5" x 6" Solar Plate', type: "plate", size: '1.5" x 6"', image: "plate-any-text-6x1-5.png", unitPrice: 5 },
  { key: "plate-2x6", title: '2" x 6" Solar Plate', type: "plate", size: '2" x 6"', image: "plate-any-text-6x2.png", unitPrice: 6 },
  { key: "plate-3x6", title: '3" x 6" Solar Plate', type: "plate", size: '3" x 6"', image: "plate-any-text-6x3.png", unitPrice: 8 },
  { key: "plate-4x4", title: '4" x 4" Solar Plate', type: "plate", size: '4" x 4"', image: "plate-any-text-4x4.png", unitPrice: 8 },
  { key: "plate-custom", title: "Custom Solar Plate Size", type: "plate", size: "Custom", image: "plate-any-text-6x2.png" },
];
const SOLAR_CUSTOM_PLATE_SQUARE_INCH_RATE = 0.5;
const SOLAR_CUSTOM_PLATE_MAX_LONG_SIDE_INCHES = 24;
const SOLAR_CUSTOM_PLATE_MAX_SHORT_SIDE_INCHES = 12;
const solarProductByKey = new Map(SOLAR_PLACARD_PRODUCTS.map((product) => [product.key, product]));
const DEFAULT_13OZ_BANNER_DELIVERY_METHOD = "pickup-la-mesa";

let cachedToken = SHOPIFY_ACCESS_TOKEN;
let tokenExpiresAt = SHOPIFY_ACCESS_TOKEN ? Number.POSITIVE_INFINITY : 0;

await mkdir(UPLOAD_DIR, { recursive: true });
await mkdir(ORDER_DIR, { recursive: true });
await mkdir(CUSTOM_CART_DIR, { recursive: true });
await mkdir(EXPRESS_ONE_RELEASE_DIR, { recursive: true });
await mkdir(EXPRESS_ONE_EMAIL_DIR, { recursive: true });
const BADGE_DESIGN_PATH = "/api/badge-design-account";
const badgeDesignMode = process.env.BADGE_DESIGN_ACCOUNTS_MODE;
const badgeDesignAccount = ["preview", "live"].includes(badgeDesignMode)
  ? await (await import("./badge-design-account.mjs"))
    .configureBadgeDesignAccount({
      mode: badgeDesignMode,
      databasePath: join(DATA_DIR, `badge-design-${badgeDesignMode}.sqlite`),
      graphql: shopifyGraphql,
      base: APP_BASE_URL,
    })
    .catch(() => {
      console.error("Badge design sign-in is unavailable. Check the private storage and email settings.");
      return null;
    })
  : null;
const photoIdPilot = APP_BASE_URL.startsWith('https://') ? await import('./photo-id-pilot/index.mjs')
  .then(({configurePhotoIdPilot})=>configurePhotoIdPilot({databasePath:join(DATA_DIR,'photo-id-pilot.sqlite'),base:APP_BASE_URL}))
  .catch(() => { console.error('Private Photo ID pilot is unavailable. Check its HTTPS, storage and email configuration.'); return null; }) : null;
const photoIdOrders = APP_BASE_URL.startsWith('https://') && !MOCK_SHOPIFY && SHOPIFY_SHOP === 'f375fe-2d'
  ? await import('./photo-id/index.mjs')
    .then(({configurePhotoOrders})=>configurePhotoOrders({databasePath:join(DATA_DIR,'photo-id-orders.sqlite'),base:APP_BASE_URL,graphql:shopifyGraphql,shop:SHOPIFY_SHOP}))
    .catch(()=>{console.error('Photo ID ordering is unavailable. Check its private storage and existing email/store connection.');return null;})
  : null;
const teamPlates = !SHIPPING_INTEGRATION_PREVIEW && !MOCK_SHOPIFY && SHOPIFY_SHOP === 'f375fe-2d' && APP_BASE_URL === 'https://checkout.recognition-direct.com' && process.env.TEAM_PLATES_DISABLED !== 'true'
  ? await import('./team-plates/index.mjs').then(({configureTeamPlates})=>configureTeamPlates({dataDir:DATA_DIR,base:APP_BASE_URL,graphql:shopifyGraphql})).catch(()=>{console.error('Team nameplate storage or mail is unavailable.');return null;})
  : null;
// The existing receiver checks raw Shopify signatures, shop and topic first.
// An unavailable private review must never disable the other product workflows.
const signReceipts = !MOCK_SHOPIFY && !SHIPPING_INTEGRATION_PREVIEW && SHOPIFY_SHOP==='f375fe-2d' &&
  APP_BASE_URL==='https://checkout.recognition-direct.com' && process.env.TUMBLER_PRIVATE_PREVIEW_ENABLED==='true' &&
  process.env.RD_SIGN_RECEIPT_CHANNEL
  ? await import('./sign-receipts.mjs').then(m=>m.signReceipts({dataDir:DATA_DIR,config:process.env.RD_SIGN_RECEIPT_CHANNEL,graphql:shopifyGraphql}))
      .catch(()=>{console.error('Private sign notices are unavailable.');return null;})
  : null;
const deliverVerifiedEvent=signReceipts?(topic,event,id)=>{
  teamPlates?.receive(topic,event,id);
  signReceipts.receive(topic,event,id);
}:teamPlates?.receive;
const tumblerPrivate = process.env.TUMBLER_PRIVATE_PREVIEW_ENABLED === 'true' && !MOCK_SHOPIFY && SHOPIFY_SHOP === 'f375fe-2d'
  ? await import('./tumbler-private/index.mjs').then(({configureTumblerPrivate})=>configureTumblerPrivate({dataDir:DATA_DIR,base:APP_BASE_URL,graphql:shopifyGraphql,webhookSecret:SHOPIFY_CLIENT_SECRET,onNameplateEvent:deliverVerifiedEvent})).catch(()=>{console.error('Private tumbler preview is unavailable. Check its existing storage, email and store connection.');return null;})
  : null;
if(tumblerPrivate)teamPlates?.connected();
// Independently installed link-based badge programs. Existing badge accounts
// and regular shipping are never resolved through these routes.
const teamBadges = !SHIPPING_INTEGRATION_PREVIEW && !MOCK_SHOPIFY &&
  SHOPIFY_SHOP==='f375fe-2d' && APP_BASE_URL==='https://checkout.recognition-direct.com'
  ? await import('./company-badges/registry.mjs').then(({configuredPrograms})=>configuredPrograms({
      base:APP_BASE_URL,dataDir:DATA_DIR,graphql:shopifyGraphql,enabled:process.env.TEAM_BADGE_PROGRAMS
    })).catch(()=>{console.error('Team badge configuration unavailable.');return null;})
  : null;
// Keep the invitation-only badge portal isolated from regular checkout.
const lockedBadges = !SHIPPING_INTEGRATION_PREVIEW && !MOCK_SHOPIFY && SHOPIFY_SHOP === 'f375fe-2d' &&
  APP_BASE_URL === 'https://checkout.recognition-direct.com' && process.env.BADGE_REORDERS_DISABLED !== 'true'
  ? await import('./badge-reorders/index.mjs').then(({configureBadgeReorders})=>configureBadgeReorders({
      dataDir:DATA_DIR,base:APP_BASE_URL,graphql:shopifyGraphql
    })).catch(()=>{console.error('Badge reorder storage or mail is unavailable.');return null;})
  : null;
const catalogData = JSON.parse((await readFile(CATALOG_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierAwardsData = JSON.parse((await readFile(PREMIER_AWARDS_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierSoccerAwardsData = JSON.parse((await readFile(PREMIER_SOCCER_AWARDS_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierAcrylicAwardsData = JSON.parse((await readFile(PREMIER_ACRYLIC_AWARDS_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierAwardPlaquesData = JSON.parse((await readFile(PREMIER_AWARD_PLAQUES_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierExecutiveAwardsData = JSON.parse((await readFile(PREMIER_EXECUTIVE_AWARDS_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierGlassCrystalAwardsData = JSON.parse((await readFile(PREMIER_GLASS_CRYSTAL_AWARDS_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierAwardClocksData = JSON.parse((await readFile(PREMIER_AWARD_CLOCKS_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierOfficeAccessoriesData = JSON.parse((await readFile(PREMIER_OFFICE_ACCESSORIES_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierCuttingBoardsData = JSON.parse((await readFile(PREMIER_CUTTING_BOARDS_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierBisonRiverKnivesData = JSON.parse((await readFile(PREMIER_BISON_RIVER_KNIVES_FILE, "utf8")).replace(/^\uFEFF/, ""));
const premierAwardDrinkwareData = JSON.parse((await readFile(PREMIER_AWARD_DRINKWARE_FILE, "utf8")).replace(/^\uFEFF/, ""));
const polarCamelData = JSON.parse((await readFile(POLAR_CAMEL_FILE, "utf8")).replace(/^\uFEFF/, ""));
const catalogByHandle = new Map(catalogData.products.map((product) => [
  product.url.replace(/^\/+/, "").split("?")[0].replace(/-+/g, "-"),
  product,
]));
const catalogQuoteHandler = await createCatalogQuoteHandler({
  databasePath: join(DATA_DIR, "catalog-quotes.sqlite"), products: catalogData.products,
  allowedOrigins: ALLOWED_ORIGINS, baseUrl: APP_BASE_URL, mock: MOCK_SHOPIFY,
});
const premierAwardCatalogs = new Map([
  ["baseball-softball", {
    id: "baseball-softball",
    route: "/baseball-softball-resin-trophies",
    title: "Baseball / Softball Resin Trophies",
    metaDescription: "Order personalized baseball and softball resin trophies for teams, leagues, schools, and tournaments with proof before production.",
    intro: "Choose a trophy, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Baseball and Softball trophy products",
    selectError: "Select a Baseball / Softball trophy.",
    orderType: "premier-baseball-softball-award-order",
    noteLabel: "Baseball / Softball trophy",
    tags: ["baseball-softball-trophies", "proof-required", "jds-premier"],
    products: premierAwardsData.products || [],
  }],
  ["soccer", {
    id: "soccer",
    route: "/soccer-resin-trophies",
    title: "Soccer Resin Trophies",
    metaDescription: "Order personalized soccer resin trophies for teams, leagues, schools, and tournaments with plate text and proof before production.",
    intro: "Choose a soccer trophy, enter your plate wording, and checkout online. We will send a proof before production.",
    galleryLabel: "Soccer trophy products",
    selectError: "Select a soccer trophy.",
    orderType: "premier-soccer-award-order",
    noteLabel: "soccer trophy",
    tags: ["soccer-trophies", "proof-required", "jds-premier"],
    products: premierSoccerAwardsData.products || [],
  }],
  ["acrylic", {
    id: "acrylic",
    route: "/acrylic-awards",
    title: "Acrylic Awards",
    metaDescription: "Order personalized acrylic awards for employee recognition, events, and business milestones with proof before production.",
    intro: "Choose an acrylic award, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Acrylic award products",
    searchLabel: "Search acrylic awards",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "awards",
    plateLabel: "Personalized award text",
    platePlaceholder: "Enter award plate or engraving text. Example:\nTop Sales 2026\nPresented to Jane Smith",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or award wording.",
    submitLabel: "Add acrylic awards to checkout",
    selectError: "Select an acrylic award.",
    orderType: "premier-acrylic-award-order",
    noteLabel: "acrylic award",
    tags: ["acrylic-awards", "proof-required", "jds-premier"],
    products: premierAcrylicAwardsData.products || [],
  }],
  ["plaques", {
    id: "plaques",
    route: "/award-plaques",
    title: "Custom Award Plaques",
    metaDescription: "Order custom award plaques for recognition, memorials, schools, teams, and business awards with proof before production.",
    intro: "Choose a plaque, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Plaque products",
    searchLabel: "Search plaques",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "plaques",
    plateLabel: "Personalized plaque text",
    platePlaceholder: "Enter plaque or engraving text. Example:\nEmployee of the Year\nPresented to Jane Smith",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or plaque wording.",
    submitLabel: "Add plaques to checkout",
    selectError: "Select a plaque.",
    orderType: "premier-award-plaque-order",
    noteLabel: "plaque",
    tags: ["award-plaques", "proof-required", "jds-premier"],
    products: premierAwardPlaquesData.products || [],
  }],
  ["executive-awards", {
    id: "executive-awards",
    route: "/executive-awards",
    title: "Executive Awards",
    metaDescription: "Order personalized executive awards for leadership, service, sales, and corporate recognition with proof before production.",
    intro: "Choose an executive award, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Executive award products",
    searchLabel: "Search executive awards",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "awards",
    plateLabel: "Personalized award text",
    platePlaceholder: "Enter award plate or engraving text. Example:\nLeadership Award\nPresented to Jane Smith",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or award wording.",
    submitLabel: "Add executive awards to checkout",
    selectError: "Select an executive award.",
    orderType: "premier-executive-award-order",
    noteLabel: "executive award",
    tags: ["executive-awards", "proof-required", "jds-premier"],
    products: premierExecutiveAwardsData.products || [],
  }],
  ["glass-crystal-awards", {
    id: "glass-crystal-awards",
    route: "/glass-crystal-awards",
    title: "Glass & Crystal Awards",
    metaDescription: "Order personalized glass and crystal awards for premium recognition, corporate events, and milestone gifts with proof before production.",
    intro: "Choose a glass or crystal award, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Glass and crystal award products",
    searchLabel: "Search glass and crystal awards",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "awards",
    plateLabel: "Personalized award text",
    platePlaceholder: "Enter award plate or engraving text. Example:\nExcellence Award\nPresented to Jane Smith",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or award wording.",
    submitLabel: "Add glass & crystal awards to checkout",
    selectError: "Select a glass or crystal award.",
    orderType: "premier-glass-crystal-award-order",
    noteLabel: "glass or crystal award",
    tags: ["glass-crystal-awards", "proof-required", "jds-premier"],
    products: premierGlassCrystalAwardsData.products || [],
  }],
  ["clocks", {
    id: "clocks",
    route: "/award-clocks",
    title: "Custom Award Clocks",
    metaDescription: "Order custom award clocks for retirement gifts, service awards, donor recognition, and office presentations with proof before production.",
    intro: "Choose a clock, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Clock products",
    searchLabel: "Search clocks",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "clocks",
    plateLabel: "Personalized clock text",
    platePlaceholder: "Enter clock plate or engraving text. Example:\nRetirement Award\nPresented to Jane Smith",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or clock wording.",
    submitLabel: "Add clocks to checkout",
    selectError: "Select a clock.",
    orderType: "premier-award-clock-order",
    noteLabel: "clock",
    tags: ["award-clocks", "proof-required", "jds-premier"],
    products: premierAwardClocksData.products || [],
  }],
  ["office-accessories", {
    id: "office-accessories",
    route: "/office-accessories",
    title: "Personalized Office Accessories",
    metaDescription: "Order personalized office accessories, desk gifts, and recognition items for businesses and events with proof before production.",
    intro: "Choose an office accessory, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Office accessory products",
    searchLabel: "Search office accessories",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "items",
    plateLabel: "Personalization text",
    platePlaceholder: "Enter personalization text. Example:\nJane Smith\nSales Manager",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or personalization.",
    submitLabel: "Add office accessories to checkout",
    selectError: "Select an office accessory.",
    orderType: "premier-office-accessory-order",
    noteLabel: "office accessory",
    tags: ["office-accessories", "proof-required", "jds-premier"],
    products: premierOfficeAccessoriesData.products || [],
  }],
  ["cutting-boards", {
    id: "cutting-boards",
    route: "/cutting-boards",
    title: "Cutting Boards",
    metaDescription: "Order personalized cutting boards and serving boards for gifts, awards, events, and appreciation programs with proof before production.",
    intro: "Choose a cutting board or serving board, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Cutting board products",
    searchLabel: "Search cutting boards",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "boards",
    plateLabel: "Personalization text",
    platePlaceholder: "Enter engraving text. Example:\nThe Martinez Family\nEst. 2026",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or engraving.",
    submitLabel: "Add cutting boards to checkout",
    selectError: "Select a cutting board.",
    orderType: "premier-cutting-board-order",
    noteLabel: "cutting board",
    tags: ["cutting-boards", "proof-required", "jds-premier"],
    products: premierCuttingBoardsData.products || [],
  }],
  ["bison-river-knives", {
    id: "bison-river-knives",
    route: "/bison-river-knives",
    title: "Bison River Knives",
    metaDescription: "Order personalized Bison River knives and multitools for gifts, awards, team recognition, and incentives with proof before production.",
    intro: "Choose a Bison River knife or tool, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Bison River knife products",
    searchLabel: "Search Bison River knives",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "items",
    plateLabel: "Personalization text",
    platePlaceholder: "Enter engraving text. Example:\nRoth Ward\nThank you 2026",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or engraving.",
    submitLabel: "Add Bison River items to checkout",
    selectError: "Select a Bison River item.",
    orderType: "premier-bison-river-knife-order",
    noteLabel: "Bison River item",
    tags: ["bison-river-knives", "proof-required", "jds-premier"],
    products: premierBisonRiverKnivesData.products || [],
  }],
  ["award-drinkware", {
    id: "award-drinkware",
    route: "/award-drinkware",
    title: "Award Drinkware",
    metaDescription: "Order personalized award drinkware for recognition gifts, events, teams, and business appreciation with proof before production.",
    intro: "Choose award drinkware, enter your personalization, and checkout online. We will send a proof before production.",
    galleryLabel: "Award drinkware products",
    searchLabel: "Search award drinkware",
    searchPlaceholder: "Search by name, style, option, or SKU",
    itemPlural: "items",
    plateLabel: "Personalization text",
    platePlaceholder: "Enter engraving text. Example:\nJane Smith\nRecognition Direct",
    notesPlaceholder: "Tell us anything else we should know about layout, deadline, logo placement, or engraving.",
    submitLabel: "Add award drinkware to checkout",
    selectError: "Select an award drinkware item.",
    orderType: "premier-award-drinkware-order",
    noteLabel: "award drinkware",
    tags: ["award-drinkware", "proof-required", "jds-premier"],
    products: premierAwardDrinkwareData.products || [],
  }],
]);
for (const catalog of premierAwardCatalogs.values()) {
  catalog.bySku = new Map(catalog.products.map((product) => [product.sku, product]));
}
const POLAR_CAMEL_CATEGORIES = [
  {
    id: "tumblers",
    title: "Tumblers",
    description: "Everyday Polar Camel tumblers for staff gifts, events, teams, and customer thank-you gifts.",
    pageIntro: "Choose personalized Polar Camel tumblers, pick a color, add logo or name details, and checkout online. We will send a proof before production.",
  },
  {
    id: "water-bottles",
    title: "Water Bottles",
    description: "Reusable bottles for teams, schools, leagues, job sites, giveaways, and company gear.",
    pageIntro: "Order personalized Polar Camel water bottles with color choices, logo or name details, local pickup, shipping, and proof before production.",
  },
  {
    id: "mugs",
    title: "Mugs",
    description: "Insulated mugs and travel mugs for offices, appreciation gifts, and branded merchandise.",
    pageIntro: "Shop personalized Polar Camel mugs and travel mugs with color choices, quantity pricing, and proof before production.",
  },
  {
    id: "pet-bowls",
    title: "Pet Bowls",
    description: "Personalized pet bowls for gifts, raffles, clubs, and branded promotions.",
    pageIntro: "Choose personalized Polar Camel pet bowls and gift items with proof before production.",
  },
  {
    id: "barware-gifts",
    title: "Barware & Gifts",
    description: "Beverage holders, glassware, decanters, wine items, and gift sets.",
    pageIntro: "Shop Polar Camel barware, beverage holders, glassware, decanters, and gift sets with personalization options.",
  },
  {
    id: "accessories",
    title: "Accessories",
    description: "Replacement lids, straws, boots, handles, and bottle accessories.",
    pageIntro: "Find Polar Camel replacement lids, straws, boots, handles, and bottle accessories.",
  },
];
const POLAR_CAMEL_CATEGORY_BY_ID = new Map(POLAR_CAMEL_CATEGORIES.map((category) => [category.id, category]));
const POLAR_CAMEL_CATEGORY_PRIORITY = new Map(POLAR_CAMEL_CATEGORIES.map((category, index) => [category.id, index]));

function polarCamelCategoryForProduct(product) {
  const title = String(product?.title || "");
  const type = String(product?.type || "");
  const text = `${title} ${type}`.toLowerCase();

  if (/^(slider lid|magnetic lid|snap lid|handle|straw)/i.test(title) || /\b(carabiner|boot)\b/i.test(title)) {
    return POLAR_CAMEL_CATEGORY_BY_ID.get("accessories");
  }
  if (/bowl/i.test(text)) return POLAR_CAMEL_CATEGORY_BY_ID.get("pet-bowls");
  if (/mug/i.test(text)) return POLAR_CAMEL_CATEGORY_BY_ID.get("mugs");
  if (/water bottle/i.test(text) || type === "Water Bottle") return POLAR_CAMEL_CATEGORY_BY_ID.get("water-bottles");
  if (/tumbler|sippy cup|pilsner/i.test(text) || /Tumbler/i.test(type)) return POLAR_CAMEL_CATEGORY_BY_ID.get("tumblers");
  if (/beverage holder|chiller|decanter|wine|glass/i.test(text) || /Beverage Holder|Glassware|Decanter|Wine/i.test(type)) {
    return POLAR_CAMEL_CATEGORY_BY_ID.get("barware-gifts");
  }
  return POLAR_CAMEL_CATEGORY_BY_ID.get("barware-gifts");
}

// Hold these two options while their exact JDS templates are unavailable.
const polarCamelTemplateHolds = new Set(["DCS303S", "PCG116"]);
const polarCamelProducts = (polarCamelData.products || [])
  .filter((product) => !/sublimatable/i.test(product.title || ""))
  .map((product) => ({
    ...product,
    categoryId: polarCamelCategoryForProduct(product)?.id || "barware-gifts",
    variants: (product.variants || []).filter((variant) => !polarCamelTemplateHolds.has(variant.sku) && !/sublimatable/i.test([
      variant.title,
      variant.optionValue,
      variant.description,
      variant.sku,
    ].join(" "))),
  }))
  .filter((product) => (product.variants || []).length > 0)
  .sort((a, b) => {
  const typePriority = new Map([
    ["Tumbler", 0],
    ["Water Bottle", 1],
    ["Mug", 2],
    ["Beverage Holder", 3],
    ["Wine Tumbler", 4],
    ["Bowl", 5],
    ["Glassware", 6],
    ["Decanter", 7],
    ["Polar Camel Wine Chiller", 8],
    ["Straw", 9],
  ]);
  const accessoryPattern = /^(slider lid|magnetic lid|snap lid|handle|polar camel water bottle carabiner)|\bboot\b/i;
  const specialtyPattern = /\/|ghost|rose gold|prism|leatherette|silicone grip/i;
  const aCategoryPriority = POLAR_CAMEL_CATEGORY_PRIORITY.get(a.categoryId) ?? 99;
  const bCategoryPriority = POLAR_CAMEL_CATEGORY_PRIORITY.get(b.categoryId) ?? 99;
  if (aCategoryPriority !== bCategoryPriority) return aCategoryPriority - bCategoryPriority;
  const aAccessory = accessoryPattern.test(a.title || "") ? 20 : 0;
  const bAccessory = accessoryPattern.test(b.title || "") ? 20 : 0;
  const aSpecialty = specialtyPattern.test(a.title || "") ? 5 : 0;
  const bSpecialty = specialtyPattern.test(b.title || "") ? 5 : 0;
  const aPriority = (typePriority.get(a.type) ?? 10) + aAccessory + aSpecialty;
  const bPriority = (typePriority.get(b.type) ?? 10) + bAccessory + bSpecialty;
  if (aPriority !== bPriority) return aPriority - bPriority;
  const aVariantCount = (a.variants || []).length;
  const bVariantCount = (b.variants || []).length;
  if (aVariantCount !== bVariantCount) return bVariantCount - aVariantCount;
  return String(a.title || "").localeCompare(String(b.title || ""));
  });
const polarCamelProductByHandle = new Map(polarCamelProducts.map((product) => [product.handle, product]));
const polarCamelVariantBySku = new Map(polarCamelProducts.flatMap((product) => (
  (product.variants || []).map((variant) => [variant.sku, { product, variant }])
)));

function json(res, status, payload, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(payload));
}

function corsHeaders(req) {
  const origin = req.headers.origin || "";
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    ...(/^\/api\/catalog-checkout(?:\?|$)/.test(req.url || "") ? { "Access-Control-Allow-Credentials": "true" } : {}),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": req.headers["access-control-request-headers"] || "Content-Type, Accept, X-Requested-With",
    "Vary": "Origin, Access-Control-Request-Headers",
  };
}

function html(res, status, markup, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "X-Robots-Tag": "noindex, nofollow",
    ...headers,
  });
  res.end(markup);
}

function cleanText(value, maxLength = 500) {
  return String(value || "").trim().slice(0, maxLength);
}

function readPositiveNumber(value, label) {
  const number = Number.parseFloat(String(value || ""));
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${label} must be greater than zero.`);
  return number;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#039;",
  })[character]);
}

function absoluteCheckoutUrl(value) {
  const text = String(value || "").trim();
  if (/^https?:\/\//i.test(text)) return text;
  return `${APP_BASE_URL}${text.startsWith("/") ? "" : "/"}${text}`;
}

function checkoutSeoTags({ title, description, path, image = "https://recognition-direct.com/assets/name-badges/1x3-white-no-frame.png" }) {
  const url = absoluteCheckoutUrl(path);
  const imageUrl = absoluteCheckoutUrl(image);
  return `
  <link rel="canonical" href="${escapeHtml(url)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(url)}">
  <meta property="og:type" content="website">
  <meta property="og:image" content="${escapeHtml(imageUrl)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(imageUrl)}">`;
}

const PRODUCT_TRUST_BLOCKS = {
  "name-badges": [
    { title: "Name lists made easy", text: "Type badge names or upload a text file before checkout." },
    { title: "Proof before production", text: "We send a badge layout proof before making your order." },
    { title: "Express One ready", text: "Order extra badge inventory now and release badges as needed." },
  ],
  solar: [
    { title: "Built for solar jobs", text: "Upload the PDF plan sheet or enter custom plate text online." },
    { title: "Pickup or shipping", text: "Local pickup for San Diego jobs or shipping for lightweight solar orders." },
    { title: "Proof before production", text: "We review solar placards and plates before production starts." },
  ],
  awards: [
    { title: "Personalized award text", text: "Add plate wording or engraving notes before checkout." },
    { title: "Quantity pricing shown", text: "Tiered pricing updates as you choose the item and quantity." },
    { title: "Proof before production", text: "We send a layout proof before personalized awards are made." },
  ],
  "polar-camel": [
    { title: "Personalized drinkware", text: "Add names, logos, or artwork notes before checkout." },
    { title: "Color and style choices", text: "Choose from available Polar Camel items and colors." },
    { title: "Proof before production", text: "We review personalization details before production starts." },
  ],
  default: [
    { title: "Proof before production", text: "We review your order and send a proof before production." },
    { title: "Family run since 1984", text: "Local help from Recognition Direct before anything is made." },
    { title: "Pickup or shipping", text: "Choose convenient pickup or shipping during checkout." },
  ],
};

function productTrustBlockCss() {
  return `
    .rd-product-trust{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:18px 0 24px}
    .rd-product-trust__item{border:1px solid #d9e1ef;background:#f8fafd;padding:14px 16px}
    .rd-product-trust__title{margin:0 0 5px;font-weight:800;color:#111827;line-height:1.2}
    .rd-product-trust__text{margin:0;color:#475569;font-size:14px;line-height:1.45}
    @media (max-width:760px){.rd-product-trust{grid-template-columns:1fr;margin:14px 0 20px}.rd-product-trust__item{padding:12px 14px}}
  `;
}

function productTrustBlocksHtml(kind = "default") {
  const blocks = PRODUCT_TRUST_BLOCKS[kind] || PRODUCT_TRUST_BLOCKS.default;
  return `<style>${productTrustBlockCss()}</style><section class="rd-product-trust" aria-label="Why order from Recognition Direct">${blocks.map((block) => `
      <div class="rd-product-trust__item">
        <p class="rd-product-trust__title">${escapeHtml(block.title)}</p>
        <p class="rd-product-trust__text">${escapeHtml(block.text)}</p>
      </div>`).join("")}
    </section>`;
}

function parseNameBadgePriceBreaks(value) {
  return String(value || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [minimumQuantity, unitPrice] = part.split(":").map((entry) => Number.parseFloat(entry));
      return Number.isFinite(minimumQuantity) && Number.isFinite(unitPrice) && minimumQuantity > 0 && unitPrice >= 0
        ? { minimumQuantity: Math.floor(minimumQuantity), unitPrice }
        : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.minimumQuantity - b.minimumQuantity);
}

function priceForQuantity(priceBreaks, quantity, label) {
  let price = null;
  for (const priceBreak of priceBreaks) {
    if (quantity >= priceBreak.minimumQuantity) price = priceBreak.unitPrice;
  }
  if (price === null) throw new Error(`${label} pricing is not configured yet.`);
  return Number(price.toFixed(2));
}

const DEFAULT_EXPRESS_ONE_CUSTOMERS = [
  {
    id: "demo-express-one",
    accessCode: "demo",
    company: "Demo Express One Customer",
    contactName: "Sample Customer",
    email: "customer@example.com",
    phone: "619-000-0000",
    shippingBalance: 18.95,
    originalOrderPrice: 550,
    originalOrderDate: "2026-06-01",
    reorderUrl: `${APP_BASE_URL}/name-badges`,
    notes: "Replace this demo record with a real customer when you are ready.",
    items: [
      {
        id: "staff-white-1x3",
        title: 'White 1" x 3" Staff Name Badge',
        description: "White badge, no frame, magnetic fastener. Proof before production.",
        image: "/assets/name-badges/1x3-white-no-frame.png",
        originalQuantity: 500,
        quantityRemaining: 42,
        originalOrderPrice: 2750,
      },
    ],
  },
];

async function readJsonFile(pathname, fallback) {
  try {
    return JSON.parse(await readFile(pathname, "utf8"));
  } catch {
    await writeFile(pathname, JSON.stringify(fallback, null, 2));
    return fallback;
  }
}

async function expressOneCustomers() {
  const customers = await readJsonFile(EXPRESS_ONE_FILE, DEFAULT_EXPRESS_ONE_CUSTOMERS);
  return Array.isArray(customers) ? customers : DEFAULT_EXPRESS_ONE_CUSTOMERS;
}

async function writeExpressOneCustomers(customers) {
  await writeFile(EXPRESS_ONE_FILE, JSON.stringify(customers, null, 2));
}

async function expressOneCustomer(id, accessCode = "") {
  const customers = await expressOneCustomers();
  const customer = customers.find((entry) => entry.id === id);
  if (!customer) return null;
  if (customer.accessCode && customer.accessCode !== accessCode) return null;
  return customer;
}

function expressOneItemStatus(item) {
  const originalQuantity = Math.max(0, Number(item.originalQuantity || 0));
  const quantityRemaining = Math.max(0, Number(item.quantityRemaining || 0));
  const percentRemaining = originalQuantity > 0 ? (quantityRemaining / originalQuantity) * 100 : 0;
  return {
    originalQuantity,
    quantityRemaining,
    percentRemaining,
    lowInventory: originalQuantity > 0 && percentRemaining < 10,
  };
}

function expressOnePortalUrl(customer) {
  return `${APP_BASE_URL}/express-one/customer/${encodeURIComponent(customer.id)}?code=${encodeURIComponent(customer.accessCode || "")}`;
}

function expressOneReorderUrl(customer, item) {
  const baseUrl = customer.reorderUrl || `${APP_BASE_URL}/name-badges`;
  return `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}express_one=reorder&customer=${encodeURIComponent(customer.id)}&item=${encodeURIComponent(item.id)}`;
}

function expressOneShippingPaymentLabel(value) {
  if (value === "pay-now") return "Customer wants to pay shipping now";
  if (value === "add-balance") return "Add shipping to QuickBooks balance";
  return value || "Not selected";
}

async function queueExpressOneLowInventoryEmail(customer, item) {
  if (!customer.email) return null;
  const status = expressOneItemStatus(item);
  if (!status.lowInventory) return null;
  const queued = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    type: "express-one-low-inventory",
    to: customer.email,
    customerId: customer.id,
    company: customer.company,
    itemId: item.id,
    itemTitle: item.title,
    quantityRemaining: status.quantityRemaining,
    percentRemaining: Number(status.percentRemaining.toFixed(1)),
    reorderUrl: expressOneReorderUrl(customer, item),
    subject: `Express One reorder reminder for ${item.title}`,
    body: `Your Express One inventory for ${item.title} is below 10%. You have ${status.quantityRemaining} remaining. Reorder here: ${expressOneReorderUrl(customer, item)}`,
  };
  await writeFile(join(EXPRESS_ONE_EMAIL_DIR, `${queued.id}.json`), JSON.stringify(queued, null, 2));
  return queued;
}

function nameBadgeUnitPrice(quantity, frame, fastener, finish) {
  if (quantity >= 1500) throw new Error("Quantities of 1500 or more are by quote. Please contact us for pricing.");
  const basePriceBreaks = frame === "no-frame" ? NAME_BADGE_NO_FRAME_PRICE_BREAKS : NAME_BADGE_BASE_PRICE_BREAKS;
  const basePrice = priceForQuantity(basePriceBreaks, quantity, "Name badge");
  const magnetPrice = fastener === "magnetic" ? priceForQuantity(NAME_BADGE_MAGNET_PRICE_BREAKS, quantity, "Magnet fastener") : 0;
  const domePrice = finish === "epoxy-dome" ? priceForQuantity(NAME_BADGE_DOME_PRICE_BREAKS, quantity, "Epoxy dome finish") : 0;
  return Number((basePrice + magnetPrice + domePrice).toFixed(2));
}

function nameBadgeOption(formData, name, allowed, label) {
  const value = field(formData, name, 100);
  if (!allowed.includes(value)) throw new Error(`Select a valid ${label}.`);
  return value;
}

function nameBadgeLabel(value) {
  return ({
    "1x3": "1\" x 3\"",
    "1-5x3": "1.5\" x 3\"",
    white: "White",
    "brushed-gold": "Brushed Gold",
    "brushed-silver": "Brushed Silver",
    "no-frame": "No Frame",
    "silver-frame": "Silver Frame",
    "gold-frame": "Gold Frame",
    magnetic: "Magnetic",
    pin: "Pin",
    standard: "Standard",
    "epoxy-dome": "Epoxy Dome",
  })[value] || value;
}

function nameBadgePriceChartHtml() {
  const quantities = NAME_BADGE_BASE_PRICE_BREAKS.map((priceBreak) => priceBreak.minimumQuantity);
  const quantityLabels = ["1-9", "10-24", "25-49", "50-99", "100-249", "250-499", "500-999", "1000-1499"];
  const priceCell = (priceBreaks, quantity) => `$${priceForQuantity(priceBreaks, quantity, "Name badge").toFixed(2)}`;
  const row = (label, priceBreaks) => `<div class="badge-price-chart__row">
    <strong>${escapeHtml(label)}</strong>
    <div class="badge-price-chart__prices">
      ${quantities.map((quantity, index) => `<span><b>${quantityLabels[index]}</b>${priceCell(priceBreaks, quantity)}</span>`).join("")}
    </div>
  </div>`;
  return `<div class="badge-price-chart" aria-label="Name badge quantity price chart">
    <h2>Quantity Pricing</h2>
    <div class="badge-price-chart__list">
      ${row("No Frame", NAME_BADGE_NO_FRAME_PRICE_BREAKS)}
      ${row("Silver / Gold Frame", NAME_BADGE_BASE_PRICE_BREAKS)}
      ${row("Magnetic add-on", NAME_BADGE_MAGNET_PRICE_BREAKS)}
      ${row("Epoxy Dome add-on", NAME_BADGE_DOME_PRICE_BREAKS)}
    </div>
    <p>Pin back is included. Quantities of 1500+ are by quote.</p>
  </div>`;
}

function publicAssetResponseHeaders(name) {
  return name.toLowerCase().endsWith(".png")
    ? "image/png"
    : "application/octet-stream";
}

function buildNameBadgeInput(formData) {
  const quantity = Math.max(1, Math.floor(readPositiveNumber(formData.get("order_quantity"), "Quantity")));
  const frame = nameBadgeOption(formData, "badge_frame", ["no-frame", "silver-frame", "gold-frame"], "frame");
  const fastener = nameBadgeOption(formData, "badge_fastener", ["magnetic", "pin"], "fastener");
  const finish = nameBadgeOption(formData, "badge_finish", ["standard", "epoxy-dome"], "finish");
  const unitPrice = nameBadgeUnitPrice(quantity, frame, fastener, finish);
  return {
    quantity,
    unitPrice,
    totalPrice: Number((quantity * unitPrice).toFixed(2)),
    size: nameBadgeOption(formData, "badge_size", ["1x3", "1-5x3"], "badge size"),
    color: nameBadgeOption(formData, "badge_color", ["white", "brushed-gold", "brushed-silver"], "badge color"),
    frame,
    fastener,
    finish,
  };
}

async function readRequestBody(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw new Error("Upload is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function requestFormData(req) {
  const body = await readRequestBody(req);
  const request = new Request(`${APP_BASE_URL}${req.url}`, {
    method: "POST",
    headers: { "content-type": req.headers["content-type"] || "" },
    body,
  });
  const formData = await request.formData();
  req.orderAttribution = readOrderAttribution(formData.get("rd_attribution"));
  return formData;
}

async function saveUpload(file) {
  if (!file || typeof file === "string" || file.size === 0) return "";
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} exceeds the ${MAX_FILE_MB} MB artwork limit.`);
  const extension = extname(file.name).toLowerCase();
  if (!ALLOWED_FILE_EXTENSIONS.has(extension)) throw new Error(`${file.name} has an unsupported file type.`);
  const storedName = `${randomUUID()}${extension}`;
  await writeFile(join(UPLOAD_DIR, storedName), Buffer.from(await file.arrayBuffer()));
  return `${APP_BASE_URL}/uploads/${storedName}`;
}

async function getShopifyToken() {
  if (cachedToken && Date.now() < tokenExpiresAt - 60_000) return cachedToken;
  if (!SHOPIFY_CLIENT_ID || !SHOPIFY_CLIENT_SECRET) {
    throw new Error("Shopify app credentials are not configured.");
  }

  const response = await fetch(`https://${SHOPIFY_SHOP}.myshopify.com/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: SHOPIFY_CLIENT_ID,
      client_secret: SHOPIFY_CLIENT_SECRET,
    }),
  });
  if (!response.ok) throw new Error(`Shopify token request failed (${response.status}).`);
  const payload = await response.json();
  cachedToken = payload.access_token;
  tokenExpiresAt = Date.now() + Number(payload.expires_in || 86_399) * 1000;
  return cachedToken;
}

async function shopifyGraphql(query, variables) {
  const response = await fetch(`https://${SHOPIFY_SHOP}.myshopify.com/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": await getShopifyToken(),
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) throw new Error(`Shopify GraphQL request failed (${response.status}).`);
  const payload = await response.json();
  if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join(" "));
  return payload.data;
}

function field(formData, name, maxLength = 500) {
  return cleanText(formData.get(name), maxLength);
}

function attribute(key, value) {
  return value ? { key, value } : null;
}

function deliveryMethodLabel(value) {
  if (value === "pickup-la-mesa") return "Pickup at La Mesa";
  if (value === "pickup-pine-valley") return "Pickup at Pine Valley";
  if (value === "pickup-spring-valley") return SPRING_VALLEY_PICKUP_LABEL;
  if (value === "league-billed") return "Billed to Jamul AYSO";
  return "Ship";
}

function defaultedDeliveryMethodValue(formData, defaultValue = "ship", is13ozBanner = false) {
  const selected = validateDeliveryMethod(field(formData, "delivery_method") || defaultValue, is13ozBanner);
  formData.set("delivery_method", selected);
  return selected;
}

function premierAwardTier(product, quantity) {
  const caseQuantity = Math.max(1, Number(product.caseQuantity || 1));
  const prices = product.prices || {};
  const tiers = [
    { minimumQuantity: caseQuantity * 40, unitPrice: prices.fortyCases, label: "40 case price" },
    { minimumQuantity: caseQuantity * 20, unitPrice: prices.twentyCases, label: "20 case price" },
    { minimumQuantity: caseQuantity * 10, unitPrice: prices.tenCases, label: "10 case price" },
    { minimumQuantity: caseQuantity * 5, unitPrice: prices.fiveCases, label: "5 case price" },
    { minimumQuantity: caseQuantity, unitPrice: prices.oneCase, label: "case price" },
    { minimumQuantity: 1, unitPrice: prices.lessThanCase, label: "less than case price" },
  ];
  const tier = tiers.find((entry) => quantity >= entry.minimumQuantity && Number.isFinite(entry.unitPrice));
  if (!tier) throw new Error("Pricing is not configured for this trophy.");
  return tier;
}

function premierAwardCatalog(id) {
  return premierAwardCatalogs.get(cleanText(id, 80)) || premierAwardCatalogs.get("baseball-softball");
}

function buildPremierAwardInput(formData) {
  const catalog = premierAwardCatalog(formData.get("catalog"));
  const product = catalog.bySku.get(field(formData, "sku", 80));
  if (!product) throw new Error(catalog.selectError);
  const quantity = Math.max(1, Math.floor(readPositiveNumber(formData.get("order_quantity"), "Quantity")));
  const tier = premierAwardTier(product, quantity);
  const unitPrice = Number(tier.unitPrice.toFixed(2));
  return {
    catalog,
    product,
    quantity,
    tier,
    unitPrice,
    totalPrice: Number((unitPrice * quantity).toFixed(2)),
  };
}

function polarCamelTier(variant, quantity) {
  const caseQuantity = Math.max(1, Number(variant.caseQuantity || 1));
  const prices = variant.prices || {};
  const tiers = [
    { minimumQuantity: caseQuantity * 40, unitPrice: prices.fortyCases, label: "40 case price" },
    { minimumQuantity: caseQuantity * 20, unitPrice: prices.twentyCases, label: "20 case price" },
    { minimumQuantity: caseQuantity * 10, unitPrice: prices.tenCases, label: "10 case price" },
    { minimumQuantity: caseQuantity * 5, unitPrice: prices.fiveCases, label: "5 case price" },
    { minimumQuantity: caseQuantity, unitPrice: prices.oneCase, label: "case price" },
    { minimumQuantity: 1, unitPrice: prices.lessThanCase, label: "less than case price" },
  ];
  const tier = tiers.find((entry) => quantity >= entry.minimumQuantity && Number.isFinite(entry.unitPrice));
  if (!tier) throw new Error("Pricing is not configured for this Polar Camel item.");
  return tier;
}

function buildPolarCamelInput(formData) {
  const selected = polarCamelVariantBySku.get(field(formData, "sku", 80));
  if (!selected) throw new Error("Select a Polar Camel item.");
  const quantity = Math.max(1, Math.floor(readPositiveNumber(formData.get("order_quantity"), "Quantity")));
  const tier = polarCamelTier(selected.variant, quantity);
  const unitPrice = Number(tier.unitPrice.toFixed(2));
  return {
    product: selected.product,
    variant: selected.variant,
    quantity,
    tier,
    unitPrice,
    totalPrice: Number((unitPrice * quantity).toFixed(2)),
  };
}

function productHandle(value) {
  return cleanText(value, 255).replace(/^\/+/, "").split("?")[0].replace(/-+/g, "-");
}

function catalogPricingOverride(product) {
  const handle = productHandle(product.url);
  return CATALOG_PRICE_OVERRIDES.get(handle) || null;
}

function yardSignHStakeSize(value) {
  return YARD_SIGN_H_STAKE_SIZES.find((size) => size.key === String(value || "")) || YARD_SIGN_H_STAKE_SIZES[0];
}

function yardSignStakeChoice(value) {
  const choice = YARD_SIGN_STAKE_CHOICES.find((option) => option.key === value);
  if (!choice) throw new Error("Choose with H-stake or without H-stake before adding your yard sign to the cart.");
  return choice;
}

function yardSignPrintSides(value = "1") {
  const sides = YARD_SIGN_PRINT_SIDES.find((option) => option.key === value);
  if (!sides) throw new Error("Choose one-sided or two-sided printing for your yard sign.");
  return sides;
}

function yardSignUnitPrice(values) {
  const size = yardSignHStakeSize(values.yard_sign_size);
  return yardSignPrintSides(values.yard_sign_sides).key === "2" ? size.doubleSidedUnitPrice : size.unitPrice;
}

function fixedCatalogSize(handle, value) {
  const sizes = FIXED_CATALOG_SIZE_SETS.get(handle);
  if (!sizes) return null;
  return sizes.find((size) => size.key === String(value || "")) || sizes[0];
}

function fixedCatalogUnitPrice(handle, input, quotedUnitPrice) {
  const selectedSize = fixedCatalogSize(handle, input.values?.size);
  if (!selectedSize) return quotedUnitPrice;
  return Number(Math.max(0, quotedUnitPrice - selectedSize.oldBasePrice + selectedSize.unitPrice).toFixed(2));
}

function yardSignHStakeAttrs() {
  return [{
    key: "yard_sign_size",
    label: "Size",
    component: "select",
    visible: null,
    options: YARD_SIGN_H_STAKE_SIZES.map((size) => ({
      key: size.key,
      label: size.label,
      default: size.default === true,
      visible: null,
    })),
  }, {
    key: "yard_sign_sides",
    label: "Printed sides",
    component: "select",
    visible: null,
    options: YARD_SIGN_PRINT_SIDES.map((sides) => ({ ...sides, visible: null })),
  }, {
    key: "yard_sign_stake",
    label: "H-stake (required)",
    component: "select",
    visible: null,
    options: [
      { key: "", label: "Select an option", default: true, visible: null },
      ...YARD_SIGN_STAKE_CHOICES.map((choice) => ({ key: choice.key, label: choice.label, visible: null })),
    ],
  }];
}

function catalogAttributeIsHidden(product, attr) {
  const handle = productHandle(product.url);
  if (handle === "coroplast" && attr.key === "hot_size") return true;
  if (handle === YARD_SIGN_H_STAKE_HANDLE) return true;
  if (handle === REFLECTIVE_ALUMINUM_SIGN_HANDLE && attr.key === "material") return true;
  return handle === "table-top-banner-stand" && attr.key === "lamination";
}

function verifiedRetractableOptions(product, version) {
  return ["standard-retractable", "deluxe-retractable"].includes(productHandle(product.url)) && version === "verified-led-v1";
}

function catalogOptionIsHidden(product, attr, option, verifiedStand = false) {
  const handle = productHandle(product.url);
  if (handle === "13oz-vinyl-banner" && attr.key === "sides" && String(option.key) !== "1") return true;
  if (handle === "pvc-board" && attr.key === "grommet" && option.key === "custom_hole_punch") return true;
  if (!verifiedStand && ["standard-retractable", "deluxe-retractable", "sd-retractable"].includes(handle) && attr.key === "led" && String(option.key) === "2") return true;
  if (handle === "step-repeat-backdrop" && attr.key === "size" && String(option.key) === "custom") return true;
  return false;
}

function normalizeCatalogValues(product, sourceValues, verifiedStand = false) {
  const values = { ...sourceValues };
  const handle = productHandle(product.url);
  if (!verifiedStand && ["standard-retractable", "deluxe-retractable", "sd-retractable"].includes(handle) && String(values.led) === "2") values.led = "1";
  if (verifiedStand && values.hardware === "p") values.led = "0";
  if (handle === "step-repeat-backdrop" && String(values.size) === "custom") values.size = "120x96";
  if (handle === "coroplast") values.hot_size = "custom";
  if (handle === YARD_SIGN_H_STAKE_HANDLE) values.yard_sign_size = yardSignHStakeSize(values.yard_sign_size).key;
  if (FIXED_CATALOG_SIZE_SETS.has(handle)) values.size = fixedCatalogSize(handle, values.size).key;
  return values;
}

function catalogDisplayTitle(product) {
  const handle = productHandle(product.url);
  if (handle === "coroplast") return "Coroplast / Yard Signs";
  return product.title;
}

function catalogAttributeLabel(product, attr) {
  const handle = productHandle(product.url);
  if (handle === "coroplast" && attr.key === "hardware") return "Yard Stake";
  if (!attr.label && ["flag_pole", "flag_pole_tab"].includes(attr.key)) return "Hardware";
  if (!attr.label && attr.key === "sign_h_stake_tab") return "Yard Sign Package";
  if (!attr.label && attr.key === "tent_hardware") return "Tent Package";
  if (!attr.label && attr.key === "tent_wall") return "Wall Type";
  if (!attr.label && attr.key === "design") return "Design";
  if (attr.key === "hardware" && attr.label && attr.label !== "Hardware") return attr.label;
  if (attr.key === "hardware") return "Package";
  return (attr.label || attr.key).replace(/\s+/g, " ").trim();
}

function catalogSizeAttribute(product) {
  return (product.attrs?.attrs || []).find((attr) => attr.component === "size") || null;
}

function catalogCustomSizeControl(product) {
  const sizeAttr = catalogSizeAttribute(product);
  const visibilityRule = (sizeAttr?.visible || []).find((rule) => rule.op === "=" && rule.key && rule.value);
  if (!visibilityRule) return null;

  const controller = (product.attrs?.attrs || []).find((attr) => attr.key === visibilityRule.key);
  if (!controller?.options?.length) return null;

  const presets = controller.options
    .filter((option) => /^\d+(\.\d+)?x\d+(\.\d+)?$/.test(String(option.key || "")))
    .map((option) => {
      const [width, height] = String(option.key).split("x").map((part) => Number(part) || 0);
      return {
        key: option.key,
        label: option.label || option.key,
        width,
        height,
        default: option.default === true,
      };
    });

  if (!presets.length) return null;
  return {
    key: controller.key,
    customValue: visibilityRule.value,
    presets,
  };
}

function defaultCatalogValues(product) {
  return Object.fromEntries((product.attrs?.attrs || []).flatMap((attr) => {
    const selected = (attr.options || []).find((option) => option.default === true);
    return selected ? [[attr.key, selected.key]] : [];
  }));
}

function sizeParts(value) {
  const [width, height] = String(value || "0x0").split("x").map((part) => Number(part) || 0);
  return { width, height, area: width * height, shortSide: Math.min(width, height), longSide: Math.max(width, height) };
}

function matchesCatalogRule(values, rule) {
  if (rule.op === "group") return matchesCatalogRules(values, rule.value || []);
  const actual = String(values[rule.key] ?? "");
  const expected = String(rule.value ?? "");
  if (rule.op === "=") return actual === expected;
  if (rule.op === "!=") return actual !== expected;
  const size = sizeParts(actual);
  const number = Number(expected);
  if (rule.op === "area<") return size.area < number;
  if (rule.op === "area>") return size.area > number;
  if (rule.op === "ss<") return size.shortSide < number;
  if (rule.op === "ss>") return size.shortSide > number;
  if (rule.op === "ls<") return size.longSide < number;
  if (rule.op === "ls>") return size.longSide > number;
  return true;
}

function matchesCatalogRules(values, rules) {
  return (rules || []).reduce((result, rule, index) => {
    const matches = matchesCatalogRule(values, rule);
    if (index === 0) return rule.logic === "and_not" ? !matches : matches;
    if (rule.logic === "or") return result || matches;
    if (rule.logic === "and_not") return result && !matches;
    return result && matches;
  }, true);
}

function applyCatalogActions(product, sourceValues) {
  const values = { ...sourceValues };
  for (let pass = 0; pass < 10; pass += 1) {
    let changed = false;
    for (const attr of product.attrs?.attrs || []) {
      for (const action of attr.action || []) {
        if (action.type !== "change" || !matchesCatalogRules(values, action.match)) continue;
        for (const change of action.change || []) {
          if (String(values[change.key] ?? "") === String(change.value ?? "")) continue;
          values[change.key] = change.value;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return values;
}

function catalogOptions(formData) {
  try {
    return JSON.parse(field(formData, "catalog_options", 20_000) || "{}");
  } catch {
    throw new Error("Product options could not be read.");
  }
}

function selectedCatalogAttributes(product, values) {
  const handle = productHandle(product.url);
  if (handle === YARD_SIGN_H_STAKE_HANDLE) {
    return [
      attribute("Size", yardSignHStakeSize(values.yard_sign_size).label),
      attribute("# of Sides", yardSignPrintSides(values.yard_sign_sides).label),
      attribute("Package", yardSignStakeChoice(values.yard_sign_stake).package),
      attribute("H-stake", yardSignStakeChoice(values.yard_sign_stake).label),
    ].filter(Boolean);
  }

  const labels = new Set();
  return (product.attrs?.attrs || []).flatMap((attr) => {
    if (catalogAttributeIsHidden(product, attr)) return [];
    if (attr.component === "size" || attr.component === "hidden" || attr.component === "price_break") return [];
    const label = catalogAttributeLabel(product, attr);
    if (labels.has(label)) return [];
    labels.add(label);
    const selected = (attr.options || []).find((option) => String(option.key) === String(values[attr.key]));
    return selected?.label ? [attribute(label, selected.label)] : [];
  }).filter(Boolean);
}

function cookieHeader(response) {
  const cookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie") || ""];
  return cookies.map((cookie) => cookie.split(";")[0]).filter(Boolean).join("; ");
}

function cookieValue(cookie, name) {
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : "";
}

function oldCatalogVersion(markup) {
  const encoded = markup.match(/data-page="([^"]+)"/)?.[1];
  if (!encoded) throw new Error("Old catalog session could not be prepared.");
  const payload = JSON.parse(decodeURIComponent(Buffer.from(encoded, "base64").toString("utf8")));
  return payload.version || payload.props?.version;
}

async function quoteCatalogProduct(product, quantity, values) {
  const isAcrylicPrints = product.url === "/acrylic-prints";
  if (isAcrylicPrints) {
    const sizes = new Set(["16x24", "20x30", "24x36"]);
    if (!sizes.has(String(values.size))) throw new Error("Choose an available acrylic print size.");
    if (values.acrylic !== "1_4_plexiglass" || values.hardware !== "acrylic+standoff") {
      throw new Error("Choose the acrylic print with included four-corner standoffs.");
    }
    product = { ...product, id: 243, url: "/clear-acrylic-white-backing" };
    values = { _size: values.size, hardware: "acrylic+standoff", cornerstyle: "none" };
  }
  const pageResponse = await fetch(`${OLD_CATALOG_BASE_URL}${product.url}`);
  if (!pageResponse.ok) throw new Error(`Old catalog session failed (${pageResponse.status}).`);
  const markup = await pageResponse.text();
  const cookie = cookieHeader(pageResponse);
  const xsrfToken = cookieValue(cookie, "XSRF-TOKEN");
  const version = oldCatalogVersion(markup);
  const response = await fetch(`${OLD_CATALOG_BASE_URL}/item/quote`, {
    method: "POST",
    headers: {
      "Accept": "text/html, application/xhtml+xml",
      "Content-Type": "application/json",
      "Cookie": cookie,
      "Referer": `${OLD_CATALOG_BASE_URL}${product.url}`,
      "X-Inertia": "true",
      "X-Inertia-Version": version,
      "X-Requested-With": "XMLHttpRequest",
      "X-XSRF-TOKEN": xsrfToken,
    },
    body: JSON.stringify({ id: product.id, quantity: String(quantity), values }),
  });
  if (!response.ok) throw new Error(`Old catalog quote failed (${response.status}).`);
  const payload = await response.json();
  const quote = payload.props?.quoteResult?.quote?.[0];
  if (!quote || !Number.isFinite(Number(quote.unit_price)) || isAcrylicPrints && Number(quote.unit_price) <= 0) throw new Error("Select valid product options to calculate the price.");
  return { unitPrice: Number(quote.unit_price), quoteResult: payload.props.quoteResult };
}

function adjustedCatalogUnitPrice(product, input, quotedUnitPrice, quotedBasePrice = null) {
  let unitPrice = quotedUnitPrice;
  const handle = productHandle(product.url);
  if (handle === "coroplast" && String(input.values?.hardware || "") === "1") {
    unitPrice = Number((unitPrice + 1.9).toFixed(2));
  }
  if (FIXED_CATALOG_SIZE_SETS.has(handle)) return fixedCatalogUnitPrice(handle, input, unitPrice);

  const override = catalogPricingOverride(product);
  if (!override?.squareFootRate || !input.squareFeetEach) return unitPrice;

  const oldRate = Number(product.sqft || 0);
  if (!oldRate) return unitPrice;

  const minimum = Number(product.minimum || 0);
  const oldBasePrice = quotedBasePrice ?? Math.max(minimum, input.squareFeetEach * oldRate);
  const newBasePrice = Math.max(minimum, input.squareFeetEach * override.squareFootRate);
  return Number(Math.max(0, unitPrice - oldBasePrice + newBasePrice).toFixed(2));
}

async function catalogUnitPrice(product, quantity, input) {
  const quote = await quoteCatalogProduct(product, quantity, input.values);
  if (productHandle(product.url) !== "13oz-vinyl-banner") {
    return adjustedCatalogUnitPrice(product, input, quote.unitPrice);
  }

  // Replace the exact legacy base, not its rounded sqft rate, and retain finishing extras.
  const baseValues = normalizeCatalogValues(product, applyCatalogActions(product, {
    ...defaultCatalogValues(product),
    _size: input.values._size,
  }));
  const hasStandardOptions = Object.entries(baseValues)
    .every(([key, value]) => String(input.values[key]) === String(value));
  const baseQuote = hasStandardOptions ? quote : await quoteCatalogProduct(product, quantity, baseValues);
  return adjustedCatalogUnitPrice(product, input, quote.unitPrice, baseQuote.unitPrice);
}

function buildCatalogQuoteInput(product, quantity, rawValues, formData) {
  const handle = productHandle(product.url);
  if (handle === "13oz-vinyl-banner") {
    const requestedSides = [rawValues?.sides, ...formData.getAll("option_sides")];
    if (requestedSides.some((value) => value !== undefined && value !== 1 && value !== "1")) {
      throw new Error("13 oz vinyl prints on one side. Choose 18 oz blockout vinyl for two-sided printing.");
    }
  }
  const panelOptions = (values, width, height) => {
    if (["foamcore", "pvc-board", "magnets"].includes(handle)) {
      return boardMagnetOptions(handle, values, width, height, field(formData, "units") || "feet");
    }
    return /^(?:(?:reflective-)?aluminum-sign|(?:reflective-|dry-erase-)?aluminum-sandwich-board)$/.test(handle)
      ? aluminumOptions(handle, values, rawValues, width, height, field(formData, "units") || "feet") : {};
  };
  const verifiedStand = verifiedRetractableOptions(product, field(formData, "rd_stand_options"));
  const normalize = (values) => normalizeCatalogValues(product, values, verifiedStand);
  const corner = productHandle(product.url) === "dry-erase-magnet" ? dryEraseCorner(rawValues.cornerstyle) : null;
  let values = normalize({ ...defaultCatalogValues(product), ...rawValues, ...(corner ? { cornerstyle: corner.supplierStyle } : {}) });
  const hasSize = (product.attrs?.attrs || []).some((attr) => attr.component === "size");
  if (hasSize) {
    const width = readPositiveNumber(formData.get("width"), "Width");
    const height = readPositiveNumber(formData.get("height"), "Height");
    let units = field(formData, "units") === "inches" ? "inches" : "feet";
    let inchesWide = units === "inches" ? width : width * 12;
    let inchesHigh = units === "inches" ? height : height * 12;
    if (productHandle(product.url) === "dry-erase-magnet") {
      ({ inchesWide, inchesHigh } = dryEraseDimensions(width, height, field(formData, "units") || "feet"));
      if (!["feet", "inches"].includes(field(formData, "units") || "feet")) {
        units = "inches";
        values._size = `${inchesWide}x${inchesHigh}`;
        values = normalize(applyCatalogActions(product, values));
        return { values, width: inchesWide, height: inchesHigh, units, squareFeetEach: (inchesWide * inchesHigh) / 144, corner };
      }
    }
    values._size = `${inchesWide}x${inchesHigh}`;
    values = normalize(applyCatalogActions(product, values));
    return { values, width, height, units, squareFeetEach: (inchesWide * inchesHigh) / 144, ...(corner ? { corner } : {}), ...panelOptions(values, width, height) };
  }
  values = normalize(applyCatalogActions(product, values));
  return { values, width: 0, height: 0, units: "feet", squareFeetEach: 0, ...panelOptions(values) };
}

async function handleCatalogProduct(req, res, url) {
  const product = catalogByHandle.get(productHandle(url.searchParams.get("handle")));
  if (!product) return json(res, 404, { error: "This catalog product is not configured." }, corsHeaders(req));
  const handle = productHandle(product.url);
  const verifiedStand = verifiedRetractableOptions(product, url.searchParams.get("rd_stand_options"));
  if (handle === YARD_SIGN_H_STAKE_HANDLE) {
    return json(res, 200, {
      id: product.id,
      title: product.title,
      hasCustomSize: false,
      usesSquareFootPricing: false,
      squareFootRate: 0,
      minimumPrice: YARD_SIGN_H_STAKE_SIZES[0].unitPrice,
      customSizeControl: null,
      attrs: yardSignHStakeAttrs(),
    }, corsHeaders(req));
  }

  const labels = new Set();
  const hasCustomSize = (product.attrs?.attrs || []).some((attr) => attr.component === "size");
  const override = catalogPricingOverride(product);
  const squareFootRate = override?.squareFootRate || Number(product.sqft || 0);
  const attrs = (product.attrs?.attrs || [])
    .filter((attr) => attr.component !== "size" && attr.component !== "hidden" && attr.component !== "price_break")
    .filter((attr) => !catalogAttributeIsHidden(product, attr))
    .filter((attr) => {
      const label = catalogAttributeLabel(product, attr);
      if (labels.has(label)) return false;
      labels.add(label);
      return true;
    })
    .map((attr) => ({
      key: attr.key,
      label: catalogAttributeLabel(product, attr),
      component: attr.component || "select",
      visible: attr.visible || null,
      options: (handle === "dry-erase-magnet" && attr.key === "cornerstyle" ? DRY_ERASE_CORNER_OPTIONS : attr.options || [])
        .filter((option) => option.visible !== false && option.label)
        .filter((option) => option.component !== "option_group")
        .filter((option) => !catalogOptionIsHidden(product, attr, option, verifiedStand))
        .map((option) => ({
          key: option.key,
          label: option.label || option.key,
          default: option.default === true,
          visible: option.visible || null,
        })),
    }));
  return json(res, 200, {
    id: product.id,
    title: catalogDisplayTitle(product),
    hasCustomSize,
    usesSquareFootPricing: squareFootRate > 0,
    squareFootRate,
    minimumPrice: FIXED_CATALOG_SIZE_SETS.has(handle) ? fixedCatalogSize(handle).unitPrice : Number(product.minimum || 0),
    customSizeControl: catalogCustomSizeControl(product),
    ...(verifiedStand ? { standOptionsVersion: "verified-led-v1" } : {}),
    attrs,
  }, corsHeaders(req));
}

async function handleCatalogPrice(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });
  const formData = await requestFormData(req);
  const product = catalogByHandle.get(productHandle(formData.get("product_handle")));
  if (!product) throw new Error("This catalog product is not configured.");
  const quantity = Math.max(1, Math.floor(readPositiveNumber(formData.get("order_quantity"), "Quantity")));
  const input = buildCatalogQuoteInput(product, quantity, catalogOptions(formData), formData);
  if (productHandle(product.url) === YARD_SIGN_H_STAKE_HANDLE) {
    const unitPrice = yardSignUnitPrice(input.values);
    return json(res, 200, {
      unitPrice,
      totalPrice: Number((unitPrice * quantity).toFixed(2)),
      squareFeetEach: 0,
    }, corsHeaders(req));
  }
  const unitPrice = await catalogUnitPrice(product, quantity, input);
  return json(res, 200, { unitPrice, totalPrice: Number((unitPrice * quantity).toFixed(2)), squareFeetEach: input.squareFeetEach }, corsHeaders(req));
}

async function handleNameBadgePrice(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const input = buildNameBadgeInput(formData);
  return json(res, 200, {
    unitPrice: input.unitPrice,
    totalPrice: input.totalPrice,
    priceBreaks: NAME_BADGE_BASE_PRICE_BREAKS,
    noFramePriceBreaks: NAME_BADGE_NO_FRAME_PRICE_BREAKS,
    magnetPriceBreaks: NAME_BADGE_MAGNET_PRICE_BREAKS,
    domePriceBreaks: NAME_BADGE_DOME_PRICE_BREAKS,
  }, corsHeaders(req));
}

function buildAttributes(formData, artworkUrls) {
  return [
    attribute("Banner Size", field(formData, "banner_size")),
    attribute("Square Footage Each", field(formData, "square_footage_each")),
    attribute("Total Square Footage", field(formData, "total_square_footage")),
    attribute("Material", "13oz vinyl"),
    attribute("Included Finishing", "Hemmed with grommets every 2 ft"),
    attribute("Delivery Method", deliveryMethodLabel(field(formData, "delivery_method"))),
    attribute("Banner Type", field(formData, "banner_type")),
    attribute("Sport", field(formData, "sport")),
    attribute("League Name", field(formData, "league_name")),
    attribute("Age Group", field(formData, "age_group")),
    attribute("Team Name", field(formData, "team_name")),
    attribute("Team Colors", field(formData, "team_colors")),
    attribute("Player Names", field(formData, "players", 1500)),
    attribute("Coaches Names", field(formData, "coaches")),
    attribute("Team Parents / Volunteers", field(formData, "volunteers")),
    attribute("Youth Design Ideas", field(formData, "youth_design_ideas", 1000)),
    attribute("Banner Description", field(formData, "banner_description", 1500)),
    attribute("Need-by Date", field(formData, "need_by")),
    attribute("Phone", field(formData, "phone")),
    attribute("Notes", field(formData, "notes", 1500)),
    attribute("Youth Print-ready Artwork", artworkUrls.youthArtwork),
    attribute("Youth Design Idea Image", artworkUrls.youthIdeaImage),
    attribute("Standard Print-ready Art File", artworkUrls.standardArtwork),
    attribute("Standard Example / Banner Element", artworkUrls.standardIdeaImage),
  ].filter(Boolean);
}

function buildBannerDesignAttributes(formData, artworkUrls) {
  return [
    attribute("Banner Type", field(formData, "banner_type")),
    attribute("Sport", field(formData, "sport")),
    attribute("League Name", field(formData, "league_name")),
    attribute("Age Group", field(formData, "age_group")),
    attribute("Team Name", field(formData, "team_name")),
    attribute("Team Colors", field(formData, "team_colors")),
    attribute("Player Names", field(formData, "players", 1500)),
    attribute("Coaches Names", field(formData, "coaches")),
    attribute("Team Parents / Volunteers", field(formData, "volunteers")),
    attribute("Youth Design Ideas", field(formData, "youth_design_ideas", 1000)),
    attribute("Banner Description", field(formData, "banner_description", 1500)),
    attribute("Youth Print-ready Artwork", artworkUrls.youthArtwork),
    attribute("Youth Design Idea Image", artworkUrls.youthIdeaImage),
    attribute("Standard Print-ready Art File", artworkUrls.standardArtwork),
    attribute("Standard Example / Banner Element", artworkUrls.standardIdeaImage),
  ].filter(Boolean);
}

function isYouthSportsBanner(formData) {
  return /youth\s*sports/i.test(field(formData, "banner_type", 200));
}

function promptLine(label, value) {
  return value ? `${label}: ${value}` : "";
}

function buildYouthSportsBannerPrompt(formData, artworkUrls = {}) {
  if (!isYouthSportsBanner(formData)) return "";

  const artworkNotes = [
    promptLine("Print-ready artwork upload", artworkUrls.youthArtwork),
    promptLine("Design idea image upload", artworkUrls.youthIdeaImage),
  ].filter(Boolean);

  const prompt = [
    "Create a bold, creative youth sports banner concept for Recognition Direct.",
    "Prioritize an exciting visual concept first. Do not make it look like a plain print layout or generic template.",
    "The goal is an eye-popping design that can later be rebuilt or cleaned up for print production.",
    "Use the exact customer text supplied below. Do not invent player names, player numbers, logos, mascots, or sponsors.",
    "If any requested detail is missing, leave it out cleanly and mention what is missing after the design concept.",
    "",
    promptLine("Banner size", field(formData, "banner_size")),
    promptLine("Quantity ordered", field(formData, "order_quantity")),
    promptLine("Sport", field(formData, "sport")),
    promptLine("League name", field(formData, "league_name")),
    promptLine("Age group", field(formData, "age_group")),
    promptLine("Team name", field(formData, "team_name")),
    promptLine("Team colors", field(formData, "team_colors")),
    "",
    promptLine("Player names", field(formData, "players", 2000)),
    promptLine("Coaches names", field(formData, "coaches", 1000)),
    promptLine("Team parents / volunteers", field(formData, "volunteers", 1000)),
    "",
    promptLine("Customer design ideas", field(formData, "youth_design_ideas", 1500)),
    promptLine("Banner description", field(formData, "banner_description", 1500)),
    promptLine("Need-by date", field(formData, "need_by")),
    promptLine("Customer notes", field(formData, "notes", 1500)),
    ...(artworkNotes.length ? ["", ...artworkNotes] : []),
    "",
    "Creative design direction:",
    "- Think like a sports poster artist first, then like a production designer second.",
    "- Make the team name the visual hero: oversized, bold, dimensional, and full of energy.",
    "- Use a dramatic mascot/action-style composition when it fits the team name.",
    "- Use dynamic sports graphics: stadium lights, flying motion, splashes, speed lines, smoke, turf/field texture, ball motion, shield shapes, comic-book energy, glowing highlights, and layered depth.",
    "- Match the sport with sport-specific visual elements such as field texture, stadium lights, ball motion, goal net, grass, action streaks, shield shapes, or dynamic diagonal panels.",
    "- Match the team colors without making the design one-note; use dark and light contrast so the text pops.",
    "- Make the design feel custom to the team name, not like a standard banner form.",
    "- Include the player names creatively, such as on balls, jerseys, cards, badges, stars, ribbons, or a strong lower roster strip.",
    "",
    "Text and layout rules:",
    "- Use professional typography hierarchy: league/age group smaller, team name largest, roster and coaches organized clearly.",
    "- Keep player names accurate and readable. Use names only and do not add player numbers.",
    "- Use clean outlined or shadowed text where needed so names remain readable over the background.",
    "- Keep important text, faces, logos, and player names at least 1 inch from the edges.",
    "- Use the lower area for a clean roster section if that is the strongest design choice.",
    "- Leave room for sponsor logos or extra names only if requested.",
    "",
    "Output request:",
    "- First create the strongest creative banner concept image.",
    "- After the concept, include brief production notes for converting it into a print-ready 5 ft x 3 ft banner file.",
    "- Do not let print-production constraints make the first concept boring.",
    "- If any uploaded image is low quality, still create the best layout and note what should be cleaned up before production.",
  ].filter((line) => line !== "").join("\n");

  return cleanText(prompt, 7000);
}

const SHIPPING_GROUPS = {
  pickup: {
    label: "Local Pickup",
    tag: "shipping-pickup",
    title: "Local Pickup",
    rate: 0,
    note: "No shipping charge. Customer selected local pickup.",
  },
  small: {
    label: "Small Package",
    tag: "shipping-small",
    title: "Small Package Shipping & Handling",
    rate: 12.95,
    note: "Good for small personalized items, transfers, badges, plates, and light packages.",
  },
  standard: {
    label: "Standard Package",
    tag: "shipping-standard",
    title: "Standard Shipping & Handling",
    rate: 19.95,
    note: "Good for most awards, drinkware, posters, small signs, and standard packages.",
  },
  solar: {
    label: "Solar Placards",
    tag: "shipping-solar-placards",
    title: "Solar Placard Shipping & Handling",
    rate: 10,
    note: "Flat shipping and handling for solar placards and plates.",
  },
  large: {
    label: "Large Package",
    tag: "shipping-large",
    title: "Large Item Shipping & Handling",
    rate: 39.95,
    note: "Good for banners, stands, flags, yard signs, rigid signs, and larger packages.",
  },
  oversized: {
    label: "Oversized / Special Handling",
    tag: "shipping-oversized",
    title: "Oversized Shipping & Handling",
    rate: 75,
    note: "Used for bulky display items where packing and freight risk are higher.",
  },
};

function elevateShippingGroup(groupKey, quantity, thresholds = {}) {
  const order = ["small", "standard", "large", "oversized"];
  let index = Math.max(0, order.indexOf(groupKey));
  if (quantity >= (thresholds.oversized || 24)) index = Math.max(index, order.indexOf("oversized"));
  else if (quantity >= (thresholds.large || 12)) index = Math.max(index, order.indexOf("large"));
  else if (quantity >= (thresholds.standard || 6)) index = Math.max(index, order.indexOf("standard"));
  return order[index] || groupKey;
}

function shippingPlan(groupKey, deliveryMethod, quantity = 1, thresholds) {
  const isPickup = deliveryMethod !== "Ship";
  if (!isPickup && groupKey === "solar") return SHIPPING_GROUPS.solar;
  const key = isPickup ? "pickup" : elevateShippingGroup(groupKey, quantity, thresholds);
  return SHIPPING_GROUPS[key] || SHIPPING_GROUPS.standard;
}

function shippingAttributes(plan) {
  return [
    attribute("Shipping Handling Group", plan.label),
    attribute("Shipping Handling Charge", plan.rate > 0 ? `$${plan.rate.toFixed(2)}` : "Free pickup"),
    attribute("Shipping Handling Note", plan.note),
  ].filter(Boolean);
}

function shippingTags(plan) {
  return [plan.tag].filter(Boolean);
}

function draftOrderShippingLine(plan) {
  return {
    title: plan.title,
    priceWithCurrency: { amount: plan.rate.toFixed(2), currencyCode: "USD" },
  };
}

function customerPickupName(formData) {
  const name = field(formData, "name", 120) || field(formData, "customer_name", 120) || field(formData, "contact_name", 120);
  if (!name) return { firstName: "Pickup", lastName: "Customer" };
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return { firstName: parts[0], lastName: "Customer" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts.at(-1) };
}

function draftOrderPickupAddress(isPickup, formData) {
  if (!isPickup) return {};
  const customerCompany = field(formData, "company", 120);
  const customerPhone = field(formData, "phone", 40);
  const pickupLabel = deliveryMethodLabel(field(formData, "delivery_method"));
  const pickupCompany = pickupLabel === "Ship"
    ? PICKUP_TAX_ADDRESS.company
    : `${PICKUP_TAX_ADDRESS.company} - ${pickupLabel}`;
  return {
    shippingAddress: {
      ...PICKUP_TAX_ADDRESS,
      ...customerPickupName(formData),
      company: customerCompany ? `${pickupCompany} / ${customerCompany}` : pickupCompany,
      phone: customerPhone || PICKUP_TAX_ADDRESS.phone,
    },
  };
}

function classifyCatalogShipping(product, input, quantity) {
  const text = [
    product?.title,
    product?.url,
    input?.values ? Object.values(input.values).join(" ") : "",
  ].join(" ").toLowerCase();
  const squareFeetEach = Number(input?.squareFeetEach || 0);

  if (/(event tent|canopy|tradeshow|trade show|seg|tension fabric|fabric display|backdrop)/.test(text)) {
    return shippingPlan("oversized", input?.deliveryMethod || "Ship", quantity, { standard: 2, large: 4, oversized: 8 });
  }
  if (/(flag|retractable|banner stand|x-stand|x stand|a-frame|a frame|signicade|real estate post|table throw|table cover|pole banner|banner frame)/.test(text)) {
    return shippingPlan("large", input?.deliveryMethod || "Ship", quantity, { standard: 2, large: 4, oversized: 10 });
  }
  if (/(banner|coroplast|yard sign|foam|pvc|acm|aluminum|rigid|magnet|dry erase|poster)/.test(text) || squareFeetEach >= 6) {
    return shippingPlan(squareFeetEach >= 20 ? "large" : "standard", input?.deliveryMethod || "Ship", quantity, { standard: 5, large: 12, oversized: 25 });
  }
  if (/(dtf|transfer|decal|sticker|adhesive|vinyl|plate|small)/.test(text)) {
    return shippingPlan("small", input?.deliveryMethod || "Ship", quantity, { standard: 10, large: 30, oversized: 75 });
  }
  return shippingPlan("standard", input?.deliveryMethod || "Ship", quantity);
}

function classifyPremierAwardShipping(catalog, product, quantity, deliveryMethod) {
  const text = [catalog?.id, catalog?.title, product?.title, product?.displayName, product?.size, product?.optionValue].join(" ").toLowerCase();
  if (/(knife|bison river|office accessories)/.test(text)) return shippingPlan("small", deliveryMethod, quantity, { standard: 4, large: 12, oversized: 36 });
  if (/(plaque|clock|cutting board|executive|glass|crystal|acrylic)/.test(text)) return shippingPlan("standard", deliveryMethod, quantity, { standard: 4, large: 12, oversized: 30 });
  return shippingPlan("standard", deliveryMethod, quantity, { standard: 6, large: 18, oversized: 48 });
}

async function createDraftOrder(input) {
  const mutation = `#graphql
    mutation CreateBannerDraftOrder($input: DraftOrderInput!) {
      draftOrderCreate(input: $input) {
        draftOrder {
          id
          invoiceUrl
        }
        userErrors {
          field
          message
        }
      }
    }`;

  const data = await shopifyGraphql(mutation, { input });
  const result = data.draftOrderCreate;
  if(result.userErrors?.length){const error=new Error(result.userErrors.map(e=>e.message).join(' '));error.code=result.draftOrder?.id?'CREATE_RESULT_UNCERTAIN':'DRAFT_REJECTED';error.draftId=result.draftOrder?.id;error.definitive=!result.draftOrder?.id;throw error;}
  if(!result.draftOrder?.invoiceUrl){const error=new Error('Shopify did not return a secure checkout URL.');error.code='CREATE_RESULT_UNCERTAIN';error.draftId=result.draftOrder?.id;throw error;}
  return result.draftOrder;
}

async function completeDraftOrder(id) {
  const mutation = `#graphql
    mutation CompleteBannerDraftOrder($id: ID!, $paymentPending: Boolean) {
      draftOrderComplete(id: $id, paymentPending: $paymentPending) {
        draftOrder {
          id
        }
        userErrors {
          field
          message
        }
      }
    }`;

  async function run(paymentPending) {
    const data = await shopifyGraphql(mutation, { id, paymentPending });
    const result = data.draftOrderComplete;
    if (result.userErrors?.length) throw new Error(result.userErrors.map((error) => error.message).join(" "));
    if (!result.draftOrder?.id) throw new Error("Shopify did not return a completed draft order.");
    return result.draftOrder;
  }

  try {
    return await run(true);
  } catch (error) {
    if (!/payment|pending|zero|amount/i.test(error.message)) throw error;
    return await run(false);
  }
}

const CUSTOM_CART_COOKIE = "rd_custom_cart";
const CUSTOM_CART_TTL_SECONDS = 60 * 60 * 24 * 14;

function parseCookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || "")
      .split(";")
      .map((cookie) => cookie.trim())
      .filter(Boolean)
      .map((cookie) => {
        const index = cookie.indexOf("=");
        if (index === -1) return [cookie, ""];
        return [cookie.slice(0, index), decodeURIComponent(cookie.slice(index + 1))];
      }),
  );
}

function validCustomCartId(value) {
  return /^[a-f0-9-]{36}$/i.test(String(value || ""));
}

function customCartPath(cartId) {
  if (!validCustomCartId(cartId)) throw new Error("Invalid cart ID.");
  return join(CUSTOM_CART_DIR, `${cartId}.json`);
}

const stagedCartStorage=SHIPPING_ESTIMATES?cartStorage({fileFor:customCartPath}):null;
async function readCustomOrderCart(cartId) {
  if(stagedCartStorage){if(!validCustomCartId(cartId))return null;const c=await stagedCartStorage.read(cartId);return c?.status==='open'?c:null;}
  if (!validCustomCartId(cartId)) return null;
  try {
    const cart = JSON.parse(await readFile(customCartPath(cartId), "utf8"));
    return cart?.status === "open" ? cart : null;
  } catch {
    return null;
  }
}

async function writeCustomOrderCart(cart) {
  if(stagedCartStorage)return stagedCartStorage.write(cart);
  cart.updatedAt = new Date().toISOString();
  await writeFile(customCartPath(cart.id), JSON.stringify(cart, null, 2));
}

function customCartCookie(cartId) {
  return `${CUSTOM_CART_COOKIE}=${encodeURIComponent(cartId)}; Path=/; HttpOnly; SameSite=None; Secure; Max-Age=${CUSTOM_CART_TTL_SECONDS}`;
}

function clearCustomCartCookie() {
  return `${CUSTOM_CART_COOKIE}=; Path=/; HttpOnly; SameSite=None; Secure; Max-Age=0`;
}

function cartIdFromReferer(req) {
  try {
    const referer = req.headers.referer || "";
    return referer ? new URL(referer).searchParams.get("cart") : "";
  } catch {
    return "";
  }
}

async function getOrCreateCustomOrderCart(req, url) {
  const candidates = [
    url?.searchParams?.get("cart"),
    cartIdFromReferer(req),
    parseCookies(req)[CUSTOM_CART_COOKIE],
  ].filter(Boolean);

  for (const candidate of candidates) {
    const cart = await readCustomOrderCart(candidate);
    if (cart) return cart;
  }

  const now = new Date().toISOString();
  return { id: randomUUID(), status: "open", createdAt: now, updatedAt: now, items: [] };
}

function wantsJson(req) {
  const accept = String(req.headers.accept || "");
  const fetchMode = String(req.headers["sec-fetch-mode"] || "");
  return /\bapplication\/json\b/i.test(accept) || fetchMode === "cors";
}

function moneyNumber(value) {
  const number = Number.parseFloat(String(value || 0));
  return Number.isFinite(number) ? number : 0;
}

function formatMoney(value) {
  return `$${moneyNumber(value).toFixed(2)}`;
}

function draftLineSubtotal(draftInput) {
  return (draftInput.lineItems || []).reduce((total, item) => {
    return total + moneyNumber(item.originalUnitPriceWithCurrency?.amount) * Math.max(1, Number(item.quantity || 1));
  }, 0);
}

function draftItemQuantity(draftInput) {
  return (draftInput.lineItems || []).reduce((total, item) => total + Math.max(1, Number(item.quantity || 1)), 0);
}

function draftShippingAmount(draftInput) {
  return moneyNumber(draftInput.shippingLine?.priceWithCurrency?.amount);
}

const stagedShipping=SHIPPING_ESTIMATES?cartCheckout({restoreStandardOrders:true,opsPath:join(DATA_DIR,'shipping-ops.sqlite'),base:APP_BASE_URL,key:process.env.SHIPPING_QUOTE_SIGNING_KEY,read:id=>validCustomCartId(id)?stagedCartStorage.read(id):null,write:stagedCartStorage.write,buildDraftInput:combineCustomCartDraftInput,transport:input=>createQuotedCartDraft(input,{graphql:shopifyGraphql,createDraft:createDraftOrder}),verifyPrepared:SHIPPING_INTEGRATION_PREVIEW?undefined:(prepared,cart)=>prepared.snapshot.result.delivery==='ship'?verifyQuotedCheckout(prepared.input,{graphql:shopifyGraphql,expectedProductSubtotalCents:Math.round(cartProductSubtotal(cart)*100)}):null,previewOnly:SHIPPING_INTEGRATION_PREVIEW,onReady:async(id,result)=>syncCartRecords(await stagedCartStorage.read(id),result,{readRecord:async orderId=>{if(!validCustomCartId(orderId))throw Error('Invalid saved order reference');return JSON.parse(await readFile(join(ORDER_DIR,orderId+'.json'),'utf8'));},writeRecord:persistOrderRecord})}):null;
function combinedCartShippingLine(cart) {
  if(stagedShipping)return stagedShipping.line(cart);
  const shippingLines = (cart.items || []).map((item) => item.draftInput?.shippingLine).filter(Boolean);
  if (!shippingLines.length) return null;
  return shippingLines.reduce((highest, line) => {
    return draftShippingAmount({ shippingLine: line }) > draftShippingAmount({ shippingLine: highest }) ? line : highest;
  }, shippingLines[0]);
}

function cartProductSubtotal(cart) {
  return (cart.items || []).reduce((total, item) => total + draftLineSubtotal(item.draftInput), 0);
}

function cartShippingSubtotal(cart) {
  const shippingLine = combinedCartShippingLine(cart);
  return shippingLine ? draftShippingAmount({ shippingLine }) : 0;
}

function storeCartLink(path, cartId) {
  const link = new URL(path, "https://recognition-direct.com");
  link.searchParams.set("cart", cartId);
  return link.toString();
}

function customOrderCartUrl(cartId = "", params = {}) {
  if(!MOCK_SHOPIFY)return storefrontCartUrl(cartId,params);
  const link = new URL("/custom-order-cart", APP_BASE_URL);
  if (cartId) link.searchParams.set("cart", cartId);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") link.searchParams.set(key, String(value));
  });
  return link.toString();
}

function customCartClientScript() {
  return `
<script>
(function(){
  const appBase = ${JSON.stringify(APP_BASE_URL)};
  const storageKey = 'rdCustomOrderCartId';
  function getCartId(){ return localStorage.getItem(storageKey) || ''; }
  function saveCartId(cartId){ if (cartId) localStorage.setItem(storageKey, cartId); }
  function cartUrl(extra){
    const url = new URL(${JSON.stringify(MOCK_SHOPIFY?APP_BASE_URL+'/custom-order-cart':'https://recognition-direct.com/pages/custom-order-cart')});
    const id = getCartId();
    if (id) url.searchParams.set('cart', id);
    if (extra) Object.keys(extra).forEach(function(key){
      const value = extra[key];
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    });
    return url.toString();
  }
  function actionFor(action){
    const url = new URL(action, window.location.href);
    const id = getCartId();
    if (id) url.searchParams.set('cart', id);
    return url.toString();
  }
  function syncLinks(){
    document.querySelectorAll('[data-custom-cart-link]').forEach(function(link){
      link.href = cartUrl();
      link.target = '_top';
    });
  }
  function setButtonText(button, text){
    if (!button) return;
    if (button.tagName === 'INPUT') button.value = text;
    else button.textContent = text;
  }
  function getButtonText(button){
    if (!button) return '';
    return button.tagName === 'INPUT' ? button.value : button.textContent;
  }
  function normalizeCheckoutButtons(root){
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll('button, input[type="submit"], a').forEach(function(button){
      const text = (getButtonText(button) || '').replace(/\\s+/g, ' ').trim();
      if (/^continue to secure checkout$/i.test(text)) setButtonText(button, 'Add to Cart');
    });
  }
  function setStatus(form, message){
    let status = form.querySelector('[data-custom-cart-status]');
    if (!status) {
      status = document.createElement('p');
      status.setAttribute('data-custom-cart-status', '');
      status.style.margin = '12px 0';
      status.style.fontWeight = '700';
      form.appendChild(status);
    }
    status.hidden = false;
    status.textContent = message;
  }
  function isCustomCheckoutForm(form) {
    return form && form.action && /\\/api\\/(banner|catalog|name-badge|solar-placard|premier-award|polar-camel)-checkout/.test(form.action);
  }
  function enhanceForms(){
    document.querySelectorAll('form').forEach(function(form){
      if (!isCustomCheckoutForm(form) || form.dataset.customCartEnhanced === 'true') return;
      form.dataset.customCartEnhanced = 'true';
      const submitButtons = Array.from(form.querySelectorAll('button[type="submit"], input[type="submit"], button:not([type])'));
      submitButtons.forEach(function(button){ setButtonText(button, 'Add to Cart'); });
      const submit = submitButtons[0];
      if (submit && !form.querySelector('[data-custom-cart-link]')) {
        const go = document.createElement('a');
        go.setAttribute('data-custom-cart-link', '');
        go.href = cartUrl();
        go.target = '_top';
        go.textContent = 'Go to Cart';
        go.style.display = 'inline-flex';
        go.style.alignItems = 'center';
        go.style.justifyContent = 'center';
        go.style.marginTop = '10px';
        go.style.marginLeft = '10px';
        go.style.padding = '12px 18px';
        go.style.border = '1px solid #3154bf';
        go.style.color = '#163aa5';
        go.style.textDecoration = 'none';
        go.style.fontWeight = '700';
        syncLinks();
        submit.insertAdjacentElement('afterend', go);
      }
    });
    normalizeCheckoutButtons(document);
    syncLinks();
  }
  async function submitToCart(form, submitButton) {
    const originalText = getButtonText(submitButton);
    try {
      if (submitButton) { submitButton.disabled = true; setButtonText(submitButton, 'Adding...'); }
      const response = await fetch(actionFor(form.action), {
        method: 'POST',
        body: new FormData(form),
        headers: { 'Accept': 'application/json', 'X-Requested-With': 'fetch' }
      });
      const result = await response.json().catch(function(){ return {}; });
      if (!response.ok || !result.cartId) throw new Error(result.error || 'Unable to add this item to cart.');
      saveCartId(result.cartId);
      syncLinks();
      setStatus(form, 'Added to cart. You can keep shopping or go to cart when ready.');
      return result;
    } finally {
      if (submitButton) { submitButton.disabled = false; setButtonText(submitButton, originalText || 'Add to Cart'); }
    }
  }
  const params = new URLSearchParams(window.location.search);
  saveCartId(params.get('cart'));
  window.rdCustomCart = { getCartId, saveCartId, cartUrl, actionFor, syncLinks, enhanceForms, submitToCart };
  document.addEventListener('DOMContentLoaded', function(){
    enhanceForms();
    normalizeCheckoutButtons(document);
    if (document.body) {
      const observer = new MutationObserver(function(){ normalizeCheckoutButtons(document); enhanceForms(); });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  });
  document.addEventListener('submit', function(event) {
    const form = event.target;
    if (!isCustomCheckoutForm(form)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const submitter = event.submitter || form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
    submitToCart(form, submitter).catch(function(error){
      alert(error.message || 'Unable to add this item to cart. Please try again.');
    });
  }, true);
})();
</script>`;
}

async function persistOrderRecord(orderRecord) {
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));
}

async function addCustomOrderToCart(req, res, orderRecord, draftInput, summary = {}) {
  const url = new URL(req.url, APP_BASE_URL);
  const cart = await getOrCreateCustomOrderCart(req, url);
  assertCartDelivery([...(cart.items || []), { draftInput }]);
  if (req.orderAttribution?.consent === "denied") clearOrderAttribution(cart);
  const attribution = mergeOrderAttribution(null, req.orderAttribution);
  if (attribution) {
    orderRecord.attribution = attribution;
    cart.attribution = mergeOrderAttribution(cart.attribution, attribution);
    const acquisitionAttributes = orderAttributionAttributes(attribution).map(attribute => ({ ...attribute, key: `_${attribute.key}` }));
    for (const line of draftInput.lineItems || []) {
      line.customAttributes = [...(line.customAttributes || []), ...acquisitionAttributes];
    }
  }
  if (orderRecord.type === "polar-camel-order" && isBannerDrinkwareAddition(
    cart, url.searchParams.get("rd_offer"), orderRecord.sku,
    sku => polarCamelVariantBySku.get(sku)?.product.handle,
  )) {
    const delivery = cartDeliveryChoice(cart);
    if (delivery !== "ship" || !draftInput.tags.includes(delivery)) {
      throw new Error("Please use the same delivery choice as your banner to add drinkware to this cart.");
    }
    orderRecord.offerSource = BANNER_DRINKWARE_SOURCE;
    draftInput.tags.push(BANNER_DRINKWARE_SOURCE);
    draftInput.lineItems[0].customAttributes.push({ key: "Order Source", value: BANNER_DRINKWARE_SOURCE });
  }
  if (summary.useContact && !cart.items.length && !cart.shippingContactEntry) {
    const { name, email, company, phone } = orderRecord;
    cart.shippingContactEntry = { name, email, company, phone };
  }
  const cartItemId = randomUUID();
  const itemSummary = {
    title: summary.title || draftInput.lineItems?.[0]?.title || "Custom item",
    description: summary.description || "",
    quantity: summary.quantity || draftItemQuantity(draftInput),
    subtotal: draftLineSubtotal(draftInput),
  };

  cart.items.push({
    id: cartItemId,
    ...(attribution ? { attribution } : {}),
    orderId: orderRecord.id,
    addedAt: new Date().toISOString(),
    summary: itemSummary,
    draftInput,
  });

  orderRecord.cartId = cart.id;
  orderRecord.cartItemId = cartItemId;
  const cartUrl = customOrderCartUrl(cart.id);
  const addedCartUrl = customOrderCartUrl(cart.id, { added: 1 });
  orderRecord.checkoutUrl = addedCartUrl;
  await persistOrderRecord(orderRecord);
  await writeCustomOrderCart(cart);

  const headers = { ...corsHeaders(req), "Set-Cookie": customCartCookie(cart.id) };
  if (wantsJson(req)) {
    return json(res, 200, {
      ok: true,
      cartId: cart.id,
      ...(orderRecord.type==='polar-camel-order'&&(orderRecord.nativeTumblerLaunch||orderRecord.notes?.includes('PRIVATE SHIPPING PREVIEW — DO NOT PAY OR PRODUCE.')) ? {savedRecordId:orderRecord.id,savedCartItemId:cartItemId} : {}),
      cartUrl,
      checkoutUrl: cartUrl,
      addedCartUrl,
      itemCount: cart.items.length,
      analyticsItem: customCartAnalyticsItem(orderRecord),
    }, headers);
  }

  res.writeHead(303, { Location: addedCartUrl, ...headers });
  res.end();
}

function truncateShopifyDraftNote(note, limit = SHOPIFY_DRAFT_NOTE_LIMIT) {
  const text = String(note || "");
  if (text.length <= limit) return text;

  const suffix =
    "\n\n[Note truncated to fit Shopify's 5000 character draft order note limit. Full item details remain in the custom order records and line item attributes.]";
  const maxBodyLength = Math.max(0, limit - suffix.length);
  return `${text.slice(0, maxBodyLength).trimEnd()}${suffix}`;
}

function combineCustomCartDraftInput(cart) {
  const items = cart.items || [];
  if (!items.length) throw new Error("Your custom order cart is empty.");
  assertCartDelivery(items);
  const firstInput = items[0].draftInput || {};
  const lineItems = items.flatMap((item) => item.draftInput?.lineItems || []);
  const tags = Array.from(new Set(items.flatMap((item) => item.draftInput?.tags || [])));
  const notes = items
    .map((item) => item.draftInput?.note)
    .filter(Boolean)
    .join("\n\n---\n\n");
  const customAttributes = [
    { key: "Custom Cart ID", value: cart.id },
    { key: "Custom Cart Item Count", value: String(items.length) },
    ...orderAttributionAttributes(cart.attribution),
    ...items.map((item, index) => ({ key: `Cart Item ${index + 1}`, value: `${item.summary?.title || "Custom item"} (${item.orderId})` })),
  ];

  const shippingLine = combinedCartShippingLine(cart);
  return {
    email: firstInput.email,
    note: truncateShopifyDraftNote(notes),
    tags,
    allowDiscountCodesInCheckout: true,
    taxExempt: false,
    shippingAddress: firstInput.shippingAddress,
    billingAddress: firstInput.billingAddress,
    shippingLine,
    lineItems,
    customAttributes,
  };
}

async function handleCustomOrderCartCheckout(req, res) {
  if(stagedShipping)return stagedShipping.checkout(req,res,new URL(req.url,APP_BASE_URL));
  const url = new URL(req.url, APP_BASE_URL);
  const cart = await getOrCreateCustomOrderCart(req, url);
  if (parseCookies(req)[ATTRIBUTION_CONSENT_COOKIE] !== "allowed" || !readOrderAttribution(cart.attribution)) clearOrderAttribution(cart);
  if (!cart.items?.length) {
    res.writeHead(303, { Location: `${APP_BASE_URL}/custom-order-cart?cart=${encodeURIComponent(cart.id)}` });
    return res.end();
  }

  assertCartDelivery(cart.items);

  if (MOCK_SHOPIFY) {
    cart.status = "checked_out";
    cart.checkoutHandoffAt = new Date().toISOString();
    cart.checkoutUrl = `${APP_BASE_URL}/mock-checkout?id=${encodeURIComponent(cart.id)}`;
    await writeCustomOrderCart(cart);
    res.writeHead(303, { Location: cart.checkoutUrl, "Set-Cookie": clearCustomCartCookie() });
    return res.end();
  }

  const draftOrder = await createDraftOrder(combineCustomCartDraftInput(cart));
  cart.status = "checked_out";
  cart.checkoutHandoffAt = new Date().toISOString();
  cart.shopifyDraftOrderId = draftOrder.id;
  cart.checkoutUrl = draftOrder.invoiceUrl;
  await writeCustomOrderCart(cart);

  for (const item of cart.items || []) {
    try {
      const record = JSON.parse(await readFile(join(ORDER_DIR, `${item.orderId}.json`), "utf8"));
      record.shopifyDraftOrderId = draftOrder.id;
      record.checkoutUrl = draftOrder.invoiceUrl;
      record.cartStatus = "checked_out";
      await persistOrderRecord(record);
    } catch {
      // The checkout should still succeed even if an old local order record is unavailable.
    }
  }

  res.writeHead(303, { Location: draftOrder.invoiceUrl, "Set-Cookie": clearCustomCartCookie() });
  res.end();
}

async function handleCustomOrderCartRemove(req, res) {
  const url = new URL(req.url, APP_BASE_URL);
  const formData = await requestFormData(req);
  const itemId = field(formData, "item_id", 120);
  const cart = await getOrCreateCustomOrderCart(req, url);
  const originalItems = cart.items || [];
  const removedItem = originalItems.find((item) => item.id === itemId);

  cart.items = originalItems.filter((item) => item.id !== itemId);
  delete cart.shippingEstimatePreview;
  delete cart.shippingReview;
  if(!cart.items.length){delete cart.shippingContactEntry;delete cart.shippingAddressEntry;}
  cart.updatedAt = new Date().toISOString();
  await writeCustomOrderCart(cart);

  if (removedItem?.orderId) {
    try {
      const record = JSON.parse(await readFile(join(ORDER_DIR, `${removedItem.orderId}.json`), "utf8"));
      record.status = "removed_from_custom_cart";
      record.removedFromCartAt = cart.updatedAt;
      await persistOrderRecord(record);
    } catch (error) {
      console.warn("Unable to update removed cart order record", removedItem.orderId, error.message);
    }
  }

  const cartUrl = url.searchParams.get('embed')==='1'
    ? `${APP_BASE_URL}/custom-order-cart?embed=1&cart=${encodeURIComponent(cart.id)}${removedItem ? "&removed=1" : ""}`
    : customOrderCartUrl(cart.id,removedItem?{removed:1}:{});
  const headers = { ...corsHeaders(req), "Set-Cookie": customCartCookie(cart.id) };
  if (wantsJson(req)) {
    return json(res, 200, { ok: true, removed: Boolean(removedItem), itemCount: cart.items.length, cartUrl }, headers);
  }

  res.writeHead(303, { Location: cartUrl, ...headers });
  res.end();
}

function renderCustomCartReview(item) {
  const lines = customCartReviewLines(item);
  return lines.map((line) => `
    <div class="item-review">
      ${lines.length > 1 ? `<small><b>${escapeHtml(line.quantity)} x ${escapeHtml(line.title)}</b></small>` : ""}
      ${line.size ? `<small>Size: ${escapeHtml(line.size)}</small>` : ""}
      ${line.delivery ? `<small>Delivery: ${escapeHtml(line.delivery)}</small>` : ""}
      ${line.details.length ? `<details class="item-details"><summary>Review customization</summary><dl>${line.details.map(({ label, value }) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl></details>` : ""}
    </div>
  `).join("");
}

async function handleCustomOrderCartPage(req, res, url) {
  const cart = await getOrCreateCustomOrderCart(req, url);
  const embedded=url.searchParams.get('embed')==='1';
  if(!MOCK_SHOPIFY&&!embedded&&url.searchParams.get('standalone')!=='1'){
    res.writeHead(303,{Location:storefrontCartUrl(cart.id,{added:url.searchParams.get('added'),removed:url.searchParams.get('removed')}),'Set-Cookie':customCartCookie(cart.id),'Cache-Control':'private, no-store'});res.end();return;
  }
  if(!cart.items?.length){delete cart.shippingEstimatePreview;delete cart.shippingReview;delete cart.shippingContactEntry;delete cart.shippingAddressEntry;}
  if(!cart.checkoutAttempt||cart.checkoutAttempt.state==='not-created')await writeCustomOrderCart(cart);

  const items = cart.items || [];
  const productSubtotal = cartProductSubtotal(cart);
  const shippingSubtotal = cartShippingSubtotal(cart);
  const pickupCart = cartDeliveryChoice(cart)?.startsWith("pickup-");
  const total = productSubtotal + shippingSubtotal;
  const added = url.searchParams.get("added") === "1";
  const removed = url.searchParams.get("removed") === "1";
  const noticeHtml = added
    ? `<div class="notice"><strong>Item added.</strong> You can checkout now or keep shopping and add more items.</div>`
    : removed
      ? `<div class="notice"><strong>Item removed.</strong> Your cart total has been updated.</div>`
      : "";
  const rows = items.length
    ? items.map((item) => `
        <tr>
          <td data-label="Item">
            <strong>${escapeHtml(item.summary?.title || "Custom item")}</strong>
            ${item.summary?.description ? `<small>${escapeHtml(item.summary.description)}</small>` : ""}
            ${renderCustomCartReview(item)}
          </td>
          <td data-label="Quantity">${escapeHtml(item.summary?.quantity || "")}</td>
          <td data-label="Subtotal">${formatMoney(item.summary?.subtotal)}</td>
          <td data-label="Action">
            <form class="remove-form inline-remove" method="post" action="${APP_BASE_URL}/api/custom-order-cart/remove?cart=${encodeURIComponent(cart.id)}${embedded?'&embed=1':''}">
              <input type="hidden" name="item_id" value="${escapeHtml(item.id)}">
              <button class="remove-button" type="submit" aria-label="Remove ${escapeHtml(item.summary?.title || "item")}">Remove item</button>
            </form>
          </td>
        </tr>
      `).join("")
    : `<tr><td colspan="4">Your custom order cart is empty.</td></tr>`;

  return html(res, 200, `<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Custom Order Cart | Recognition Direct</title>
        <style>
          :root { color-scheme: light; --blue: #3154b7; --ink: #111827; --line: #d8deea; --soft: #f3f6fb; }
          * { box-sizing: border-box; }
          body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: var(--ink); background: #fff; }
          .wrap { width: min(1040px, calc(100% - 32px)); margin: 36px auto; }
          .brand { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 28px; }
          .brand a { color: var(--blue); text-decoration: none; font-weight: 700; }
          h1 { font-size: 32px; line-height: 1.15; margin: 0 0 12px; }
          p { line-height: 1.55; color: #3f4b63; }
          .notice { border-left: 5px solid #d71920; background: var(--soft); padding: 16px 18px; margin: 18px 0 24px; }
          table { width: 100%; border-collapse: collapse; margin: 24px 0; border: 1px solid var(--line); }
          th, td { padding: 14px 16px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
          th { background: var(--soft); font-size: 13px; text-transform: uppercase; letter-spacing: 0; }
          small { display: block; color: #5b6578; margin-top: 6px; }
          .item-review { overflow-wrap: anywhere; }
          .item-review + .item-review { margin-top: 14px; }
          .item-details { margin-top: 8px; font-size: 13px; }
          .item-details summary { cursor: pointer; display: list-item; min-height: 32px; padding: 7px 0; color: var(--blue); font-weight: 700; }
          .item-details dl { margin: 4px 0 0; }
          .item-details dl > div { padding: 7px 0; border-top: 1px solid var(--line); }
          .item-details dt { font-weight: 700; }
          .item-details dd { margin: 3px 0 0; color: #3f4b63; white-space: pre-wrap; }
          .remove-form { margin: 0; }
          .inline-remove { margin-top: 8px; }
          .remove-button { border: 0; background: transparent; color: #b91c1c; cursor: pointer; font: inherit; font-weight: 700; padding: 0; text-decoration: underline; }
          .remove-button:hover { color: #7f1d1d; }
          .totals { display: grid; justify-content: end; gap: 8px; margin: 20px 0 28px; }
          .totals div { display: flex; justify-content: space-between; gap: 48px; min-width: 300px; }
          .totals strong { font-size: 22px; }
          .cart-confidence { margin: 22px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 14px 0; }
          .cart-confidence summary { font-weight: 700; cursor: pointer; min-height: 30px; }
          .cart-confidence p { margin: 12px 0; }
          .confidence-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin: 16px 0; }
          .confidence-item { min-height: 0; }
          .confidence-item strong { display: block; font-size: 14px; line-height: 1.25; }
          .confidence-item span { display: block; margin-top: 5px; color: #5b6578; font-size: 13px; line-height: 1.35; }
          .confidence-note { margin: 14px 0 0; color: #3f4b63; font-size: 14px; }
          .confidence-note a { color: var(--blue); font-weight: 700; }
          .actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
          .button { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 20px; border: 1px solid var(--blue); color: var(--blue); background: #fff; text-decoration: none; font: inherit; font-weight: 700; cursor: pointer; }
          .button.primary { background: var(--blue); color: #fff; }
          .button:disabled { opacity: .5; cursor: not-allowed; }
          a:focus-visible, button:focus-visible, summary:focus-visible { outline: 2px solid var(--blue); outline-offset: 4px; }
          .cart-drinkware { margin: 26px 0 0; padding: 22px 0 0; border-top: 1px solid var(--line); }
          .cart-drinkware h2 { font-size: 20px; margin: 0 0 6px; }
          .cart-drinkware > p { font-size: 14px; margin: 0 0 14px; }
          .drinkware-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
          .drinkware-card { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 14px; align-items: center; border: 1px solid var(--line); border-radius: 6px; padding: 14px; }
          .drinkware-card img { display: block; width: 100px; height: 130px; object-fit: contain; }
          .drinkware-card h3 { font-size: 16px; line-height: 1.3; margin: 0 0 8px; }
          .drinkware-card p { font-size: 14px; margin: 0 0 10px; }
          .drinkware-card small { display: inline; font-size: 12px; }
          .drinkware-card a { color: var(--blue); font-size: 14px; line-height: 1.4; font-weight: 700; display: inline-flex; align-items: center; min-height: 44px; text-underline-offset: 3px; }
          .drinkware-card a, .drinkware-card h3 { overflow-wrap: anywhere; }
          [hidden] { display: none !important; }
          .email-signup { margin: 18px 0 0; font-size: 14px; }
          .email-signup a { color: var(--blue); font-weight: 700; text-underline-offset: 3px; }
          ${stagedShipping?.css??""}
          .shop-links { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-top: 26px; }
          @media (max-width: 700px) {
            .wrap { width: min(100% - 24px, 1040px); margin: 20px auto 32px; }
            .brand { align-items: flex-start; flex-direction: column; margin-bottom: 22px; }
            h1 { font-size: 28px; }
            .notice { padding: 14px 16px; margin: 18px 0; }
            table { border: 0; margin: 20px 0 16px; }
            thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
            tbody, tr, td { display: block; width: 100%; }
            tbody tr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border: 1px solid var(--line); margin-bottom: 12px; background: #fff; }
            td { border-bottom: 0; padding: 11px 14px; }
            td:first-child, td:last-child { grid-column: 1 / -1; }
            td + td { border-top: 1px solid var(--line); }
            td[data-label]::before { content: attr(data-label); display: block; margin-bottom: 4px; color: #536178; font-size: 12px; font-weight: 800; letter-spacing: 0; text-transform: uppercase; }
            .inline-remove { margin-top: 0; }
            .remove-button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; width: 100%; border: 1px solid #f0b4b4; background: #fff5f5; text-decoration: none; }
            .totals { justify-content: stretch; gap: 10px; margin: 18px 0 24px; padding: 14px; border: 1px solid var(--line); background: var(--soft); }
            .totals div { min-width: 0; gap: 18px; }
            .totals strong { font-size: 20px; }
            .confidence-grid { grid-template-columns: 1fr; }
            .confidence-item { min-height: 0; }
            .actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
            .actions form { grid-column: 1 / -1; }
            .actions > a.button { padding: 0 8px; font-size: 14px; text-align: center; }
            .actions .button, .actions form, .shop-links .button { width: 100%; }
            .actions form .button { width: 100%; }
            .shop-links { grid-template-columns: 1fr; gap: 10px; margin-top: 18px; }
            .drinkware-grid { grid-template-columns: 1fr; }
            .drinkware-card { grid-template-columns: 82px minmax(0, 1fr); gap: 12px; padding: 12px; }
            .drinkware-card img { width: 82px; height: 112px; }
          }
          ${embedded?'.wrap{width:100%;margin:0;padding:0 0 12px}.brand,.wrap>h1{display:none}.wrap>table{margin-top:0}.email-signup{display:none}':''}
        </style>
      </head>
      <body>
        <main class="wrap">
          <div class="brand">
            <strong>Recognition Direct</strong>
            <a href="https://recognition-direct.com">Return to website</a>
          </div>
          <h1>Custom Order Cart</h1>
          ${SHIPPING_INTEGRATION_PREVIEW?'<p class="notice">Private integration test: no order or payment will be submitted.</p>':""}
          ${noticeHtml}
          <table>
            <thead><tr><th>Item</th><th>Quantity</th><th>Subtotal</th><th>Action</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          ${items.length?`<section class="totals" aria-label="Cart totals">
            <div><span>Products</span><span>${formatMoney(productSubtotal)}</span></div>
            <div><span>${stagedShipping?"Shipping":"Shipping & handling"}</span><span>${shippingSubtotal ? formatMoney(shippingSubtotal) : pickupCart ? "Free pickup" : "Calculated at checkout"}</span></div>
            <div><strong>Total before tax</strong><strong>${formatMoney(total)}</strong></div>
          </section>`:''}
          ${stagedShipping?.panel(cart,{embedded})??""}
          <div class="actions">
            ${items.length&&!stagedShipping?.usesDirectCheckout?`<form method="post" action="${APP_BASE_URL}/api/custom-order-cart/checkout?cart=${encodeURIComponent(cart.id)}">
              ${stagedShipping?.fields(cart)??""}<button class="button primary" type="submit" ${items.length&&(!stagedShipping||stagedShipping.checked(cart))?"":"disabled"}>Continue to secure checkout</button>
            </form>`:''}
            <a class="button" href="${storeCartLink("/products/13oz-vinyl-banner", cart.id)}">Add a banner</a>
            <a class="button" href="${storeCartLink("/pages/solar-placards", cart.id)}">Add solar placards</a>
          </div>
          <details class="cart-confidence">
            <summary>Proof, pickup &amp; order details</summary>
            <p>Custom orders are reviewed by Recognition Direct before production begins.</p>
            <div class="confidence-grid">
              <div class="confidence-item">
                <strong>Proof before production</strong>
                <span>We send a layout proof when your order needs artwork approval.</span>
              </div>
              <div class="confidence-item">
                <strong>We check the details</strong>
                <span>If something looks incomplete, we will contact you before making it.</span>
              </div>
              <div class="confidence-item">
                <strong>Pickup or shipping</strong>
                <span>13oz banners: La Mesa or Pine Valley pickup. Other products: 8680 Troy St., Spring Valley, CA 91977. Shipping is also available. Use separate orders for different delivery choices.</span>
              </div>
              <div class="confidence-item">
                <strong>Need a change?</strong>
                <span>Add order notes at checkout or contact us with the cart details.</span>
              </div>
            </div>
            <p class="confidence-note">Questions before checking out? Email <a href="mailto:info@recognition-direct.com">info@recognition-direct.com</a>.</p>
          </details>
          ${hasEligibleBanner(cart) ? '<section class="cart-drinkware" data-cart-drinkware aria-labelledby="drinkware-heading" hidden></section>' : ""}
          <p class="email-signup">Team gift ideas, new products, and occasional offers.
            <a href="https://recognition-direct.com/#ContactFooter" target="_blank" rel="noopener noreferrer">Join our email list</a> (optional). Unsubscribe anytime.
          </p>
          <nav class="shop-links" aria-label="Continue shopping">
            <a class="button" href="${storeCartLink("/pages/name-badges", cart.id)}">Name badges</a>
            <a class="button" href="${storeCartLink("/pages/trophies", cart.id)}">Trophies</a>
            <a class="button" href="https://recognition-direct.com/">Return to Home Page</a>
          </nav>
        </main>
        ${embedded?cartFrameBridge(cart.id, added ? confirmedSignCartAddition(cart) : null):''}
        ${hasEligibleBanner(cart) ? `<script>
          (async function(){
            const section = document.querySelector('[data-cart-drinkware]');
            try {
              const response = await fetch('/api/custom-order-cart/drinkware?cart=${encodeURIComponent(cart.id)}');
              if (!response.ok) return;
              const result = await response.json();
              if (!result.html) return;
              section.innerHTML = result.html;
              section.hidden = false;
            } catch {}
          })();
        </script>` : ""}
      </body>
    </html>`, { "Set-Cookie": customCartCookie(cart.id), "Cache-Control": "private, no-store" });
}

async function handleCartDrinkware(req, res, url) {
  const cart = await readCustomOrderCart(url.searchParams.get("cart"));
  const offers = await loadCartDrinkware(cart, {
    priceForSku: sku => {
      const selected = polarCamelVariantBySku.get(sku);
      return selected ? polarCamelTier(selected.variant, 1).unitPrice : null;
    },
    productHandleForSku: sku => polarCamelVariantBySku.get(sku)?.product.handle,
  });
  const offerHtml = offers.length ? `
    <h2 id="drinkware-heading">Personalized gifts for the team</h2>
    <p>Optional water bottles and tumblers with your names or logo.</p>
    <div class="drinkware-grid">${offers.map(offer => `
      <article class="drinkware-card">
        <img src="${escapeHtml(offer.image)}" alt="${escapeHtml(offer.title)} - Black" width="100" height="130" loading="lazy" referrerpolicy="no-referrer">
        <div>
          <h3>${escapeHtml(offer.title)}</h3>
          <p><strong>${formatMoney(offer.price)}</strong> each <small>&middot; Black</small></p>
          <a href="${escapeHtml(offer.href)}" referrerpolicy="no-referrer">Choose color &amp; personalize</a>
        </div>
      </article>`).join("")}</div>` : "";
  return json(res, 200, { html: offerHtml }, { "Cache-Control": "private, no-store" });
}

async function handleCheckout(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const width = readPositiveNumber(formData.get("width"), "Width");
  const height = readPositiveNumber(formData.get("height"), "Height");
  const units = field(formData, "units") === "inches" ? "inches" : "feet";
  const quantity = Math.max(1, Math.floor(readPositiveNumber(formData.get("order_quantity"), "Quantity")));
  const maxWidth = units === "inches" ? 1740 : 145;
  const maxHeight = units === "inches" ? 120 : 10;
  if (width > maxWidth || height > maxHeight) throw new Error("Banner dimensions exceed the 145 ft wide x 10 ft tall maximum.");

  const squareFeetEach = units === "inches" ? (width * height) / 144 : width * height;
  const unitPrice = Number((squareFeetEach * 2.5).toFixed(2));
  const totalPrice = Number((unitPrice * quantity).toFixed(2));
  const unitLabel = units === "inches" ? "in" : "ft";
  const deliveryMethodValue = defaultedDeliveryMethodValue(formData, DEFAULT_13OZ_BANNER_DELIVERY_METHOD, true);
  const deliveryMethod = deliveryMethodLabel(deliveryMethodValue);
  const isPickup = deliveryMethod !== "Ship";

  const artworkUrls = {
    youthArtwork: await saveUpload(formData.get("youth_artwork")),
    youthIdeaImage: await saveUpload(formData.get("youth_idea_image")),
    standardArtwork: await saveUpload(formData.get("standard_artwork")),
    standardIdeaImage: await saveUpload(formData.get("standard_idea_image")),
  };

  formData.set("banner_size", `${width} ${unitLabel} x ${height} ${unitLabel}`);
  formData.set("square_footage_each", `${squareFeetEach.toFixed(2)} sq ft`);
  formData.set("total_square_footage", `${(squareFeetEach * quantity).toFixed(2)} sq ft`);
  const shipping = shippingPlan("large", deliveryMethod, quantity, { standard: 2, large: 5, oversized: 12 });
  const attributes = [
    ...buildAttributes(formData, artworkUrls),
    ...shippingAttributes(shipping),
  ];
  const aiDesignPrompt = buildYouthSportsBannerPrompt(formData, artworkUrls);
  const email = field(formData, "email", 320);
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");

  const orderRecord = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    email,
    quantity,
    unitPrice,
    totalPrice,
    deliveryMethod,
    attributes,
    artworkUrls,
    aiDesignPrompt,
  };
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));

  const draftInput = {
    email,
    note: [
      `Recognition Direct banner configuration ${orderRecord.id}. Delivery method: ${deliveryMethod}.`,
      aiDesignPrompt ? `ChatGPT Banner Design Prompt:\n${aiDesignPrompt}` : "",
    ].filter(Boolean).join("\n\n"),
    tags: ["custom-banner", "proof-required", isPickup ? deliveryMethodValue : "ship", ...shippingTags(shipping)],
    allowDiscountCodesInCheckout: true,
    taxExempt: false,
    ...draftOrderPickupAddress(isPickup, formData),
    shippingLine: draftOrderShippingLine(shipping),
    lineItems: [
      {
        title: "Custom 13oz Vinyl Banner",
        quantity,
        originalUnitPriceWithCurrency: { amount: unitPrice.toFixed(2), currencyCode: "USD" },
        requiresShipping: true,
        taxable: true,
        customAttributes: attributes,
      },
    ],
    customAttributes: [
      { key: "Configuration ID", value: orderRecord.id },
      { key: "Proof Required", value: "Yes" },
      { key: "Delivery Method", value: deliveryMethod },
      { key: "Shipping Handling Group", value: shipping.label },
    ],
  };

  return await addCustomOrderToCart(req, res, orderRecord, draftInput, {
    title: "Custom 13oz Vinyl Banner",
    quantity,
    totalPrice,
    deliveryMethod,
  });
}

async function handleJamulAysoBannerOrder(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const email = field(formData, "email", 320);
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");

  formData.set("width", "5");
  formData.set("height", "3");
  formData.set("units", "feet");
  formData.set("order_quantity", "1");
  formData.set("banner_type", "Youth Sports Banner");
  formData.set("sport", "Soccer");
  formData.set("league_name", "Jamul AYSO");
  formData.set("delivery_method", "league-billed");
  formData.set("banner_size", "5 ft x 3 ft");
  formData.set("square_footage_each", "15.00 sq ft");
  formData.set("total_square_footage", "15.00 sq ft");

  const artworkUrls = {
    youthArtwork: await saveUpload(formData.get("youth_artwork")),
    youthIdeaImage: await saveUpload(formData.get("youth_idea_image")),
    standardArtwork: "",
    standardIdeaImage: "",
  };

  const attributes = [
    attribute("League Billing", "Your order will be billed to Jamul AYSO."),
    attribute("League Order Page", "Jamul AYSO 3 ft x 5 ft Team Banner"),
    attribute("Order Charge", "$0.00 due today"),
    ...buildAttributes(formData, artworkUrls),
  ].filter(Boolean);
  const aiDesignPrompt = buildYouthSportsBannerPrompt(formData, artworkUrls);
  const orderRecord = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    email,
    quantity: 1,
    unitPrice: 0,
    totalPrice: 0,
    deliveryMethod: "Billed to Jamul AYSO",
    billingMethod: "Your order will be billed to Jamul AYSO.",
    attributes,
    artworkUrls,
    aiDesignPrompt,
  };
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));

  if (MOCK_SHOPIFY) {
    res.writeHead(303, { Location: `${APP_BASE_URL}/league-banner-order-received?id=${encodeURIComponent(orderRecord.id)}` });
    return res.end();
  }

  const draftOrder = await createDraftOrder({
    email,
    note: [
      `Jamul AYSO league-billed 3 ft x 5 ft banner order ${orderRecord.id}. Your order will be billed to Jamul AYSO.`,
      aiDesignPrompt ? `ChatGPT Banner Design Prompt:\n${aiDesignPrompt}` : "",
    ].filter(Boolean).join("\n\n"),
    tags: ["jamul-ayso", "league-billed", "custom-banner", "youth-sports-banner", "proof-required", "no-charge-checkout"],
    allowDiscountCodesInCheckout: false,
    taxExempt: true,
    lineItems: [
      {
        title: "Jamul AYSO 3' x 5' Team Banner",
        quantity: 1,
        originalUnitPriceWithCurrency: { amount: "0.00", currencyCode: "USD" },
        requiresShipping: false,
        taxable: false,
        customAttributes: attributes,
      },
    ],
    customAttributes: [
      { key: "Configuration ID", value: orderRecord.id },
      { key: "League Billing", value: "Your order will be billed to Jamul AYSO" },
      { key: "Proof Required", value: "Yes" },
      { key: "Order Charge", value: "$0.00 due today" },
    ],
  });

  orderRecord.shopifyDraftOrderId = draftOrder.id;
  await completeDraftOrder(draftOrder.id);
  orderRecord.shopifyOrderCompleted = true;
  orderRecord.checkoutUrl = draftOrder.invoiceUrl;
  orderRecord.customerConfirmationUrl = `${APP_BASE_URL}/league-banner-order-received?id=${encodeURIComponent(orderRecord.id)}`;
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));
  res.writeHead(303, { Location: orderRecord.customerConfirmationUrl });
  res.end();
}

async function handleCatalogCheckout(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const handle = productHandle(formData.get("product_handle"));
  const product = catalogByHandle.get(handle);
  if (!product) throw new Error("This catalog product is not configured.");

  const quantity = Math.max(1, Math.floor(readPositiveNumber(formData.get("order_quantity"), "Quantity")));
  const input = buildCatalogQuoteInput(product, quantity, catalogOptions(formData), formData);
  const { values, width, height, units, squareFeetEach } = input;
  let unitPrice;
  if (handle === YARD_SIGN_H_STAKE_HANDLE) {
    yardSignStakeChoice(values.yard_sign_stake);
    unitPrice = yardSignUnitPrice(values);
  } else {
    unitPrice = await catalogUnitPrice(product, quantity, input);
  }
  const totalPrice = Number((unitPrice * quantity).toFixed(2));
  const deliveryMethodValue = defaultedDeliveryMethodValue(
    formData,
    handle === "13oz-vinyl-banner" ? DEFAULT_13OZ_BANNER_DELIVERY_METHOD : "ship",
    handle === "13oz-vinyl-banner",
  );
  const deliveryMethod = deliveryMethodLabel(deliveryMethodValue);
  const isPickup = deliveryMethod !== "Ship";
  const artworkUrl = await saveUpload(formData.get("artwork"));
  const bannerArtworkUrls = {
    youthArtwork: await saveUpload(formData.get("youth_artwork")),
    youthIdeaImage: await saveUpload(formData.get("youth_idea_image")),
    standardArtwork: await saveUpload(formData.get("standard_artwork")),
    standardIdeaImage: await saveUpload(formData.get("standard_idea_image")),
  };
  const email = field(formData, "email", 320);
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");
  const customerName = field(formData, "name", 120);
  const is13ozBanner = handle === "13oz-vinyl-banner";
  const orderSource = bannerOrderSource(handle, formData.get("rd_source"));
  const isYouthBanner = is13ozBanner && isYouthSportsBanner(formData);
  if (is13ozBanner && !customerName) throw new Error("Enter the customer's name.");
  if (isYouthBanner && !field(formData, "league_name", 120)) throw new Error("Enter the league name for this youth banner.");
  if (isYouthBanner && !field(formData, "team_name", 120)) throw new Error("Enter the team name for this youth banner.");

  const unitLabel = units === "inches" ? "in" : "ft";
  if (squareFeetEach > 0) {
    formData.set("banner_size", `${width} ${unitLabel} x ${height} ${unitLabel}`);
  }
  const shipping = classifyCatalogShipping(product, { ...input, deliveryMethod }, quantity);
  const attributes = [
    attribute("Customer Name", customerName),
    attribute("Customer Email", email),
    attribute("Configured Product", catalogDisplayTitle(product)),
    attribute("Order Source", orderSource?.label),
    attribute("Original Catalog URL", `https://recognition-direct.bs.run${product.url}`),
    attribute("Product Size", squareFeetEach > 0 ? `${width} ${unitLabel} x ${height} ${unitLabel}` : ""),
    attribute("Square Footage Each", squareFeetEach > 0 ? `${squareFeetEach.toFixed(2)} sq ft` : ""),
    ...selectedCatalogAttributes(product, values).filter(item => (!input.corner || item.key !== "Corner Style") && (!input.mounting || item.key !== "Holes Punch") && (!input.pvcMounting || item.key !== "Grommets")),
    ...(input.pvcMounting ? [attribute("Grommets", input.pvcMounting.label)] : []),
    ...(input.mounting ? [attribute("Holes Punch", input.mounting.label)] : []),
    ...(input.corner ? [attribute("Corner Style", input.corner.style), attribute("Corner Radius", input.corner.exactRadius)] : []),
    attribute("Delivery Method", deliveryMethod),
    attribute("Need-by Date", field(formData, "need_by")),
    attribute("Phone", field(formData, "phone")),
    attribute("Notes", field(formData, "notes", 1500)),
    attribute("Artwork", artworkUrl),
    ...buildBannerDesignAttributes(formData, bannerArtworkUrls),
    ...shippingAttributes(shipping),
  ].filter(Boolean);
  const aiDesignPrompt = buildYouthSportsBannerPrompt(formData, bannerArtworkUrls);

  const orderRecord = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    productHandle: handle,
    productTitle: catalogDisplayTitle(product),
    customerName,
    email,
    quantity,
    unitPrice,
    totalPrice,
    deliveryMethod,
    attributes,
    artworkUrl,
    bannerArtworkUrls,
    aiDesignPrompt,
    ...(input.corner ? { dryEraseMagnet: { cornerStyle: input.corner.style, cornerRadiusInches: input.corner.radiusInches, cornerRadius: input.corner.exactRadius, width, height, units } } : {}),
    ...(input.mounting ? { aluminumMounting: input.mounting } : {}),
    ...(input.pvcMounting ? { pvcMounting: input.pvcMounting } : {}),
    ...(orderSource ? { orderSource: orderSource.tag } : {}),
  };
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));

  const draftInput = {
    email,
    note: [
      `Recognition Direct catalog configuration ${orderRecord.id}. Delivery method: ${deliveryMethod}.`,
      orderSource ? `Order source: ${orderSource.label}.` : "",
      aiDesignPrompt ? `ChatGPT Banner Design Prompt:\n${aiDesignPrompt}` : "",
    ].filter(Boolean).join("\n\n"),
    tags: ["catalog-configuration", "proof-required", handle, isPickup ? deliveryMethodValue : "ship", ...shippingTags(shipping), ...(orderSource ? [orderSource.tag] : [])],
    allowDiscountCodesInCheckout: true,
    taxExempt: false,
    ...draftOrderPickupAddress(isPickup, formData),
    shippingLine: draftOrderShippingLine(shipping),
    lineItems: [
      {
        title: catalogDisplayTitle(product),
        quantity,
        originalUnitPriceWithCurrency: { amount: unitPrice.toFixed(2), currencyCode: "USD" },
        requiresShipping: true,
        taxable: true,
        customAttributes: attributes,
      },
    ],
    customAttributes: [
      { key: "Configuration ID", value: orderRecord.id },
      ...(orderSource ? [{ key: "Order Source", value: orderSource.label }] : []),
      { key: "Customer Name", value: customerName },
      { key: "Customer Email", value: email },
      { key: "Banner Type", value: field(formData, "banner_type") },
      { key: "League Name", value: field(formData, "league_name") },
      { key: "Team Name", value: field(formData, "team_name") },
      { key: "Proof Required", value: "Yes" },
      { key: "Delivery Method", value: deliveryMethod },
      { key: "Shipping Handling Group", value: shipping.label },
    ].filter((attribute) => attribute.value),
  };

  return await addCustomOrderToCart(req, res, orderRecord, draftInput, {
    title: catalogDisplayTitle(product),
    quantity,
    totalPrice,
    deliveryMethod,
  });
}

async function handleNameBadgeCheckout(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const input = buildNameBadgeInput(formData);
  const deliveryMethod = deliveryMethodLabel(defaultedDeliveryMethodValue(formData));
  const expressSplit = expressOneOrderSplit(formData, input.quantity);
  const isPickup = deliveryMethod !== "Ship";
  const artworkUrl = await saveUpload(formData.get("artwork"));
  const namesFileUrl = await saveUpload(formData.get("names_file"));
  const email = field(formData, "email", 320);
  const expressOne = formData.get("express_one") === "yes";
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");

  const shipping = shippingPlan("small", deliveryMethod, input.quantity, { standard: 50, large: 250, oversized: 1000 });
  const attributes = [
    attribute("Product", "Name Badges"),
    attribute("Badge Size", nameBadgeLabel(input.size)),
    attribute("Badge Color", nameBadgeLabel(input.color)),
    attribute("Frame", nameBadgeLabel(input.frame)),
    attribute("Fastener", nameBadgeLabel(input.fastener)),
    attribute("Finish", nameBadgeLabel(input.finish)),
    attribute("Delivery Method", deliveryMethod),
    attribute("Express One", expressOne ? "Yes - hold extra badge stock and ship releases as needed" : "No"),
    attribute("Badges Needed Now", expressSplit ? String(expressSplit.neededNow) : ""),
    attribute("Badges Held for Later", expressSplit ? String(expressSplit.heldForLater) : ""),
    attribute("Names / Badge Text", field(formData, "badge_names", 3000)),
    attribute("Names File", namesFileUrl),
    attribute("Need-by Date", field(formData, "need_by")),
    attribute("Phone", field(formData, "phone")),
    attribute("Notes", field(formData, "notes", 1500)),
    attribute("Artwork", artworkUrl),
    ...shippingAttributes(shipping),
  ].filter(Boolean);

  const orderRecord = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    productHandle: "name-badges",
    productTitle: "Name Badges",
    email,
    quantity: input.quantity,
    unitPrice: input.unitPrice,
    totalPrice: input.totalPrice,
    deliveryMethod,
    expressOne,
    expressSplit,
    attributes,
    artworkUrl,
    namesFileUrl,
  };
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));

  const draftInput = {
    email,
    note: `Recognition Direct name badge order ${orderRecord.id}. Delivery method: ${deliveryMethod}.`,
    tags: ["name-badges", "proof-required", isPickup ? field(formData, "delivery_method") : "ship", ...shippingTags(shipping)],
    allowDiscountCodesInCheckout: true,
    taxExempt: false,
    ...draftOrderPickupAddress(isPickup, formData),
    shippingLine: draftOrderShippingLine(shipping),
    lineItems: [
      {
        title: "Name Badges",
        quantity: input.quantity,
        originalUnitPriceWithCurrency: { amount: input.unitPrice.toFixed(2), currencyCode: "USD" },
        requiresShipping: true,
        taxable: true,
        customAttributes: attributes,
      },
    ],
    customAttributes: [
      { key: "Configuration ID", value: orderRecord.id },
      { key: "Proof Required", value: "Yes" },
      { key: "Delivery Method", value: deliveryMethod },
      { key: "Shipping Handling Group", value: shipping.label },
    ],
  };

  return await addCustomOrderToCart(req, res, orderRecord, draftInput, {
    title: "Name Badges",
    quantity: input.quantity,
    totalPrice: input.totalPrice,
    deliveryMethod,
  });
}

async function handleCustomNameBadgeInquiry(req, res) {
  const formData = await requestFormData(req);
  const email = field(formData, "email", 320);
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");
  const artworkUrl = await saveUpload(formData.get("artwork"));
  const inquiry = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    type: "custom-name-badge-inquiry",
    name: field(formData, "name"),
    company: field(formData, "company"),
    email,
    phone: field(formData, "phone"),
    estimatedQuantity: field(formData, "estimated_quantity"),
    requestedSize: field(formData, "requested_size"),
    requestedColor: field(formData, "requested_color"),
    framePreference: field(formData, "frame_preference"),
    fastenerPreference: field(formData, "fastener_preference"),
    finishPreference: field(formData, "finish_preference"),
    needBy: field(formData, "need_by"),
    notes: field(formData, "notes", 2500),
    artworkUrl,
  };
  await writeFile(join(ORDER_DIR, `${inquiry.id}.json`), JSON.stringify(inquiry, null, 2));
  res.writeHead(303, { Location: `${APP_BASE_URL}/custom-name-badges/thanks?id=${encodeURIComponent(inquiry.id)}` });
  res.end();
}

function expressOneLoginHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Express One Customer Portal | Recognition Direct</title>
  <meta name="description" content="Express One customer portal for held name badge inventory and release orders.">
  <style>
    :root{--ink:#172033;--muted:#5d6675;--line:#d9dee7;--blue:#3154b8;--red:#c6262e;--soft:#f6f8fc}
    *{box-sizing:border-box}
    body{margin:0;background:#fff;color:var(--ink);font:16px/1.45 Arial,Helvetica,sans-serif}
    .wrap{width:min(880px,calc(100% - 32px));margin:0 auto;padding:52px 0}
    .panel{border:1px solid var(--line);border-radius:8px;background:#fff;padding:24px;box-shadow:0 18px 45px rgba(24,33,47,.08)}
    h1{margin:0 0 10px;font-size:clamp(34px,5vw,58px);line-height:1}
    p{color:var(--muted)}
    form{display:grid;gap:14px;margin-top:20px}
    label{display:block;font-weight:800;font-size:13px;color:#344055}
    input{width:100%;min-height:46px;border:1px solid #b9c3d2;border-radius:4px;padding:10px;font:inherit}
    button,.button{display:inline-flex;align-items:center;justify-content:center;min-height:46px;border:0;background:var(--blue);color:#fff;padding:0 18px;font-weight:900;text-decoration:none;cursor:pointer}
    .note{font-size:13px;color:var(--muted)}
  </style>
</head>
<body>
  <main class="wrap">
    <section class="panel">
      <p class="note">Recognition Direct</p>
      <h1>Express One Portal</h1>
      <p>Customers with an Express One account can view held badge inventory, request releases, track shipping balance, and reorder when inventory is low.</p>
      <p class="note">Shipping balances are handled by Recognition Direct and can be invoiced through QuickBooks when needed.</p>
      <form action="${APP_BASE_URL}/express-one/open" method="get">
        <div>
          <label for="customer">Customer ID</label>
          <input id="customer" name="customer" placeholder="Example: demo-express-one" required>
        </div>
        <div>
          <label for="code">Access code</label>
          <input id="code" name="code" placeholder="Example: demo" required>
        </div>
        <button type="submit">Open portal</button>
      </form>
      <p class="note">Demo login: customer ID <strong>demo-express-one</strong>, access code <strong>demo</strong>.</p>
    </section>
  </main>
</body>
</html>`;
}

function expressOneDashboardHtml(customer) {
  const items = Array.isArray(customer.items) ? customer.items : [];
  const itemCards = items.map((item) => {
    const status = expressOneItemStatus(item);
    const percent = Math.max(0, Math.min(100, status.percentRemaining));
    const reorderUrl = expressOneReorderUrl(customer, item);
    const originalOrderPrice = Number(item.originalOrderPrice || customer.originalOrderPrice || 0);
    const originalUnitPrice = status.originalQuantity > 0 ? originalOrderPrice / status.originalQuantity : 0;
    const originalQuantityLabel = status.originalQuantity > 0
      ? `${status.originalQuantity} @ $${originalUnitPrice.toFixed(2)} each`
      : "Not set";
    return `<article class="item${status.lowInventory ? " low" : ""}">
      <div class="item-media">
        <img src="${escapeHtml(item.image || "/assets/name-badges/1x3-white-no-frame.png")}" alt="${escapeHtml(item.title || "Name badge")}">
        <p class="media-description">${escapeHtml(item.description || "Name badge")}</p>
      </div>
      <div class="item-body">
        <div class="item-head">
          <div>
            <small>Badge inventory</small>
            <h2>${escapeHtml(item.title || "Name Badge")}</h2>
          </div>
          <strong>${status.quantityRemaining} left</strong>
        </div>
        <p>${escapeHtml(item.description || "")}</p>
        <div class="meter" aria-label="${percent.toFixed(1)}% remaining"><span style="width:${percent.toFixed(1)}%"></span></div>
        <div class="stats">
          <span>Original qty: <b>${escapeHtml(originalQuantityLabel)}</b></span>
          <span>Remaining: <b>${status.quantityRemaining}</b></span>
          <span>Used: <b>${Math.max(0, status.originalQuantity - status.quantityRemaining)}</b></span>
          <span>Original order price: <b>$${originalOrderPrice.toFixed(2)}</b></span>
        </div>
        ${status.lowInventory ? `<div class="alert"><b>Low inventory:</b> This item is below 10%. <a href="${escapeHtml(reorderUrl)}" target="_blank" rel="noopener">Start reorder</a></div>` : ""}
        <form action="${APP_BASE_URL}/api/express-one-release" method="post" enctype="multipart/form-data" class="release-form">
          <input type="hidden" name="customer_id" value="${escapeHtml(customer.id)}">
          <input type="hidden" name="code" value="${escapeHtml(customer.accessCode || "")}">
          <input type="hidden" name="item_id" value="${escapeHtml(item.id)}">
          <div>
            <label>Quantity to release</label>
            <input name="release_quantity" type="number" min="1" max="${status.quantityRemaining}" value="1" required data-release-quantity>
          </div>
          <div>
            <label>Shipping payment</label>
            <select name="shipping_payment">
              <option value="pay-now">Pay shipping for this release now</option>
              <option value="add-balance">Add shipping to my account balance</option>
            </select>
          </div>
          <div class="full">
            <label>Badge names</label>
            <div class="name-list" data-name-list>
              <div class="badge-entry" data-badge-entry>
                <strong>Badge 1</strong>
                <div class="badge-lines">
                  <input name="badge_line_1" type="text" placeholder="Line 1: Name">
                  <input name="badge_line_2" type="text" placeholder="Line 2: Title / Department optional">
                  <input name="badge_line_3" type="text" placeholder="Line 3: Optional">
                  <select name="badge_fastener">
                    <option value="Magnet">Magnet</option>
                    <option value="Pin">Pin</option>
                  </select>
                </div>
              </div>
            </div>
            <button type="button" class="add-name" data-add-name>Add another name</button>
            <p class="help">Add one badge entry per person. Your badge layout may not be set up for more than one line of text; Recognition Direct will confirm layout before production.</p>
          </div>
          <div class="full">
            <label>Upload names text file</label>
            <input name="names_file" type="file" accept=".txt,.csv,text/plain,text/csv">
            <p class="help">Accepted files: TXT or CSV.</p>
          </div>
          <div class="full">
            <label>Ship-to / pickup notes</label>
            <textarea name="delivery_notes" placeholder="Tell us where to ship, who it is for, or if pickup is preferred."></textarea>
          </div>
          <button type="submit">Request badge release</button>
        </form>
      </div>
    </article>`;
  }).join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(customer.company)} Express One Portal | Recognition Direct</title>
  <style>
    :root{--ink:#172033;--muted:#5d6675;--line:#d9dee7;--blue:#3154b8;--red:#c6262e;--soft:#f6f8fc;--green:#18864b}
    *{box-sizing:border-box}
    body{margin:0;background:#fff;color:var(--ink);font:16px/1.45 Arial,Helvetica,sans-serif}
    .wrap{width:min(1180px,calc(100% - 32px));margin:0 auto;padding:34px 0 54px}
    .eyebrow{color:var(--red);font-size:12px;font-weight:900;letter-spacing:.08em;text-transform:uppercase}
    h1{margin:6px 0 8px;font-size:clamp(34px,5vw,56px);line-height:1}
    p{color:var(--muted)}
    .summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:24px 0}
    .metric,.item,.panel{border:1px solid var(--line);border-radius:8px;background:#fff}
    .metric{padding:16px;background:#fbfcff}
    .metric small,.item small{display:block;color:var(--muted);font-size:11px;font-weight:900;letter-spacing:.05em;text-transform:uppercase}
    .metric strong{display:block;margin-top:5px;font-size:24px}
    .items{display:grid;gap:18px}
    .item{display:grid;grid-template-columns:280px minmax(0,1fr);overflow:hidden}
    .item.low{border-color:var(--red);box-shadow:0 0 0 1px rgba(198,38,46,.18)}
    .item-media{background:#f3f6fb;display:grid;place-items:center;padding:20px}
    .item-media img{display:block;max-width:100%;height:auto;border-radius:8px}
    .media-description{margin:12px 0 0;color:#344055;font-size:14px;text-align:center}
    .item-body{padding:20px;display:grid;gap:12px}
    .item-head{display:flex;align-items:start;justify-content:space-between;gap:16px}
    .item-head h2{margin:4px 0 0;font-size:24px}
    .item-head strong{font-size:26px;color:var(--green)}
    .meter{height:10px;border-radius:999px;background:#e8edf6;overflow:hidden}
    .meter span{display:block;height:100%;background:var(--blue)}
    .item.low .meter span{background:var(--red)}
    .stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
    .stats span{border:1px solid var(--line);border-radius:6px;padding:8px;color:var(--muted);font-size:13px}
    .stats b{display:block;color:var(--ink);font-size:15px}
    .alert{border-left:4px solid var(--red);background:#fff5f5;padding:10px 12px}
    .alert a{color:var(--blue);font-weight:900}
    .release-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;border-top:1px solid var(--line);padding-top:14px}
    .full{grid-column:1/-1}
    label{display:block;margin-bottom:5px;font-size:13px;font-weight:900;color:#344055}
    input,select,textarea{width:100%;min-height:44px;border:1px solid #b9c3d2;border-radius:4px;padding:10px;font:inherit}
    textarea{min-height:90px;resize:vertical}
    .help{margin:6px 0 0;font-size:12px;color:var(--muted)}
    button,.button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;border:0;background:var(--blue);color:#fff;padding:0 16px;font-weight:900;text-decoration:none;cursor:pointer}
    .name-list{display:grid;gap:8px}
    .badge-entry{border:1px solid var(--line);border-radius:6px;background:#fbfcff;padding:10px}
    .badge-entry strong{display:block;margin-bottom:8px;font-size:13px;color:#344055}
    .badge-lines{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
    .add-name{margin-top:8px;background:#fff;color:var(--blue);border:1px solid var(--blue)}
    @media(max-width:820px){.summary{grid-template-columns:repeat(2,minmax(0,1fr))}.item{grid-template-columns:1fr}.stats,.release-form,.badge-lines{grid-template-columns:1fr}}
  </style>
</head>
<body>
  <main class="wrap">
    <div class="eyebrow">Express One Customer Portal</div>
    <h1>${escapeHtml(customer.company)}</h1>
    <p>${escapeHtml(customer.contactName || "")}${customer.email ? ` · ${escapeHtml(customer.email)}` : ""}${customer.phone ? ` · ${escapeHtml(customer.phone)}` : ""}</p>
    <section class="summary">
      <div class="metric"><small>Shipping balance</small><strong>$${Number(customer.shippingBalance || 0).toFixed(2)}</strong></div>
      <div class="metric"><small>Badge styles</small><strong>${items.length}</strong></div>
      <div class="metric"><small>Original order</small><strong>$${Number(customer.originalOrderPrice || 0).toFixed(2)}</strong></div>
      <div class="metric"><small>Reorder status</small><strong>${items.some((item) => expressOneItemStatus(item).lowInventory) ? "Review" : "Good"}</strong></div>
    </section>
    <section class="items">${itemCards || "<p>No Express One inventory is set up yet.</p>"}</section>
  </main>
  <script>
    document.addEventListener("click", function(event) {
      var button = event.target.closest("[data-add-name]");
      if (!button) return;
      var form = button.closest("form");
      var list = form ? form.querySelector("[data-name-list]") : null;
      if (!list) return;
      var count = list.querySelectorAll("[data-badge-entry]").length + 1;
      var entry = document.createElement("div");
      entry.className = "badge-entry";
      entry.setAttribute("data-badge-entry", "");
      entry.innerHTML = '<strong>Badge ' + count + '</strong><div class="badge-lines"><input name="badge_line_1" type="text" placeholder="Line 1: Name"><input name="badge_line_2" type="text" placeholder="Line 2: Title / Department optional"><input name="badge_line_3" type="text" placeholder="Line 3: Optional"><select name="badge_fastener"><option value="Magnet">Magnet</option><option value="Pin">Pin</option></select></div>';
      list.appendChild(entry);
      var quantity = form.querySelector("[data-release-quantity]");
      if (quantity) quantity.value = String(Math.min(Number(quantity.max || count), count));
      var firstInput = entry.querySelector("input");
      if (firstInput) firstInput.focus();
    });
  </script>
</body>
</html>`;
}

function expressOneNotFoundHtml() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Express One Portal</title></head><body style="font:16px Arial;padding:40px"><h1>Portal not found</h1><p>Please check the customer ID and access code.</p><p><a href="${APP_BASE_URL}/express-one">Return to Express One login</a></p></body></html>`;
}

function expressOneReleaseThanksHtml(id) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Release Request Received</title></head><body style="font:16px Arial;padding:40px"><h1>Release request received</h1><p>We saved request ${escapeHtml(id)} and will review the badge release.</p><p><a href="${APP_BASE_URL}/express-one">Back to Express One portal</a></p></body></html>`;
}

async function handleExpressOneOpen(req, res, url) {
  const customerId = cleanText(url.searchParams.get("customer"), 120);
  const code = cleanText(url.searchParams.get("code"), 120);
  const customer = await expressOneCustomer(customerId, code);
  if (!customer) return html(res, 404, expressOneNotFoundHtml());
  res.writeHead(303, { Location: expressOnePortalUrl(customer) });
  res.end();
}

async function handleExpressOneRelease(req, res) {
  const formData = await requestFormData(req);
  const customerId = field(formData, "customer_id", 120);
  const code = field(formData, "code", 120);
  const customers = await expressOneCustomers();
  const customerIndex = customers.findIndex((entry) => entry.id === customerId && (!entry.accessCode || entry.accessCode === code));
  const customer = customers[customerIndex];
  if (!customer) throw new Error("Express One customer was not found.");
  const itemId = field(formData, "item_id", 120);
  const itemIndex = (customer.items || []).findIndex((entry) => entry.id === itemId);
  const item = customer.items?.[itemIndex];
  if (!item) throw new Error("Express One inventory item was not found.");
  const status = expressOneItemStatus(item);
  const releaseQuantity = Math.max(1, Math.floor(readPositiveNumber(formData.get("release_quantity"), "Release quantity")));
  if (releaseQuantity > status.quantityRemaining) throw new Error("Release quantity is greater than inventory remaining.");
  const shippingPayment = field(formData, "shipping_payment", 80);
  const line1Values = formData.getAll("badge_line_1").map((value) => cleanText(value, 180));
  const line2Values = formData.getAll("badge_line_2").map((value) => cleanText(value, 180));
  const line3Values = formData.getAll("badge_line_3").map((value) => cleanText(value, 180));
  const fastenerValues = formData.getAll("badge_fastener").map((value) => cleanText(value, 80));
  const badgeNames = line1Values.map((line1, index) => ({
    line1,
    line2: line2Values[index] || "",
    line3: line3Values[index] || "",
    fastener: fastenerValues[index] || "",
  })).filter((entry) => entry.line1 || entry.line2 || entry.line3);
  const namesFileUrl = await saveUpload(formData.get("names_file"));
  const releaseShippingEstimate = EXPRESS_ONE_SHIPPING_ESTIMATE;
  const newShippingBalance = shippingPayment === "add-balance"
    ? Number((Number(customer.shippingBalance || 0) + releaseShippingEstimate).toFixed(2))
    : Number(customer.shippingBalance || 0);
  const shippingPaymentLabel = expressOneShippingPaymentLabel(shippingPayment);
  const release = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    status: "needs-review",
    customerId: customer.id,
    company: customer.company,
    contactName: customer.contactName,
    customerEmail: customer.email,
    customerPhone: customer.phone,
    itemId: item.id,
    itemTitle: item.title,
    itemDescription: item.description,
    quantityRequested: releaseQuantity,
    quantityRemainingBeforeRelease: status.quantityRemaining,
    quantityRemainingAfterRelease: status.quantityRemaining - releaseQuantity,
    shippingPayment,
    shippingPaymentLabel,
    releaseShippingEstimate,
    currentShippingBalance: Number(customer.shippingBalance || 0),
    newShippingBalance,
    quickBooksAction: shippingPayment === "add-balance" ? "Add shipping to customer's QuickBooks invoice balance" : "Collect shipping payment for this release",
    quickBooksInvoiceStatus: shippingPayment === "add-balance" ? "pending-manual-invoice" : "not-needed-yet",
    badgeNames,
    namesFileUrl,
    deliveryNotes: field(formData, "delivery_notes", 2500),
  };
  customer.items[itemIndex] = { ...item, quantityRemaining: release.quantityRemainingAfterRelease };
  customer.shippingBalance = newShippingBalance;
  customers[customerIndex] = customer;
  await writeExpressOneCustomers(customers);
  await writeFile(join(EXPRESS_ONE_RELEASE_DIR, `${release.id}.json`), JSON.stringify(release, null, 2));
  await queueExpressOneLowInventoryEmail(customer, customer.items[itemIndex]);
  res.writeHead(303, { Location: `${APP_BASE_URL}/express-one/release-thanks?id=${encodeURIComponent(release.id)}` });
  res.end();
}

function buildSolarPlacardInput(formData, override = {}) {
  const value = (name, maxLength = 300) => {
    if (Object.prototype.hasOwnProperty.call(override, name)) return String(override[name] ?? "").trim().slice(0, maxLength);
    return field(formData, name, maxLength);
  };
  const numericValue = (name) => {
    if (Object.prototype.hasOwnProperty.call(override, name)) return String(override[name] ?? "");
    return formData.get(name);
  };
  const product = solarProductByKey.get(value("product_key", 80));
  if (!product) throw new Error("Select a solar placard or plate.");
  const quantity = Math.max(1, Math.floor(readPositiveNumber(numericValue("order_quantity"), "Quantity")));
  const customWidth = Number.parseFloat(value("custom_width"));
  const customHeight = Number.parseFloat(value("custom_height"));
  const customArea = product.key === "plate-custom" && Number.isFinite(customWidth) && Number.isFinite(customHeight) && customWidth > 0 && customHeight > 0
    ? Number((customWidth * customHeight).toFixed(2))
    : null;
  if (product.key === "plate-custom") {
    if (customArea === null) throw new Error("Enter a custom width and height in inches.");
    const shortSide = Math.min(customWidth, customHeight);
    const longSide = Math.max(customWidth, customHeight);
    if (longSide > SOLAR_CUSTOM_PLATE_MAX_LONG_SIDE_INCHES || shortSide > SOLAR_CUSTOM_PLATE_MAX_SHORT_SIDE_INCHES) {
      throw new Error('Custom solar plates cannot exceed 12" x 24" or 24" x 12".');
    }
  }
  const unitPrice = product.key === "plate-custom" && customArea !== null
    ? Number((customArea * SOLAR_CUSTOM_PLATE_SQUARE_INCH_RATE).toFixed(2))
    : Number.isFinite(product.unitPrice) ? product.unitPrice : null;
  if (unitPrice === null) throw new Error("Solar pricing is not configured for this item.");
  const totalPrice = unitPrice === null ? null : Number((unitPrice * quantity).toFixed(2));
  const customSize = product.key === "plate-custom" && customArea !== null
    ? `${value("custom_width")} in x ${value("custom_height")} in`
    : "";
  return {
    product,
    quantity,
    customArea,
    customWidth,
    customHeight,
    customSize,
    plateText: value("plate_text", 3000),
    unitPrice,
    totalPrice,
  };
}

function buildSolarPlacardOrderInputs(formData) {
  const rawItems = field(formData, "solar_items_json", 50000);
  if (!rawItems) return [buildSolarPlacardInput(formData)];

  let items;
  try {
    items = JSON.parse(rawItems);
  } catch {
    throw new Error("Solar order list could not be read. Please add the items again.");
  }
  if (!Array.isArray(items) || items.length === 0) throw new Error("Add at least one solar placard or plate before checkout.");
  if (items.length > 50) throw new Error("Please limit each solar checkout to 50 line items.");

  return items.map((item) => buildSolarPlacardInput(formData, {
    product_key: item.product_key,
    order_quantity: item.quantity,
    custom_width: item.custom_width,
    custom_height: item.custom_height,
    plate_text: item.plate_text,
  }));
}

async function handleSolarPlacardPrice(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const input = buildSolarPlacardInput(formData);
  return json(res, 200, {
    unitPrice: input.unitPrice,
    totalPrice: input.totalPrice,
    customSquareInches: input.customArea,
  }, corsHeaders(req));
}

async function handleSolarPlacardCheckout(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const email = field(formData, "email", 320);
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");
  const inputs = buildSolarPlacardOrderInputs(formData);
  const totalQuantity = inputs.reduce((sum, item) => sum + item.quantity, 0);
  const orderTotalPrice = Number(inputs.reduce((sum, item) => sum + item.totalPrice, 0).toFixed(2));
  const planUrl = await saveUpload(formData.get("plan_file"));
  const artworkUrl = await saveUpload(formData.get("artwork"));
  const deliveryMethod = deliveryMethodLabel(defaultedDeliveryMethodValue(formData));
  const isPickup = deliveryMethod !== "Ship";
  const shipping = shippingPlan("solar", deliveryMethod, totalQuantity);
  const commonAttributes = [
    attribute("PDF Plan Sheet / Placard Design", planUrl),
    attribute("Additional Artwork", artworkUrl),
    attribute("Delivery Method", deliveryMethod),
    attribute("Need-by Date", field(formData, "need_by")),
    attribute("Phone", field(formData, "phone")),
    attribute("Company", field(formData, "company")),
    attribute("Notes", field(formData, "notes", 2500)),
    ...shippingAttributes(shipping),
  ].filter(Boolean);
  const solarLineAttributes = (input, index) => [
    attribute("Solar Item #", String(index + 1)),
    attribute("Product", input.product.title),
    attribute("Product Type", input.product.type === "placard" ? "Solar Placard" : "Solar Plate"),
    attribute("Size", input.product.key === "plate-custom" ? input.customSize : input.product.size),
    attribute("Custom Square Inches", input.customArea !== null ? `${input.customArea.toFixed(2)} sq in` : ""),
    attribute("Custom Square Inch Rate", input.product.key === "plate-custom" ? `$${SOLAR_CUSTOM_PLATE_SQUARE_INCH_RATE.toFixed(2)}` : ""),
    attribute("Plate Text", input.plateText),
    ...commonAttributes,
  ].filter(Boolean);
  const attributes = inputs.flatMap((input, index) => solarLineAttributes(input, index));

  const orderRecord = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    type: "solar-placard-order",
    productKey: inputs.length === 1 ? inputs[0].product.key : "multiple-solar-items",
    productTitle: inputs.length === 1 ? inputs[0].product.title : "Multiple Solar Placards / Plates",
    productType: inputs.length === 1 ? inputs[0].product.type : "mixed",
    size: inputs.length === 1 ? inputs[0].product.size : "",
    quantity: totalQuantity,
    unitPrice: inputs.length === 1 ? inputs[0].unitPrice : null,
    totalPrice: orderTotalPrice,
    customWidth: inputs.length === 1 ? field(formData, "custom_width") : "",
    customHeight: inputs.length === 1 ? field(formData, "custom_height") : "",
    customSquareInches: inputs.length === 1 ? inputs[0].customArea : null,
    customSquareInchRate: inputs.some((item) => item.product.key === "plate-custom") ? SOLAR_CUSTOM_PLATE_SQUARE_INCH_RATE : null,
    plateText: inputs.length === 1 ? inputs[0].plateText : "",
    items: inputs.map((item) => ({
      productKey: item.product.key,
      productTitle: item.product.title,
      productType: item.product.type,
      size: item.product.key === "plate-custom" ? item.customSize : item.product.size,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      totalPrice: item.totalPrice,
      customWidth: Number.isFinite(item.customWidth) ? item.customWidth : null,
      customHeight: Number.isFinite(item.customHeight) ? item.customHeight : null,
      customSquareInches: item.customArea,
      plateText: item.plateText,
    })),
    name: field(formData, "name"),
    company: field(formData, "company"),
    email,
    phone: field(formData, "phone"),
    deliveryMethod,
    needBy: field(formData, "need_by"),
    notes: field(formData, "notes", 2500),
    planUrl,
    artworkUrl,
    attributes,
  };
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));

  const draftInput = {
    email,
    note: `Recognition Direct solar placard/plate order ${orderRecord.id}. Delivery method: ${deliveryMethod}.`,
    tags: [
      "solar-placards",
      "proof-required",
      ...new Set(inputs.map((item) => item.product.type)),
      isPickup ? field(formData, "delivery_method") : "ship",
      ...shippingTags(shipping),
    ],
    allowDiscountCodesInCheckout: true,
    taxExempt: false,
    ...draftOrderPickupAddress(isPickup, formData),
    shippingLine: draftOrderShippingLine(shipping),
    lineItems: inputs.map((item, index) => ({
      title: item.product.title,
      quantity: item.quantity,
      originalUnitPriceWithCurrency: { amount: item.unitPrice.toFixed(2), currencyCode: "USD" },
      requiresShipping: true,
      taxable: true,
      customAttributes: solarLineAttributes(item, index),
    })),
    customAttributes: [
      { key: "Configuration ID", value: orderRecord.id },
      { key: "Proof Required", value: "Yes" },
      { key: "Delivery Method", value: deliveryMethod },
      { key: "Shipping Handling Group", value: shipping.label },
      { key: "Solar Line Items", value: String(inputs.length) },
    ],
  };

  return await addCustomOrderToCart(req, res, orderRecord, draftInput, {
    title: inputs.length === 1 ? inputs[0].product.title : "Solar Placards / Plates",
    quantity: inputs.reduce((sum, item) => sum + item.quantity, 0),
    totalPrice: orderTotalPrice,
    deliveryMethod,
  });
}

async function handlePremierAwardPrice(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const input = buildPremierAwardInput(formData);
  return json(res, 200, {
    sku: input.product.sku,
    unitPrice: input.unitPrice,
    totalPrice: input.totalPrice,
    tierLabel: input.tier.label,
    tierMinimumQuantity: input.tier.minimumQuantity,
    caseQuantity: input.product.caseQuantity,
  }, corsHeaders(req));
}

async function handlePremierAwardCheckout(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });
  const wantsJson = (req.headers.accept || "").includes("application/json") || req.headers["x-requested-with"] === "fetch";

  const formData = await requestFormData(req);
  const email = field(formData, "email", 320);
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");
  const input = buildPremierAwardInput(formData);
  const { catalog, product, quantity, tier, unitPrice, totalPrice } = input;
  const productDisplayName = product.displayName || product.title;
  const artworkUrl = await saveUpload(formData.get("artwork"));
  const namesFileUrl = await saveUpload(formData.get("names_file"));
  const deliveryMethod = deliveryMethodLabel(defaultedDeliveryMethodValue(formData));
  const isPickup = deliveryMethod !== "Ship";
  const shipping = classifyPremierAwardShipping(catalog, product, quantity, deliveryMethod);
  const attributes = [
    attribute("Vendor", "JDS / Premier Sport Awards"),
    attribute("SKU", product.sku),
    attribute("Product", productDisplayName),
    attribute("Size", product.size),
    attribute("Option", product.optionValue),
    attribute("Case Quantity", String(product.caseQuantity)),
    attribute("Pricing Tier", tier.label),
    attribute("Plate / Personalization Text", field(formData, "plate_text", 5000)),
    attribute("Names File", namesFileUrl),
    attribute("Logo / Artwork", artworkUrl),
    attribute("Delivery Method", deliveryMethod),
    attribute("Need-by Date", field(formData, "need_by")),
    attribute("Phone", field(formData, "phone")),
    attribute("Company", field(formData, "company")),
    attribute("Notes", field(formData, "notes", 2500)),
    attribute("Proof Required", "Yes"),
    ...shippingAttributes(shipping),
  ].filter(Boolean);

  const orderRecord = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    type: catalog.orderType,
    catalog: catalog.id,
    sku: product.sku,
    productTitle: productDisplayName,
    size: product.size,
    quantity,
    unitPrice,
    totalPrice,
    tierLabel: tier.label,
    caseQuantity: product.caseQuantity,
    name: field(formData, "name"),
    company: field(formData, "company"),
    email,
    phone: field(formData, "phone"),
    deliveryMethod,
    needBy: field(formData, "need_by"),
    plateText: field(formData, "plate_text", 5000),
    notes: field(formData, "notes", 2500),
    artworkUrl,
    namesFileUrl,
    attributes,
  };
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));

  const draftInput = {
    email,
    note: `Recognition Direct ${catalog.noteLabel} order ${orderRecord.id}. Delivery method: ${deliveryMethod}.`,
    tags: [...catalog.tags, isPickup ? field(formData, "delivery_method") : "ship", ...shippingTags(shipping)],
    allowDiscountCodesInCheckout: true,
    taxExempt: false,
    ...draftOrderPickupAddress(isPickup, formData),
    shippingLine: draftOrderShippingLine(shipping),
    lineItems: [
      {
        title: productDisplayName,
        quantity,
        originalUnitPriceWithCurrency: { amount: unitPrice.toFixed(2), currencyCode: "USD" },
        requiresShipping: true,
        taxable: true,
        customAttributes: attributes,
      },
    ],
    customAttributes: [
      { key: "Configuration ID", value: orderRecord.id },
      { key: "Proof Required", value: "Yes" },
      { key: "Delivery Method", value: deliveryMethod },
      { key: "Shipping Handling Group", value: shipping.label },
    ],
  };

  return await addCustomOrderToCart(req, res, orderRecord, draftInput, {
    title: productDisplayName,
    quantity,
    totalPrice,
    deliveryMethod,
  });
}

async function handlePolarCamelPrice(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });

  const formData = await requestFormData(req);
  const input = buildPolarCamelInput(formData);
  return json(res, 200, {
    sku: input.variant.sku,
    unitPrice: input.unitPrice,
    totalPrice: input.totalPrice,
    tierLabel: input.tier.label,
    tierMinimumQuantity: input.tier.minimumQuantity,
    caseQuantity: input.variant.caseQuantity,
  }, corsHeaders(req));
}

const coatedRingneck30 = sku => /^LTM73(?:0[2-9]|1[0-9]|5[2-9]|6[0-9])$/.test(sku);
function ringneck30Title(sku) {
  return "Polar Camel 30 oz. Ringneck Tumbler with " + (/^LTM73[56]/.test(sku) ? "Slider" : "Standard") + " Lid";
}
function ringneck30Option(variant) {
  const label = {
    LTM7302: "All Black", LTM7352: "All Black", LTM7304: "Royal Blue",
    LTM7316: "Black · silver rim", LTM7366: "Black · silver rim",
  }[variant.sku];
  return label ? { ...variant, optionValue: label } : variant;
}
function ringneck30CatalogLabel(product) {
  const sample = product.variants.find(v => coatedRingneck30(v.sku));
  if (!sample) return product;
  return { ...product, title: ringneck30Title(sample.sku), variants: product.variants.map(ringneck30Option) };
}

async function ringneck30Attachment(form, variant) {
  const { sku, optionValue } = variant;
  const sides = field(form, "rd30_sides", 10);
  if (!sides) return null;
  const file = form.get("artwork");
  if (!["1", "2"].includes(sides) || !file?.size || file.size > 48 * 1024 * 1024 ||
      file.type !== "application/pdf" || file.name !== "RD-" + sku + "-design.pdf" ||
      form.getAll("artwork").length !== 1) {
    throw new Error("Attach the design for the selected tumbler color and lid again.");
  }
  // The designer exports one actual-size engraving page per selected side.
  // Validate the embedded selection before attaching a reference to a cart line.
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loading = getDocument({ data: bytes, isEvalSupported: false, stopAtErrors: true, disableFontFace: true, useSystemFonts: false });
  try {
    const doc = await loading.promise;
    const labels = sides === "2" ? ["Front", "Back"] : ["Front"];
    const pages = await doc.getPageLabels();
    if (doc.numPages !== labels.length || !labels.every((s, i) => pages?.[i] === s)) throw new Error("Faces");
    const embedded = await doc.getAttachmentContent("design.json");
    if (!embedded?.length || embedded.length > 2 * 1024 * 1024) throw new Error("Manifest");
    const { product: pick, physicalLayout: layout } = JSON.parse(new TextDecoder().decode(embedded));
    const lid = ringneck30Title(sku).endsWith("Slider Lid") ? "Slider lid" : "Standard lid";
    const guide = ["LTM7302", "LTM7352"].includes(sku) ? "jds-f642e44300aab50633-engraving-sides" : "jds-9cf9efec9cc6bc1a65-engraving-sides";
    if (pick.sku !== sku || pick.name !== "30 oz Polar Camel tumbler · " + lid || pick.color !== optionValue ||
        pick.decoration !== "Engraving" || pick.engraving?.length !== labels.length || layout.guide !== guide ||
        layout.scale !== 1 || layout.units !== "pt" || layout.pointsPerInch !== 72 || layout.sheets.length !== labels.length) throw new Error("Model");
    for (const [i, side] of labels.entries()) {
      const sheet = layout.sheets[i], page = await doc.getPage(i + 1);
      const [x, y, right, top] = page.view;
      const correct = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 0.01;
      if (page.rotate || page.userUnit !== 1 || pick.engraving[i] !== side || sheet.position !== side ||
          !correct(right - x, 422.99) || !correct(top - y, 255.39) ||
          !correct(sheet.width, right - x) || !correct(sheet.height, top - y)) throw new Error("Page");
    }
  } catch {
    throw new Error("Attach the design for the selected tumbler color, lid and engraving sides again.");
  } finally {
    await loading.destroy();
  }
  return { sides: sides === "2" ? "Front and back" : "Front only", sha256, reference: sha256.slice(0, 8).toUpperCase() };
}

async function handlePolarCamelCheckout(req, res) {
  const origin = req.headers.origin || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: "Origin is not allowed." });
  const wantsJson = (req.headers.accept || "").includes("application/json") || req.headers["x-requested-with"] === "fetch";

  const formData = await requestFormData(req);
  const email = field(formData, "email", 320);
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");
  const input = buildPolarCamelInput(formData);
  const { quantity, tier, unitPrice, totalPrice } = input;
  const coated30 = coatedRingneck30(input.variant.sku);
  const ringneck30 = coated30 || ["LTM7301", "LTM7351"].includes(input.variant.sku);
  const familyArt = await familyAttachment(formData, input);
  const family = familyArt || familyRequested(formData) ? familyItems[input.variant.sku] : null;
  const waterArt = await waterAttachment(formData, input);
  const waterChoice = (waterArt || waterRequested(formData)) ? bottleSizes[input.variant.sku] : null;
  const orderForm20 = ring20Requested(formData);
  const art20 = await ring20Attachment(formData, input);
  const coated20 = Object.hasOwn(ring20,input.variant.sku);
  const product = family ? { ...input.product, title:family.name, optionName:family.title==="Clear glass"?"Finish":family.style==="sports"?"Sport":input.product.optionName } : coated20 ? { ...input.product, title: ring20Title(input.variant.sku) } : ringneck30 ? { ...input.product, title: ringneck30Title(input.variant.sku) } : input.product;
  const bottle32 = await bottle32Attachment(formData, input);
  const variant = family ? { ...input.variant,optionValue:family.title } : coated20 ? { ...input.variant,optionValue:ring20[input.variant.sku].title } : bottle32 ? { ...input.variant, optionValue: bottle32.option } : coated30 ? ringneck30Option(input.variant) : input.variant;
  const orderForm30 = ringneck30 && field(formData, "rd30_source") === "design-center";
  const designer30 = orderForm30 && coated30;
  const designArtwork = designer30 ? await ringneck30Attachment(formData, variant) : art20 || bottle32 || waterArt || familyArt;
  const nativeLaunchRequested=field(formData,'rd_tumbler_flow')==='20oz-v1';
  const nativeTumblerLaunch=nativeLaunchRequested?tumblerPrivate?.authorizeLaunchSave({sku:variant.sku,quantity,email}):null;
  if(nativeLaunchRequested&&!nativeTumblerLaunch)return json(res,409,{error:'This checkout is paused. Use regular ordering.'},corsHeaders(req));
  const artworkUrl = await saveUpload(formData.get("artwork"));
  const personalizationFileUrl = await saveUpload(formData.get("personalization_file"));
  const deliveryMethod = deliveryMethodLabel(defaultedDeliveryMethodValue(formData));
  const isPickup = deliveryMethod !== "Ship";
  const shipping = shippingPlan("standard", deliveryMethod, quantity, { standard: 6, large: Math.max(12, Number(variant.caseQuantity || 12)), oversized: 48 });
  const attributes = [
    attribute("Vendor", "JDS Polar Camel"),
    attribute("SKU", variant.sku),
    attribute("Product", product.title),
    attribute(product.optionName || "Option", variant.optionValue),
    attribute("Product Type", product.type),
    attribute("Case Quantity", String(variant.caseQuantity)),
    attribute("Pricing Tier", tier.label),
    attribute("Personalization Text", field(formData, "personalization_text", 5000)),
    attribute("Personalization File", personalizationFileUrl),
    ...(family ? [attribute("Design option",family.lid),attribute("Design component",family.component),attribute("Decoration","Engraving")] : []),
    ...(waterChoice ? [attribute("Lid",waterChoice.lid),attribute("Bottle size",String(waterChoice.size)+" oz"),attribute("Decoration","Engraving")] : []),
    ...(orderForm20 ? [attribute("Lid",ring20[variant.sku].lid),attribute("Decoration","Engraving")] : []),
    ...(bottle32 ? [attribute("Lid", bottle32.lid), attribute("Decoration", bottle32.finish), attribute("Bottle variant", bottle32.variantId)] : []),
    ...(designArtwork ? [
      attribute("Engraving sides", designArtwork.sides),
      attribute("Artwork reference", designArtwork.reference),
    ] : []),
    attribute("Logo / Artwork", artworkUrl),
    attribute("Delivery Method", deliveryMethod),
    attribute("Need-by Date", field(formData, "need_by")),
    attribute("Phone", field(formData, "phone")),
    attribute("Company", field(formData, "company")),
    attribute("Notes", field(formData, "notes", 2500)),
    attribute("Proof Required", "Yes"),
    ...shippingAttributes(shipping),
  ].filter(Boolean);

  const orderRecord = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    type: "polar-camel-order",
    ...(nativeTumblerLaunch?{nativeTumblerLaunch}:{}),
    ...(designArtwork ? { designCenter: designArtwork } : {}),
    sku: variant.sku,
    productTitle: product.title,
    optionValue: variant.optionValue,
    productType: product.type,
    quantity,
    unitPrice,
    totalPrice,
    tierLabel: tier.label,
    caseQuantity: variant.caseQuantity,
    name: field(formData, "name"),
    company: field(formData, "company"),
    email,
    phone: field(formData, "phone"),
    deliveryMethod,
    needBy: field(formData, "need_by"),
    personalizationText: field(formData, "personalization_text", 5000),
    notes: field(formData, "notes", 2500),
    artworkUrl,
    personalizationFileUrl,
    attributes,
  };
  await writeFile(join(ORDER_DIR, `${orderRecord.id}.json`), JSON.stringify(orderRecord, null, 2));

  const draftInput = {
    email,
    note: `Recognition Direct Polar Camel order ${orderRecord.id}. Delivery method: ${deliveryMethod}.`,
    tags: ["polar-camel", "proof-required", product.type, isPickup ? field(formData, "delivery_method") : "ship", ...shippingTags(shipping)],
    allowDiscountCodesInCheckout: true,
    taxExempt: false,
    ...draftOrderPickupAddress(isPickup, formData),
    shippingLine: draftOrderShippingLine(shipping),
    lineItems: [
      {
        title: `${product.title} - ${variant.optionValue}`,
        quantity,
        originalUnitPriceWithCurrency: { amount: unitPrice.toFixed(2), currencyCode: "USD" },
        requiresShipping: true,
        taxable: true,
        customAttributes: attributes,
      },
    ],
    customAttributes: [
      { key: "Configuration ID", value: orderRecord.id },
      { key: "Proof Required", value: "Yes" },
      { key: "Delivery Method", value: deliveryMethod },
      { key: "Shipping Handling Group", value: shipping.label },
    ],
  };

  return await addCustomOrderToCart(req, res, orderRecord, draftInput, {
    title: `${product.title} - ${variant.optionValue}`,
    ...(orderForm30 || orderForm20 || bottle32 || waterChoice || family ? { useContact: true } : {}),
    ...(designArtwork ? { description: (familyArt ? family.lid + " · " + variant.sku + " · " : waterArt ? waterArt.lid + " · " + variant.sku + " · " : art20 ? art20.lid + " · " + variant.sku + " · " : bottle32 ? "Flip lid · " + variant.sku + " · " : "") + designArtwork.sides + " · Design " + designArtwork.reference } : {}),
    quantity,
    totalPrice,
    deliveryMethod,
  });
}

async function handleUpload(req, res, pathname) {
  const name = pathname.slice("/uploads/".length);
  if (!/^[a-f0-9-]+\.(pdf|ai|eps|psd|jpg|jpeg|png|txt|csv)$/i.test(name)) return json(res, 404, { error: "Not found." });
  try {
    const bytes = await readFile(join(UPLOAD_DIR, name));
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${name}"` });
    res.end(bytes);
  } catch {
    json(res, 404, { error: "Not found." });
  }
}

async function servePublicFile(res, name, contentType, extraHeaders = {}) {
  try {
    const bytes = await readFile(join(PUBLIC_DIR, name));
    const headers = { "Content-Type": contentType, ...extraHeaders };
    if (contentType.includes("text/html")) headers["X-Robots-Tag"] = "noindex, nofollow";
    res.writeHead(200, headers);
    res.end(bytes);
  } catch {
    json(res, 404, { error: "Not found." });
  }
}

function nameBadgePageHtml() {
  const priceBreakText = NAME_BADGE_BASE_PRICE_BREAKS.length
    ? NAME_BADGE_BASE_PRICE_BREAKS.map((priceBreak) => `${priceBreak.minimumQuantity}+ framed badges: $${priceBreak.unitPrice.toFixed(2)} each`).join(" | ")
    : "Quantity pricing is not configured yet.";
  const pageTitle = "Custom Name Badges San Diego | Recognition Direct";
  const pageDescription = "Order custom name badges in San Diego with badge colors, frames, fasteners, quantity pricing, artwork upload, and proof before production.";
  const faqSchema = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: "Can I order custom name badges online?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Yes. Recognition Direct lets customers order custom name badges online with size, badge color, frame, fastener, finish, and name list options."
        }
      },
      {
        "@type": "Question",
        name: "Will I receive a proof before name badges are made?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Yes. Recognition Direct sends a proof before production so badge layout, names, logo placement, and options can be reviewed."
        }
      },
      {
        "@type": "Question",
        name: "What is Express One for name badges?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Prepay for your full badge quantity at the applicable quantity price. Recognition Direct holds extra badge inventory for future requests. Additional requests from held stock receive priority production and typically ship the same day or next business day, not including the initial stock order. Later release shipping is additional and accumulated shipping charges are invoiced when your held inventory is used up."
        }
      },
      {
        "@type": "Question",
        name: "Can I upload a name list for badges?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Yes. Customers can type badge names into the order form or upload a text or CSV file with the badge names."
        }
      }
    ]
  }).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(pageDescription)}">
  ${checkoutSeoTags({ title: pageTitle, description: pageDescription, path: "/name-badges" })}
  <script type="application/ld+json">${faqSchema}</script>
  <style>
    :root{--ink:#18212f;--muted:#5d6675;--line:#d9dee7;--accent:#c6262e;--blue:#3154b8}
    *{box-sizing:border-box}
    body{margin:0;background:#fff;color:var(--ink);font:16px/1.45 Arial,Helvetica,sans-serif}
    .wrap{width:min(1120px,calc(100% - 32px));margin:0 auto;padding:38px 0 46px}
    .hero{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:28px;align-items:start}
    .art{min-width:0;min-height:420px;border:1px solid var(--line);border-radius:8px;background:linear-gradient(135deg,#f8fafc,#e9eef7);display:grid;gap:18px;align-content:start;justify-items:center;padding:24px;overflow:hidden}
    .badge-preview{width:min(620px,100%);text-align:center}
    .badge-preview img{display:block;width:100%;height:auto;border-radius:8px;box-shadow:0 18px 45px rgba(24,33,47,.16)}
    .badge-preview span{display:block;margin-top:10px;color:var(--muted)}
    .badge-price-chart{width:100%;min-width:0;border:1px solid var(--line);border-radius:8px;background:#fff;padding:14px;text-align:left}
    .badge-price-chart h2{margin:0 0 10px;font-size:20px;line-height:1.2}
    .badge-price-chart__list{display:grid;gap:10px}
    .badge-price-chart__row{display:grid;gap:8px;border:1px solid var(--line);border-radius:6px;padding:10px;background:#fbfcff}
    .badge-price-chart__row>strong{display:block;font-size:13px;line-height:1.25;color:var(--ink)}
    .badge-price-chart__prices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
    .badge-price-chart__prices span{display:grid;gap:2px;min-width:0;border:1px solid #e1e6ef;border-radius:4px;background:#fff;padding:6px;text-align:center;font-size:12px;line-height:1.15}
    .badge-price-chart__prices b{display:block;color:#344055;font-size:10px;letter-spacing:.02em}
    .badge-price-chart p{margin:10px 0 0;color:var(--muted);font-size:13px}
    h1{margin:0 0 10px;font-size:clamp(34px,5vw,58px);line-height:1}
    .intro{margin:0 0 20px;color:var(--muted);font-size:18px}
    .badge-steps{margin:-4px 0 20px;border:1px solid var(--line);border-left:4px solid var(--blue);border-radius:8px;background:#f8fafd;padding:16px 18px}
    .badge-steps h2{margin:0 0 12px;font-size:20px;line-height:1.2}
    .badge-steps ol{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0;padding:0;list-style:none}
    .badge-steps li{border:1px solid #dfe6f1;border-radius:6px;background:#fff;padding:12px}
    .badge-steps strong{display:block;color:var(--ink);font-size:14px;line-height:1.25}
    .badge-steps span{display:block;margin-top:5px;color:var(--muted);font-size:13px;line-height:1.35}
    form{display:grid;gap:16px}
    .panel{border:1px solid var(--line);border-radius:8px;padding:18px;background:#fff}
    .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
    label,legend{display:block;margin:0 0 6px;font-size:13px;font-weight:800;color:#344055}
    input,select,textarea{width:100%;min-height:44px;border:1px solid #b9c3d2;border-radius:4px;padding:10px;font:inherit}
    input[type="checkbox"]{width:auto;min-height:0;padding:0}
    .choice{display:flex;gap:10px;align-items:center;margin:0;font-size:15px;color:var(--ink)}
    .choice span{font-weight:900}
    textarea{min-height:112px;resize:vertical}
    .full{grid-column:1/-1}
    .price{border-radius:8px;background:var(--ink);color:#fff;padding:18px}
    .price small{color:#d7dde8;text-transform:uppercase;font-weight:800;letter-spacing:.05em}
    .total{margin:6px 0;font-size:42px;font-weight:900;line-height:1}
    .note{margin:8px 0 0;color:var(--muted);font-size:13px}
    .price .note{color:#d7dde8}
    .actions{display:grid;gap:10px}
    button{min-height:50px;border:0;border-radius:4px;background:var(--accent);color:#fff;font:inherit;font-weight:900;cursor:pointer}
    button:disabled{background:#98a1af;cursor:not-allowed}
    .status{min-height:22px;color:var(--muted);font-size:14px}
    .mobile-checkout{display:none}
    .seo-band{margin-top:30px;border:1px solid var(--line);border-left:5px solid var(--accent);border-radius:8px;background:#fff;padding:24px}
    .seo-band p{margin:0;color:var(--muted)}
    .seo-band h2{margin:0 0 12px;font-size:28px;line-height:1.15}
    .seo-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:18px}
    .seo-card{border:1px solid var(--line);border-radius:8px;background:#f7f9fd;padding:16px}
    .seo-card strong{display:block;margin-bottom:6px}
    .seo-card span{display:block;color:var(--muted);font-size:14px}
    .faq{margin-top:24px}
    .faq h3{margin:0 0 8px;font-size:20px}
    .faq details{border-top:1px solid var(--line);padding:14px 0}
    .faq details:last-child{border-bottom:1px solid var(--line)}
    .faq summary{cursor:pointer;font-weight:900}
    .faq p{margin:8px 0 0;color:var(--muted)}
    @media(max-width:820px){.hero,.grid,.badge-steps ol{grid-template-columns:1fr}.art{min-height:260px}}
    @media(max-width:820px){
      .wrap{padding-bottom:128px}
      .mobile-checkout{position:fixed;right:12px;bottom:12px;left:12px;z-index:30;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;border:1px solid rgba(255,255,255,.18);border-radius:8px;background:var(--ink);box-shadow:0 18px 44px rgba(24,33,47,.25);color:#fff;padding:12px}
      .mobile-checkout strong{display:block;font-size:20px;line-height:1.1}
      .mobile-checkout span{display:block;color:#d7dde8;font-size:12px;line-height:1.25}
      .mobile-checkout button{min-height:44px;padding:0 16px}
      .seo-grid{grid-template-columns:1fr}
    }
  </style>
</head>
<body>
  <main class="wrap">
    <div class="hero">
      <div class="art" aria-label="Name badge preview">
        <div class="badge-preview">
          <img data-badge-preview src="${APP_BASE_URL}/assets/name-badges/1x3-white-no-frame.png" alt="Selected name badge preview" width="902" height="303">
          <span data-badge-preview-caption>White 1&quot; x 3&quot; badge with no frame</span>
        </div>
        ${nameBadgePriceChartHtml()}
      </div>
      <div>
        <p class="note">Recognition Direct</p>
        <h1>Name Badges</h1>
        <p class="intro">Order custom name badges online with your choice of badge size, color, frame, finish, and fastener. We send a proof before production so your badge names, logo, and layout can be reviewed.</p>
        ${productTrustBlocksHtml("name-badges")}
        <section class="badge-steps" aria-labelledby="badge-steps-heading">
          <h2 id="badge-steps-heading">How name badge ordering works</h2>
          <ol>
            <li>
              <strong>1. Choose badge options</strong>
              <span>Select size, color, frame, finish, and fastener.</span>
            </li>
            <li>
              <strong>2. Add names</strong>
              <span>Type badge text or upload a names list.</span>
            </li>
            <li>
              <strong>3. Upload artwork</strong>
              <span>Attach your logo or artwork file if needed.</span>
            </li>
            <li>
              <strong>4. Review your proof</strong>
              <span>We send a layout proof before production.</span>
            </li>
          </ol>
        </section>

        <form id="badge-form" action="${APP_BASE_URL}/api/name-badge-checkout" method="post" enctype="multipart/form-data">
          <div class="panel grid">
            <div>
              <label for="order_quantity">Quantity</label>
              <input id="order_quantity" name="order_quantity" type="number" min="1" step="1" value="1" required>
            </div>
            <div class="full">
              <label class="choice">
                <input type="checkbox" name="express_one" value="yes">
                <span>Use Express One for this order</span>
              </label>
              <p class="note">Prepay for your full badge quantity at the applicable quantity price. We hold your extra badge inventory; send names and request badges as needed. Additional requests from held stock receive priority production and typically ship the same day or next business day. This timing does not apply to the initial stock order. Later release shipping is additional and accumulated shipping charges are invoiced when your held inventory is used up. In Notes, tell us how many badges you need now and how many to hold.</p>
            </div>
            <div>
              <label for="badge_size">Size</label>
              <select id="badge_size" name="badge_size">
                <option value="1x3">1&quot; x 3&quot;</option>
                <option value="1-5x3">1.5&quot; x 3&quot;</option>
              </select>
            </div>
            <div>
              <label for="badge_color">Color</label>
              <select id="badge_color" name="badge_color">
                <option value="white">White</option>
                <option value="brushed-gold">Brushed Gold</option>
                <option value="brushed-silver">Brushed Silver</option>
              </select>
            </div>
            <div>
              <label for="badge_frame">Frame</label>
              <select id="badge_frame" name="badge_frame">
                <option value="no-frame">No Frame</option>
                <option value="silver-frame">Silver Frame</option>
                <option value="gold-frame">Gold Frame</option>
              </select>
            </div>
            <div>
              <label for="badge_finish">Finish</label>
              <select id="badge_finish" name="badge_finish">
                <option value="standard">Standard</option>
                <option value="epoxy-dome">Epoxy Dome Finish</option>
              </select>
            </div>
            <div>
              <label for="badge_fastener">Fastener</label>
              <select id="badge_fastener" name="badge_fastener">
                <option value="magnetic">Magnetic</option>
                <option value="pin">Pin</option>
              </select>
            </div>
            <div>
              <label for="delivery_method">Delivery</label>
              <select id="delivery_method" name="delivery_method">
                <option value="ship">Ship</option>
                <option value="pickup-spring-valley">${SPRING_VALLEY_PICKUP_LABEL}</option>
              </select>
            </div>
            <div class="full">
              <p class="note">Custom sizes and colors are available by request. <a href="${APP_BASE_URL}/custom-name-badges">Tell us what you need</a>.</p>
            </div>
            <div class="full">
              <label for="badge_names">Names / badge text</label>
              <textarea id="badge_names" name="badge_names" placeholder="One badge per line. Example:&#10;Roth Ward - Owner&#10;Jane Smith - Sales"></textarea>
            </div>
            <div>
              <label for="names_file">Names file upload</label>
              <input id="names_file" name="names_file" type="file" accept=".txt,.csv,text/plain,text/csv">
            </div>
            <div>
              <label for="artwork">Logo / artwork upload</label>
              <input id="artwork" name="artwork" type="file" accept=".pdf,.ai,.eps,.psd,.jpg,.jpeg,.png">
            </div>
            <div>
              <label for="need_by">Need-by date</label>
              <input id="need_by" name="need_by" type="date">
            </div>
          </div>

          <div class="panel grid">
            <div>
              <label for="email">Email</label>
              <input id="email" name="email" type="email" required>
            </div>
            <div>
              <label for="phone">Phone</label>
              <input id="phone" name="phone" type="tel">
            </div>
            <div class="full">
              <label for="notes">Notes</label>
              <textarea id="notes" name="notes" placeholder="Tell us about layout, font, logo placement, or anything else we should know."></textarea>
            </div>
          </div>

          <div class="price">
            <small>Estimated total</small>
            <div class="total" data-total>$0.00</div>
            <p class="note" data-price-note>${escapeHtml(priceBreakText)}</p>
          </div>

          <div class="actions">
            <button type="submit" ${NAME_BADGE_BASE_PRICE_BREAKS.length ? "" : "disabled"}>Add name badges to checkout</button>
            <div class="status" data-status></div>
          </div>
        </form>
      </div>
    </div>
    <div class="mobile-checkout" aria-live="polite">
      <div>
        <strong data-mobile-total>$0.00</strong>
        <span data-mobile-status>Choose options, then continue.</span>
      </div>
      <button type="button" data-mobile-continue>Checkout</button>
    </div>

    <section class="seo-band" aria-labelledby="name-badge-seo-heading">
      <p class="note">Local name badge ordering</p>
      <h2 id="name-badge-seo-heading">Custom name badges for San Diego, East County, Spring Valley, La Mesa, and beyond</h2>
      <p>Recognition Direct has helped local companies, schools, offices, restaurants, medical teams, real estate offices, and service businesses order professional name badges for years. Choose standard badge options online, upload your logo or name list, and receive a proof before production.</p>
      <div class="seo-grid">
        <div class="seo-card">
          <strong>Badge options online</strong>
          <span>Choose 1&quot; x 3&quot; or 1.5&quot; x 3&quot; badges, white, brushed gold, or brushed silver, with no frame, silver frame, or gold frame.</span>
        </div>
        <div class="seo-card">
          <strong>Express One reorders</strong>
          <span>Order a larger quantity to receive quantity pricing, then let us hold badge stock for fast future employee or staff badge releases.</span>
        </div>
        <div class="seo-card">
          <strong>Proof before production</strong>
          <span>We review names, logo placement, frame choice, fastener, and finish before making your badges.</span>
        </div>
      </div>

      <div class="faq" aria-label="Name badge frequently asked questions">
        <h3>Name Badge Ordering Questions</h3>
        <details>
          <summary>Can I upload a list of names?</summary>
          <p>Yes. You can type names directly into the order form or upload a text or CSV file with the badge names.</p>
        </details>
        <details>
          <summary>What badge options are available?</summary>
          <p>Standard options include 1&quot; x 3&quot; and 1.5&quot; x 3&quot; sizes, white, brushed gold, and brushed silver badge colors, no frame, silver frame, gold frame, magnetic fastener, pin fastener, and epoxy dome finish.</p>
        </details>
        <details>
          <summary>What is Express One?</summary>
          <p>Prepay for your full badge quantity at the applicable quantity price. We hold your extra badge inventory for future requests, which receive priority production and typically ship the same day or next business day. This timing applies to additional requests from held stock, not the initial order. Later release shipping is additional; we invoice the accumulated shipping charges when your held inventory is used up. <a href="https://recognition-direct.com/pages/contact">Ask about Express One or request badges from stock</a>.</p>
        </details>
        <details>
          <summary>Do I get a proof before production?</summary>
          <p>Yes. We send a proof before production so you can review the design before the badges are made.</p>
        </details>
      </div>
    </section>
  </main>
  <script>
    const form = document.querySelector('#badge-form');
    const total = document.querySelector('[data-total]');
    const status = document.querySelector('[data-status]');
    const button = form.querySelector('button');
    const mobileTotal = document.querySelector('[data-mobile-total]');
    const mobileStatus = document.querySelector('[data-mobile-status]');
    const mobileContinue = document.querySelector('[data-mobile-continue]');
    const preview = document.querySelector('[data-badge-preview]');
    const previewCaption = document.querySelector('[data-badge-preview-caption]');
    const previewImages = {
      '1x3|white|no-frame': '1x3-white-no-frame.png',
      '1x3|white|gold-frame': '1x3-white-gold-frame.png',
      '1x3|white|silver-frame': '1x3-white-silver-frame.png',
      '1x3|brushed-gold|no-frame': '1x3-brushed-gold-no-frame.png',
      '1x3|brushed-gold|gold-frame': '1x3-brushed-gold-gold-frame.png',
      '1x3|brushed-silver|no-frame': '1x3-brushed-silver-no-frame.png',
      '1x3|brushed-silver|silver-frame': '1x3-brushed-silver-silver-frame.png',
      '1-5x3|white|no-frame': '1-5x3-white-no-frame.png',
      '1-5x3|white|gold-frame': '1-5x3-white-gold-frame.png',
      '1-5x3|white|silver-frame': '1-5x3-white-silver-frame.png',
      '1-5x3|brushed-gold|no-frame': '1-5x3-brushed-gold-no-frame.png',
      '1-5x3|brushed-gold|gold-frame': '1-5x3-brushed-gold-gold-frame.png',
      '1-5x3|brushed-silver|no-frame': '1-5x3-brushed-silver-no-frame.png',
      '1-5x3|brushed-silver|silver-frame': '1-5x3-brushed-silver-silver-frame.png'
    };
    const labels = {
      '1x3': '1" x 3"',
      '1-5x3': '1.5" x 3"',
      white: 'White',
      'brushed-gold': 'Brushed Gold',
      'brushed-silver': 'Brushed Silver',
      'no-frame': 'No Frame',
      'gold-frame': 'Gold Frame',
      'silver-frame': 'Silver Frame'
    };
    function updatePreview() {
      const size = form.elements.badge_size.value;
      const color = form.elements.badge_color.value;
      const frame = form.elements.badge_frame.value;
      const key = [size, color, frame].join('|');
      const fallbackKey = [size, color, 'no-frame'].join('|');
      const file = previewImages[key] || previewImages[fallbackKey] || previewImages['1x3|white|no-frame'];
      preview.src = '${APP_BASE_URL}/assets/name-badges/' + file;
      preview.alt = labels[color] + ' ' + labels[size] + ' badge preview, ' + labels[frame];
      previewCaption.textContent = labels[color] + ' ' + labels[size] + ' badge, ' + labels[frame];
    }
    function syncMobileCheckout() {
      if (mobileTotal) mobileTotal.textContent = total.textContent || '$0.00';
      if (mobileStatus) mobileStatus.textContent = status.textContent || 'Choose options, then continue.';
    }
    function scrollToCheckout() {
      const firstInvalid = Array.from(form.elements).find((field) => field.willValidate && !field.checkValidity());
      const target = firstInvalid || button || form;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => {
        if (typeof target.focus === 'function') target.focus({ preventScroll: true });
        if (firstInvalid) form.reportValidity();
      }, 300);
    }
    async function price() {
      updatePreview();
      status.textContent = 'Checking price...';
      syncMobileCheckout();
      try {
        const response = await fetch('${APP_BASE_URL}/api/name-badge-price', { method: 'POST', body: new FormData(form) });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Price unavailable');
        total.textContent = '$' + payload.totalPrice.toFixed(2);
        status.textContent = '$' + payload.unitPrice.toFixed(2) + ' each based on quantity.';
        button.disabled = false;
        syncMobileCheckout();
      } catch (error) {
        total.textContent = '$0.00';
        status.textContent = error.message || 'Pricing is not available yet.';
        button.disabled = true;
        syncMobileCheckout();
      }
    }
    if (mobileContinue) mobileContinue.addEventListener('click', scrollToCheckout);
    form.addEventListener('input', price);
    form.addEventListener('change', price);
    updatePreview();
    price();
  </script>
  ${customCartClientScript()}
</body>
</html>`;
}

function customNameBadgePageHtml() {
  const pageTitle = "Custom Name Badge Request | Recognition Direct";
  const pageDescription = "Request custom name badge sizes, colors, frames, fasteners, or finishes from Recognition Direct with logo upload and follow-up pricing.";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(pageDescription)}">
  ${checkoutSeoTags({ title: pageTitle, description: pageDescription, path: "/custom-name-badges" })}
  <style>
    :root{--ink:#18212f;--muted:#5d6675;--line:#d9dee7;--accent:#c6262e;--blue:#3154b8}
    *{box-sizing:border-box}
    body{margin:0;background:#fff;color:var(--ink);font:16px/1.45 Arial,Helvetica,sans-serif}
    .wrap{width:min(920px,calc(100% - 32px));margin:0 auto;padding:42px 0 52px}
    .eyebrow{margin:0 0 8px;color:var(--accent);font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
    h1{margin:0;font-size:clamp(34px,5vw,56px);line-height:1}
    .intro{margin:14px 0 24px;color:var(--muted);font-size:18px}
    form{display:grid;gap:16px}
    .panel{border:1px solid var(--line);border-radius:8px;padding:18px;background:#fff}
    .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
    .full{grid-column:1/-1}
    label{display:block;margin:0 0 6px;font-size:13px;font-weight:800;color:#344055}
    input,select,textarea{width:100%;min-height:44px;border:1px solid #b9c3d2;border-radius:4px;padding:10px;font:inherit}
    textarea{min-height:130px;resize:vertical}
    button{min-height:50px;border:0;border-radius:4px;background:var(--accent);color:#fff;font:inherit;font-weight:900;cursor:pointer}
    .back{display:inline-block;margin-top:18px;color:var(--blue)}
    @media(max-width:760px){.grid{grid-template-columns:1fr}}
  </style>
</head>
<body>
  <main class="wrap">
    <p class="eyebrow">Recognition Direct</p>
    <h1>Custom Name Badge Request</h1>
    <p class="intro">Use this form for custom badge sizes, custom colors, or badge requests that need review before pricing. This form does not create a checkout.</p>
    <form action="${APP_BASE_URL}/api/custom-name-badge-inquiry" method="post" enctype="multipart/form-data">
      <div class="panel grid">
        <div>
          <label for="name">Name</label>
          <input id="name" name="name" required>
        </div>
        <div>
          <label for="company">Company</label>
          <input id="company" name="company">
        </div>
        <div>
          <label for="email">Email</label>
          <input id="email" name="email" type="email" required>
        </div>
        <div>
          <label for="phone">Phone</label>
          <input id="phone" name="phone" type="tel">
        </div>
        <div>
          <label for="estimated_quantity">Estimated quantity</label>
          <input id="estimated_quantity" name="estimated_quantity" type="number" min="1" step="1">
        </div>
        <div>
          <label for="need_by">Need-by date</label>
          <input id="need_by" name="need_by" type="date">
        </div>
      </div>

      <div class="panel grid">
        <div>
          <label for="requested_size">Requested size</label>
          <input id="requested_size" name="requested_size" placeholder='Example: 2" x 3"'>
        </div>
        <div>
          <label for="requested_color">Requested color</label>
          <input id="requested_color" name="requested_color" placeholder="Example: Black, red, brushed copper">
        </div>
        <div>
          <label for="frame_preference">Frame preference</label>
          <select id="frame_preference" name="frame_preference">
            <option value="">No preference</option>
            <option>No Frame</option>
            <option>Silver Frame</option>
            <option>Gold Frame</option>
          </select>
        </div>
        <div>
          <label for="fastener_preference">Fastener preference</label>
          <select id="fastener_preference" name="fastener_preference">
            <option value="">No preference</option>
            <option>Magnetic</option>
            <option>Pin</option>
          </select>
        </div>
        <div>
          <label for="finish_preference">Finish preference</label>
          <select id="finish_preference" name="finish_preference">
            <option value="">No preference</option>
            <option>Standard</option>
            <option>Epoxy Dome</option>
          </select>
        </div>
        <div>
          <label for="artwork">Logo / artwork upload</label>
          <input id="artwork" name="artwork" type="file" accept=".pdf,.ai,.eps,.psd,.jpg,.jpeg,.png">
        </div>
        <div class="full">
          <label for="notes">What do you need?</label>
          <textarea id="notes" name="notes" placeholder="Tell us about badge size, color, layout, logo placement, and any special requirements."></textarea>
        </div>
      </div>

      <button type="submit">Send custom badge request</button>
    </form>
    <a class="back" href="${APP_BASE_URL}/name-badges">Back to standard name badges</a>
  </main>
</body>
</html>`;
}

function customNameBadgeThanksHtml(url) {
  const id = escapeHtml(url.searchParams.get("id") || "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Custom Name Badge Request Sent | Recognition Direct</title>
  <style>body{margin:0;font:16px/1.45 Arial,Helvetica,sans-serif;color:#18212f}.wrap{width:min(760px,calc(100% - 32px));margin:0 auto;padding:56px 0}.box{border:1px solid #d9dee7;border-radius:8px;padding:24px}h1{margin:0 0 12px;font-size:38px;line-height:1}p{color:#5d6675}.button{display:inline-flex;align-items:center;justify-content:center;min-height:46px;margin-top:10px;padding:0 18px;background:#3154b8;color:#fff;text-decoration:none;border-radius:4px;font-weight:800}</style>
</head>
<body>
  <main class="wrap">
    <div class="box">
      <h1>Request sent</h1>
      <p>Thank you. Your custom name badge request has been saved for review. We will follow up with pricing before any checkout is created.</p>
      ${id ? `<p>Request ID: ${id}</p>` : ""}
      <a class="button" href="${APP_BASE_URL}/name-badges">Back to name badges</a>
    </div>
  </main>
</body>
</html>`;
}

function premierAwardCardsHtml(products) {
  return products.map((product, index) => {
    const startingPrice = premierAwardTier(product, 1).unitPrice;
    return `
      <button class="award-card${index === 0 ? " active" : ""}" type="button" data-sku="${escapeHtml(product.sku)}">
        <img src="${escapeHtml(product.thumbnail || product.image)}" alt="${escapeHtml(product.imageAlt || product.displayName || product.title)}" loading="lazy">
        <strong>${escapeHtml(product.displayName || product.title)}</strong>
        <span>${escapeHtml([product.productType, product.size].filter(Boolean).join(" - "))}</span>
        <em>Starts at $${startingPrice.toFixed(2)} each</em>
      </button>`;
  }).join("");
}

function premierAwardsPageHtml(catalogId = "baseball-softball", selectedSku = "") {
  const catalog = premierAwardCatalog(catalogId);
  if (["acrylic", "plaques", "baseball-softball", "soccer"].includes(catalogId)) {
    return awardShoppingPageHtml({
      catalog, appBaseUrl: APP_BASE_URL, pickupLabel: SPRING_VALLEY_PICKUP_LABEL,
      tierFor: premierAwardTier,
      seoTags: checkoutSeoTags({title: `${catalog.title} | Recognition Direct`, description: catalog.metaDescription, path: catalog.route, image: catalog.products[0]?.thumbnail}),
      cartScript: customCartClientScript(), selectedSku,
    });
  }
  const products = catalog.products;
  const first = products[0];
  const itemPlural = catalog.itemPlural || "trophies";
  const plateLabel = catalog.plateLabel || "Personalized plate text";
  const platePlaceholder = catalog.platePlaceholder || "Enter one trophy plate per line. Example:\nMVP - Jackson Smith\nCoach Award - Sarah Lee";
  const notesPlaceholder = catalog.notesPlaceholder || "Tell us anything else we should know about layout, deadline, team, or award wording.";
  const submitLabel = catalog.submitLabel || "Add trophies to checkout";
  const searchLabel = catalog.searchLabel || "Search trophies";
  const searchPlaceholder = catalog.searchPlaceholder || "Search by name, size, or SKU";
  const pageTitle = `${catalog.title} | Recognition Direct`;
  const pageDescription = catalog.metaDescription;
  const pageImage = first?.thumbnail || first?.image || "https://recognition-direct.com/assets/full-color-banner-eye.png";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(pageDescription)}">
  ${checkoutSeoTags({ title: pageTitle, description: pageDescription, path: catalog.route, image: pageImage })}
  <style>
    :root{--ink:#18212f;--muted:#5d6675;--line:#d9dee7;--accent:#c6262e;--blue:#3154b8}
    *{box-sizing:border-box}
    body{margin:0;background:#fff;color:var(--ink);font:16px/1.45 Arial,Helvetica,sans-serif}
    .wrap{width:min(1180px,calc(100% - 32px));margin:0 auto;padding:38px 0 54px}
    .eyebrow{margin:0 0 8px;color:var(--accent);font-size:12px;font-weight:900;letter-spacing:.08em;text-transform:uppercase}
    h1{margin:0;font-size:clamp(38px,5vw,62px);line-height:1;letter-spacing:0}
    .intro{max-width:760px;margin:14px 0 26px;color:var(--muted);font-size:18px}
    .award-steps{margin:-8px 0 24px;border:1px solid var(--line);border-left:4px solid var(--blue);border-radius:8px;background:#fff;padding:16px 18px}
    .award-steps h2{margin:0 0 12px;font-size:20px;line-height:1.2}
    .award-steps ol{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0;padding:0;list-style:none}
    .award-steps li{min-height:84px;border:1px solid #dfe6f1;border-radius:6px;background:#f8fafd;padding:12px}
    .award-steps strong{display:block;color:var(--ink);font-size:14px;line-height:1.25}
    .award-steps span{display:block;margin-top:5px;color:var(--muted);font-size:13px;line-height:1.35}
    .layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,.72fr);gap:28px;align-items:start}
    .panel{border:1px solid var(--line);border-radius:8px;background:#fff;padding:18px}
    .gallery{background:linear-gradient(135deg,#fff,#eef2f8)}
    .toolbar{display:flex;gap:12px;align-items:end;margin-bottom:14px}
    .toolbar label{display:block;margin:0 0 5px;font-size:12px;font-weight:900;color:#344055}
    .toolbar input{width:100%;min-height:40px;border:1px solid #b9c3d2;border-radius:4px;padding:9px;font:inherit}
    .toolbar>div{flex:1}
    .award-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;max-height:760px;overflow:auto;padding-right:4px}
    .award-card{display:grid;gap:8px;align-content:start;width:100%;min-height:245px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:12px;text-align:left;cursor:pointer}
    .award-card:hover,.award-card.active{border-color:var(--blue);box-shadow:0 0 0 1px var(--blue) inset}
    .award-card img{display:block;width:100%;height:130px;object-fit:contain;background:#f8fafc;border-radius:4px}
    .award-card strong{font-size:14px;line-height:1.2}
    .award-card span{color:var(--muted);font-size:12px}
    .award-card em{color:var(--accent);font-style:normal;font-size:13px;font-weight:900}
    .selected{display:grid;gap:14px}
    .preview{display:block;width:100%;height:360px;object-fit:contain;border:1px solid var(--line);border-radius:8px;background:#f8fafc}
    form{display:grid;gap:16px}
    .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
    .full{grid-column:1/-1}
    label{display:block;margin:0 0 6px;font-size:13px;font-weight:900;color:#344055}
    input,select,textarea{width:100%;min-height:44px;border:1px solid #b9c3d2;border-radius:4px;padding:10px;font:inherit;background:#fff}
    textarea{min-height:112px;resize:vertical}
    .note{margin:8px 0 0;color:var(--muted);font-size:13px}
    .description{color:var(--muted);font-size:14px}
    .tier-table{width:100%;border-collapse:collapse;font-size:13px}
    .tier-table th,.tier-table td{padding:7px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
    .tier-table th:first-child,.tier-table td:first-child{text-align:left}
    .tier-table thead th{background:#f1f5ff}
    .estimate{border-radius:8px;background:#18212f;color:#fff;padding:16px}
    .estimate small{display:block;color:#d7dde8;text-transform:uppercase;font-weight:900;letter-spacing:.05em}
    .estimate strong{display:block;margin:4px 0;font-size:34px;line-height:1}
    .estimate span{color:#d7dde8}
    button.submit{min-height:50px;border:0;border-radius:4px;background:var(--accent);color:#fff;font:inherit;font-weight:900;cursor:pointer}
    [hidden]{display:none!important}
    @media(max-width:980px){.layout{grid-template-columns:1fr}.award-steps ol{grid-template-columns:repeat(2,minmax(0,1fr))}.award-grid{grid-template-columns:repeat(2,minmax(0,1fr));max-height:none}.preview{height:280px}}
    @media(max-width:560px){.award-steps ol,.award-grid,.grid{grid-template-columns:1fr}.toolbar{display:block}.toolbar>div{margin-bottom:10px}}
  </style>
</head>
<body>
  <main class="wrap">
    <p class="eyebrow">Recognition Direct</p>
    <h1>${escapeHtml(catalog.title)}</h1>
    <p class="intro">${escapeHtml(catalog.intro)}</p>
    ${productTrustBlocksHtml("awards")}
    <section class="award-steps" aria-labelledby="award-steps-heading">
      <h2 id="award-steps-heading">How award ordering works</h2>
      <ol>
        <li>
          <strong>1. Choose an award</strong>
          <span>Select a style and quantity to see pricing.</span>
        </li>
        <li>
          <strong>2. Add personalization</strong>
          <span>Enter plate text, engraving notes, or names.</span>
        </li>
        <li>
          <strong>3. Upload files if needed</strong>
          <span>Attach a logo, artwork, or names file.</span>
        </li>
        <li>
          <strong>4. Review your proof</strong>
          <span>We send a layout proof before production.</span>
        </li>
      </ol>
    </section>

    <div class="layout">
      <section class="panel gallery" aria-label="${escapeHtml(catalog.galleryLabel)}">
        <div class="toolbar">
          <div>
            <label for="award_search">${escapeHtml(searchLabel)}</label>
            <input id="award_search" data-search placeholder="${escapeHtml(searchPlaceholder)}">
          </div>
        </div>
        <div class="award-grid" data-award-grid>${premierAwardCardsHtml(products)}</div>
      </section>

      <section class="selected" data-selected-panel>
        <img class="preview" data-preview src="${escapeHtml(first.image)}" alt="${escapeHtml(first.imageAlt || first.displayName || first.title)}">
        <div class="panel">
          <h2 data-selected-title>${escapeHtml(first.displayName || first.title)}</h2>
          <p class="description" data-selected-description>${escapeHtml(first.description)}</p>
          <table class="tier-table" aria-label="Quantity price breaks">
            <thead><tr><th>Qty</th><th>Each</th></tr></thead>
            <tbody data-price-table></tbody>
          </table>
        </div>
        <form action="${APP_BASE_URL}/api/premier-award-checkout" method="post" enctype="multipart/form-data" data-award-form>
          <input type="hidden" name="catalog" value="${escapeHtml(catalog.id)}">
          <input type="hidden" name="sku" value="${escapeHtml(first.sku)}">
          <div class="panel grid">
            <div>
              <label for="order_quantity">Quantity</label>
              <input id="order_quantity" name="order_quantity" type="number" min="1" step="1" value="1" required>
            </div>
            <div>
              <label for="delivery_method">Delivery</label>
              <select id="delivery_method" name="delivery_method">
                <option value="ship">Ship</option>
                <option value="pickup-spring-valley">${SPRING_VALLEY_PICKUP_LABEL}</option>
              </select>
            </div>
            <div class="full">
              <label for="plate_text">${escapeHtml(plateLabel)}</label>
              <textarea id="plate_text" name="plate_text" placeholder="${escapeHtml(platePlaceholder)}"></textarea>
              <p class="note">You can also upload a names/text file below. We will send a proof before production.</p>
            </div>
            <div>
              <label for="names_file">Names / plate text file</label>
              <input id="names_file" name="names_file" type="file" accept=".txt,.csv,text/plain,text/csv">
            </div>
            <div>
              <label for="artwork">Logo / artwork upload</label>
              <input id="artwork" name="artwork" type="file" accept=".pdf,.ai,.eps,.psd,.jpg,.jpeg,.png">
            </div>
          </div>

          <div class="panel grid">
            <div>
              <label for="name">Name</label>
              <input id="name" name="name" required>
            </div>
            <div>
              <label for="company">Company / Team</label>
              <input id="company" name="company">
            </div>
            <div>
              <label for="email">Email</label>
              <input id="email" name="email" type="email" required>
            </div>
            <div>
              <label for="phone">Phone</label>
              <input id="phone" name="phone" type="tel">
            </div>
            <div>
              <label for="need_by">Need-by date</label>
              <input id="need_by" name="need_by" type="date">
            </div>
            <div class="full">
              <label for="notes">Notes</label>
              <textarea id="notes" name="notes" placeholder="${escapeHtml(notesPlaceholder)}"></textarea>
            </div>
          </div>

          <div class="estimate">
            <small data-price-label>Checking price...</small>
            <strong data-price-total>$0.00</strong>
            <span data-price-message>You will receive a proof before production.</span>
          </div>
          <button class="submit" type="submit">${escapeHtml(submitLabel)}</button>
        </form>
      </section>
    </div>
  </main>
  <script>
    const products = ${JSON.stringify(products)};
    const form = document.querySelector('[data-award-form]');
    const cards = [...document.querySelectorAll('[data-sku]')];
    const preview = document.querySelector('[data-preview]');
    const selectedTitle = document.querySelector('[data-selected-title]');
    const selectedDescription = document.querySelector('[data-selected-description]');
    const priceTable = document.querySelector('[data-price-table]');
    const priceLabel = document.querySelector('[data-price-label]');
    const priceTotal = document.querySelector('[data-price-total]');
    const priceMessage = document.querySelector('[data-price-message]');
    const search = document.querySelector('[data-search]');
    const selectedPanel = document.querySelector('[data-selected-panel]');
    let selectedProduct = products[0];

    function money(value) {
      return '$' + Number(value).toFixed(2);
    }

    function tierFor(product, quantity) {
      const caseQuantity = Math.max(1, Number(product.caseQuantity || 1));
      const prices = product.prices || {};
      const tiers = [
        { minimumQuantity: caseQuantity * 40, unitPrice: prices.fortyCases, label: '40 case price' },
        { minimumQuantity: caseQuantity * 20, unitPrice: prices.twentyCases, label: '20 case price' },
        { minimumQuantity: caseQuantity * 10, unitPrice: prices.tenCases, label: '10 case price' },
        { minimumQuantity: caseQuantity * 5, unitPrice: prices.fiveCases, label: '5 case price' },
        { minimumQuantity: caseQuantity, unitPrice: prices.oneCase, label: 'case price' },
        { minimumQuantity: 1, unitPrice: prices.lessThanCase, label: 'less than case price' },
      ];
      return tiers.find((tier) => quantity >= tier.minimumQuantity && Number.isFinite(tier.unitPrice)) || tiers[tiers.length - 1];
    }

    function renderTiers(product) {
      const caseQuantity = Math.max(1, Number(product.caseQuantity || 1));
      const tiers = [
        { label: '1-' + Math.max(1, caseQuantity - 1), unitPrice: product.prices.lessThanCase },
        { label: caseQuantity + '+', unitPrice: product.prices.oneCase },
        { label: (caseQuantity * 5) + '+', unitPrice: product.prices.fiveCases },
        { label: (caseQuantity * 10) + '+', unitPrice: product.prices.tenCases },
        { label: (caseQuantity * 20) + '+', unitPrice: product.prices.twentyCases },
        { label: (caseQuantity * 40) + '+', unitPrice: product.prices.fortyCases },
      ].filter((tier) => Number.isFinite(tier.unitPrice));
      const uniquePrices = [...new Set(tiers.map((tier) => Number(tier.unitPrice).toFixed(2)))];
      if (uniquePrices.length === 1) {
        priceTable.innerHTML = '<tr><td>1+</td><td>' + money(tiers[0].unitPrice) + '</td></tr>';
        return;
      }
      priceTable.innerHTML = tiers.map((tier) => '<tr><td>' + tier.label + '</td><td>' + money(tier.unitPrice) + '</td></tr>').join('');
    }

    function updatePrice() {
      const quantity = Math.max(1, Number.parseInt(form.elements.order_quantity.value || '1', 10));
      const tier = tierFor(selectedProduct, quantity);
      const total = Number(tier.unitPrice) * quantity;
      priceLabel.textContent = money(tier.unitPrice) + ' each - ' + tier.label;
      priceTotal.textContent = money(total);
      priceMessage.textContent = 'Estimated total for ' + quantity + ' ${escapeHtml(itemPlural)}. Proof required before production.';
      sendHeight();
    }

    function scrollToSelectedPanel() {
      if (!selectedPanel || !window.matchMedia('(max-width: 980px)').matches) return;
      window.setTimeout(() => {
        window.parent?.postMessage({
          type: 'rd-awards-select',
          offsetTop: selectedPanel.offsetTop
        }, '*');
        selectedPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const heading = selectedPanel.querySelector('h2');
        if (heading) {
          heading.setAttribute('tabindex', '-1');
          window.setTimeout(() => heading.focus({ preventScroll: true }), 220);
        }
      }, 60);
    }

    function selectProduct(sku, shouldScroll = false) {
      selectedProduct = products.find((product) => product.sku === sku) || products[0];
      form.elements.sku.value = selectedProduct.sku;
      preview.src = selectedProduct.image;
      preview.alt = selectedProduct.imageAlt || selectedProduct.displayName || selectedProduct.title;
      selectedTitle.textContent = selectedProduct.displayName || selectedProduct.title;
      selectedDescription.textContent = selectedProduct.description;
      renderTiers(selectedProduct);
      cards.forEach((card) => card.classList.toggle('active', card.dataset.sku === selectedProduct.sku));
      updatePrice();
      if (shouldScroll) scrollToSelectedPanel();
    }

    function filterProducts() {
      const term = search.value.trim().toLowerCase();
      cards.forEach((card) => {
        const product = products.find((entry) => entry.sku === card.dataset.sku);
        const haystack = [product.sku, product.title, product.displayName, product.size, product.optionValue, product.productType].join(' ').toLowerCase();
        card.hidden = term && !haystack.includes(term);
      });
      sendHeight();
    }

    function sendHeight() {
      window.parent?.postMessage({ type: 'rd-awards-height', height: document.documentElement.scrollHeight }, '*');
    }

    cards.forEach((card) => card.addEventListener('click', () => selectProduct(card.dataset.sku, true)));
    form.elements.order_quantity.addEventListener('input', updatePrice);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submitButton = form.querySelector('button[type="submit"]');
      const originalText = submitButton.textContent;
      submitButton.disabled = true;
      submitButton.textContent = 'Creating checkout...';
      try {
        const response = await fetch(form.action, {
          method: 'POST',
          body: new FormData(form),
          headers: {
            'Accept': 'application/json',
            'X-Requested-With': 'fetch'
          }
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.checkoutUrl) {
          throw new Error(result.error || 'Unable to create checkout.');
        }
        window.top.location.href = result.checkoutUrl;
      } catch (error) {
        alert(error.message || 'Unable to create checkout. Please try again.');
        submitButton.disabled = false;
        submitButton.textContent = originalText;
      }
    });
    search.addEventListener('input', filterProducts);
    window.addEventListener('load', sendHeight);
    window.addEventListener('resize', sendHeight);
    selectProduct(products[0].sku);
  </script>
  ${customCartClientScript()}
</body>
</html>`;
}

function polarCamelCardsHtml(products, activeHandle = "") {
  return products.map((product, index) => {
    const category = POLAR_CAMEL_CATEGORY_BY_ID.get(product.categoryId) || polarCamelCategoryForProduct(product);
    const firstPricedVariant = (product.variants || []).find((variant) => {
      try {
        return Number.isFinite(polarCamelTier(variant, 1).unitPrice);
      } catch {
        return false;
      }
    }) || product.variants?.[0];
    const preferred = polarCamelDefaultVariant(product, index);
    const defaultVariant = preferred?.designLabel ? preferred : product.variants.find(v=>v.designLabel) || preferred;
    const cardImage = defaultVariant?.thumbnail || defaultVariant?.image || product.thumbnail || product.image;
    const startingPrice = firstPricedVariant ? polarCamelTier(firstPricedVariant, 1).unitPrice : 0;
    const variantCount = (product.variants || []).length;
    const optionLabel = variantCount > 1 ? `${variantCount} colors/options` : "1 option";
    const visibleOptions = (product.variants || [])
      .slice(0, 6)
      .map((variant) => `<b>${escapeHtml(variant.optionValue || variant.sku)}</b>`)
      .join("");
    const moreOptions = variantCount > 6 ? `<b>+${variantCount - 6} more</b>` : "";
    const card = `
      <button class="product-card${product.handle === activeHandle ? " active" : ""}" type="button" data-handle="${escapeHtml(product.handle)}" data-category="${escapeHtml(category.id)}">
        <img src="${escapeHtml(cardImage)}" alt="${escapeHtml(defaultVariant?.title || product.title)}" loading="lazy">
        <strong>${escapeHtml(product.title)}</strong>
        <span>${escapeHtml(category.title)} - ${escapeHtml(optionLabel)}</span>
        <span class="option-preview">${visibleOptions}${moreOptions}</span>
        <em>${defaultVariant?.designLabel ? escapeHtml(defaultVariant.designLabel) + " · $" + polarCamelTier(defaultVariant,1).unitPrice.toFixed(2) + " for one" : defaultVariant?.designerUrl && (Object.hasOwn(ring20,defaultVariant.sku) || Object.hasOwn(bottleSizes,defaultVariant.sku)) ? escapeHtml(defaultVariant.optionValue) + " · $" + polarCamelTier(defaultVariant,1).unitPrice.toFixed(2) + " for one" : "Starts at $" + startingPrice.toFixed(2) + " each"}</em>
      </button>`;
    const designUrl = defaultVariant?.designerUrl || defaultVariant?.designer30Url;
    if (!designUrl) return card;
    const choices = product.variants.filter(v => v.designerUrl || v.designer30Url).length;
    const each = polarCamelTier(defaultVariant, 1).unitPrice.toFixed(2);
    return `<div class="ringneck-choice">${card}
      <a class="ringneck-design" href="${escapeHtml(designUrl)}" target="_top" rel="noopener"
         aria-label="Design Online · ${escapeHtml(product.title)} · $${each} for one">Design Online<small>${defaultVariant.designLabel ? (choices === 1 ? escapeHtml(defaultVariant.designLabel) : choices + " options") : Object.hasOwn(ring20,defaultVariant.sku) || Object.hasOwn(bottleSizes,defaultVariant.sku) ? choices + " coated colors" : choices + " colors · $" + each + " for one"}</small></a>
    </div>`;
  }).join("");
}

function polarCamelCategoryCardsHtml(activeCategoryId = "") {
  const counts = new Map(POLAR_CAMEL_CATEGORIES.map((category) => [category.id, 0]));
  for (const product of polarCamelProducts) {
    counts.set(product.categoryId, (counts.get(product.categoryId) || 0) + 1);
  }
  const allCount = polarCamelProducts.length;
  const cards = [
    {
      id: "",
      title: "All Polar Camel",
      description: "Browse all tumblers, bottles, mugs, bowls, barware, gifts, and accessories.",
      count: allCount,
      href: "/polar-camel",
    },
    ...POLAR_CAMEL_CATEGORIES.map((category) => ({
      ...category,
      count: counts.get(category.id) || 0,
      href: `/polar-camel/${category.id}`,
    })),
  ];

  return `<nav class="category-cards" aria-label="Shop Polar Camel categories">${cards.map((category) => `
      <a class="category-card${category.id === activeCategoryId ? " active" : ""}" href="${escapeHtml(category.href)}">
        <strong>${escapeHtml(category.title)}</strong>
        <span>${escapeHtml(category.description)}</span>
        <em>${category.count} ${category.count === 1 ? "style" : "styles"}</em>
      </a>`).join("")}
    </nav>`;
}

function polarCamelDefaultVariant(product, index = 0) {
  const variants = product?.variants || [];
  if (!variants.length) return undefined;

  const colorfulVariants = variants.filter((variant) => {
    const option = [variant.optionValue, variant.title, variant.sku].join(" ").toLowerCase();
    return !/(stainless|silver)/.test(option);
  });
  const pool = colorfulVariants.length ? colorfulVariants : variants;
  const key = `${product.handle || product.title || ""}-${index}`;
  let hash = 0;
  for (const char of key) {
    hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0;
  }
  return pool[Math.abs(hash) % pool.length];
}

function polarCamelPageHtml(categorySlug = "") {
  const products = polarCamelProducts.map((product) => {
    const labeled = ringneck30CatalogLabel(product);
    if (labeled === product) return familyCatalog(waterCatalog(catalogBottleDesigner(ring20Catalog(product))));
    return { ...labeled, variants: labeled.variants.map((variant) => coatedRingneck30(variant.sku)
      ? { ...variant, designer30Url: "https://recognition-direct.com/pages/polar-camel?view=rd-30-colors&sku=" + variant.sku + "#rd-design-" + variant.sku }
      : variant) };
  });
  const activeCategory = POLAR_CAMEL_CATEGORY_BY_ID.get(String(categorySlug || "").toLowerCase()) || null;
  const activeCategoryId = activeCategory?.id || "";
  const visibleProducts = activeCategoryId ? products.filter((product) => product.categoryId === activeCategoryId) : products;
  const first = visibleProducts[0] || products[0];
  const firstVariant = polarCamelDefaultVariant(first, 0);
  const pageTitle = activeCategory
    ? `Polar Camel ${activeCategory.title} | Recognition Direct`
    : "Polar Camel Tumblers, Bottles & Gifts | Recognition Direct";
  const pageDescription = activeCategory
    ? activeCategory.pageIntro
    : "Choose personalized Polar Camel tumblers, water bottles, mugs, bowls, barware, gifts, and accessories with proof before production.";
  const heading = activeCategory ? `Polar Camel ${activeCategory.title}` : "Polar Camel Tumblers, Bottles & Gifts";
  const pagePath = activeCategory ? `/polar-camel/${activeCategory.id}` : "/polar-camel";
  const pageImage = firstVariant?.thumbnail || firstVariant?.image || first?.thumbnail || first?.image || "https://recognition-direct.com/assets/full-color-banner-eye.png";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(pageDescription)}">
  ${checkoutSeoTags({ title: pageTitle, description: pageDescription, path: pagePath, image: pageImage })}
  <style>
    :root{--ink:#18212f;--muted:#5d6675;--line:#d9dee7;--accent:#c6262e;--blue:#3154b8;--soft:#f5f7fb}
    *{box-sizing:border-box}
    body{margin:0;background:#fff;color:var(--ink);font:16px/1.45 Arial,Helvetica,sans-serif}
    .wrap{width:min(1180px,calc(100% - 32px));margin:0 auto;padding:38px 0 54px}
    .eyebrow{margin:0 0 8px;color:var(--accent);font-size:12px;font-weight:900;letter-spacing:.08em;text-transform:uppercase}
    h1{margin:0;font-size:clamp(36px,5vw,62px);line-height:1;letter-spacing:0}
    h2{margin:0 0 8px;font-size:24px;line-height:1.15}
    .intro{max-width:800px;margin:14px 0 26px;color:var(--muted);font-size:18px}
    .category-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:22px 0 28px}
    .category-card{display:grid;gap:6px;min-height:148px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:14px 16px;color:var(--ink);text-decoration:none}
    .category-card:hover,.category-card.active{border-color:var(--blue);box-shadow:0 0 0 1px var(--blue) inset}
    .category-card strong{font-size:16px;line-height:1.2}
    .category-card span{color:var(--muted);font-size:13px;line-height:1.35}
    .category-card em{align-self:end;color:var(--accent);font-size:12px;font-style:normal;font-weight:900}
    .layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,.72fr);gap:28px;align-items:start}
    .panel{border:1px solid var(--line);border-radius:8px;background:#fff;padding:18px}
    .gallery{background:linear-gradient(135deg,#fff,#eef2f8)}
    .toolbar{display:grid;grid-template-columns:1fr 220px;gap:12px;align-items:end;margin-bottom:14px}
    .toolbar label,label{display:block;margin:0 0 6px;font-size:13px;font-weight:900;color:#344055}
    input,select,textarea{width:100%;min-height:44px;border:1px solid #b9c3d2;border-radius:4px;padding:10px;font:inherit;background:#fff}
    textarea{min-height:112px;resize:vertical}
    .product-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;max-height:760px;overflow:auto;padding-right:4px}
    .product-card{display:grid;gap:8px;align-content:start;width:100%;min-height:242px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:12px;text-align:left;cursor:pointer}
    .ringneck-choice{display:flex;flex-direction:column;gap:6px;min-width:0}
    .ringneck-choice .product-card{flex:1}
    .ringneck-design{display:flex;align-items:center;justify-content:center;text-align:center;min-height:46px;border-radius:6px;padding:10px 8px;background:var(--blue);color:#fff;font-size:15px;font-weight:700;text-decoration:none}
    [data-ringneck-design]{margin-top:14px}
    .ringneck-choice .ringneck-design{flex-direction:column;gap:2px}
    .ringneck-design small{font-size:12px;line-height:1.3;font-weight:500}
    .ringneck-design:hover{background:#203f94}
    .ringneck-design:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
    .product-card:hover,.product-card.active{border-color:var(--blue);box-shadow:0 0 0 1px var(--blue) inset}
    .product-card img{display:block;width:100%;height:128px;object-fit:contain;background:#f8fafc;border-radius:4px}
    .product-card strong{font-size:14px;line-height:1.2}
    .product-card span{color:var(--muted);font-size:12px}
    .product-card em{color:var(--accent);font-style:normal;font-size:13px;font-weight:900}
    .option-preview{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}
    .option-preview b{display:inline-flex;align-items:center;min-height:22px;border:1px solid var(--line);border-radius:999px;background:#f8fafc;padding:2px 7px;color:#344055;font-size:11px;line-height:1.1}
    .selected{display:grid;gap:14px}
    .preview{display:block;width:100%;height:340px;object-fit:contain;border:1px solid var(--line);border-radius:8px;background:#f8fafc}
    form{display:grid;gap:16px}
    .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
    .full{grid-column:1/-1}
    .variant-picks{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
    .variant-pick{display:inline-flex;align-items:center;gap:7px;width:auto;min-height:34px;border:1px solid var(--line);border-radius:999px;background:#fff;padding:6px 10px;color:var(--ink);font:inherit;font-size:13px;cursor:pointer}
    .variant-pick:hover,.variant-pick.active{border-color:var(--blue);box-shadow:0 0 0 1px var(--blue) inset}
    .swatch{display:inline-block;width:16px;height:16px;border:1px solid #9aa4b2;border-radius:50%;background:#f8fafc;flex:0 0 auto}
    .description{color:var(--muted);font-size:14px}
    .tier-table{width:100%;border-collapse:collapse;font-size:13px}
    .tier-table th,.tier-table td{padding:7px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
    .tier-table th:first-child,.tier-table td:first-child{text-align:left}
    .tier-table thead th{background:#f1f5ff}
    .note{margin:8px 0 0;color:var(--muted);font-size:13px}
    .estimate{border-radius:8px;background:#18212f;color:#fff;padding:16px}
    .estimate small{display:block;color:#d7dde8;text-transform:uppercase;font-weight:900;letter-spacing:.05em}
    .estimate strong{display:block;margin:4px 0;font-size:34px;line-height:1}
    .estimate span{color:#d7dde8}
    button.submit{min-height:50px;border:0;border-radius:4px;background:var(--accent);color:#fff;font:inherit;font-weight:900;cursor:pointer}
    [hidden]{display:none!important}
    @media(max-width:980px){.layout{grid-template-columns:1fr}.category-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.product-grid{grid-template-columns:repeat(2,minmax(0,1fr));max-height:none}.preview{height:280px}}
    @media(max-width:560px){.toolbar,.category-cards,.product-grid,.grid{grid-template-columns:1fr}.category-card{min-height:0}}
  </style>
</head>
<body>
  <main class="wrap">
    <p class="eyebrow">Recognition Direct</p>
    <h1>${escapeHtml(heading)}</h1>
    <p class="intro">${escapeHtml(pageDescription)}</p>
    ${productTrustBlocksHtml("polar-camel")}
    ${polarCamelCategoryCardsHtml(activeCategoryId)}

    <div class="layout">
      <section class="panel gallery" aria-label="Polar Camel products">
        <div class="toolbar">
          <div>
            <label for="polar_search">Search Polar Camel</label>
            <input id="polar_search" data-search placeholder="Search by item, color, SKU, or type">
          </div>
          <div>
            <label for="polar_type">Category</label>
            <select id="polar_type" data-type-filter>
              <option value=""${activeCategoryId ? "" : " selected"}>All Polar Camel</option>
              ${POLAR_CAMEL_CATEGORIES.map((category) => `<option value="${escapeHtml(category.id)}"${category.id === activeCategoryId ? " selected" : ""}>${escapeHtml(category.title)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="product-grid" data-product-grid>${polarCamelCardsHtml(products, first?.handle)}</div>
      </section>

      <section class="selected">
        <img class="preview" data-preview src="${escapeHtml(firstVariant?.image || first?.image || "")}" alt="${escapeHtml(first?.title || "Polar Camel")}">
        <div class="panel">
          <h2 data-selected-title>${escapeHtml(first?.title || "Polar Camel")}</h2>
          <p class="description" data-selected-description>${escapeHtml(first?.description || "")}</p>
          <table class="tier-table" aria-label="Quantity price breaks">
            <thead><tr><th>Qty</th><th>Each</th></tr></thead>
            <tbody data-price-table></tbody>
          </table>
        </div>
        <form action="${APP_BASE_URL}/api/polar-camel-checkout" method="post" enctype="multipart/form-data" data-polar-form>
          <input type="hidden" name="sku" value="${escapeHtml(firstVariant?.sku || "")}">
          <div class="panel grid">
            <div class="full">
              <label for="variant_select" data-variant-label>${escapeHtml(first?.optionName || "Option")}</label>
              <select id="variant_select" data-variant-select></select>
              <div class="variant-picks" data-variant-picks aria-label="Available colors and options"></div>
              <div data-ringneck-design hidden>
                <a class="ringneck-design" target="_top" rel="noopener">Design Online</a>
                <p class="note">Your color and lid carry over. Add artwork and order details in the designer, or use the form below.</p>
              </div>
            </div>
            <div>
              <label for="order_quantity">Quantity</label>
              <input id="order_quantity" name="order_quantity" type="number" min="1" step="1" value="1" required>
            </div>
            <div>
              <label for="delivery_method">Delivery</label>
              <select id="delivery_method" name="delivery_method">
                <option value="ship">Ship</option>
                <option value="pickup-spring-valley">${SPRING_VALLEY_PICKUP_LABEL}</option>
              </select>
            </div>
            <div class="full">
              <label for="personalization_text">Personalization details</label>
              <textarea id="personalization_text" name="personalization_text" placeholder="Enter names, initials, logo placement, engraving notes, or one item per line."></textarea>
              <p class="note">Upload a logo or text file below if that is easier. We will send a proof before production.</p>
            </div>
            <div>
              <label for="personalization_file">Names / text file</label>
              <input id="personalization_file" name="personalization_file" type="file" accept=".txt,.csv,text/plain,text/csv">
            </div>
            <div>
              <label for="artwork">Logo / artwork upload</label>
              <input id="artwork" name="artwork" type="file" accept=".pdf,.ai,.eps,.psd,.jpg,.jpeg,.png">
            </div>
          </div>

          <div class="panel grid">
            <div>
              <label for="name">Name</label>
              <input id="name" name="name" required>
            </div>
            <div>
              <label for="company">Company / Team</label>
              <input id="company" name="company">
            </div>
            <div>
              <label for="email">Email</label>
              <input id="email" name="email" type="email" required>
            </div>
            <div>
              <label for="phone">Phone</label>
              <input id="phone" name="phone" type="tel">
            </div>
            <div>
              <label for="need_by">Need-by date</label>
              <input id="need_by" name="need_by" type="date">
            </div>
            <div class="full">
              <label for="notes">Notes</label>
              <textarea id="notes" name="notes" placeholder="Tell us anything else we should know about layout, deadline, or personalization."></textarea>
            </div>
          </div>

          <div class="estimate">
            <small data-price-label>Checking price...</small>
            <strong data-price-total>$0.00</strong>
            <span data-price-message>You will receive a proof before production.</span>
          </div>
          <button class="submit" type="submit">Add Polar Camel item to checkout</button>
        </form>
      </section>
    </div>
  </main>
  <script>
    const products = ${JSON.stringify(products)};
    const initialHandle = ${JSON.stringify(first?.handle || "")};
    const form = document.querySelector('[data-polar-form]');
    const cards = [...document.querySelectorAll('[data-handle]')];
    const preview = document.querySelector('[data-preview]');
    const selectedTitle = document.querySelector('[data-selected-title]');
    const selectedDescription = document.querySelector('[data-selected-description]');
    const variantSelect = document.querySelector('[data-variant-select]');
    const variantLabel = document.querySelector('[data-variant-label]');
    const variantPicks = document.querySelector('[data-variant-picks]');
    const priceTable = document.querySelector('[data-price-table]');
    const priceLabel = document.querySelector('[data-price-label]');
    const priceTotal = document.querySelector('[data-price-total]');
    const priceMessage = document.querySelector('[data-price-message]');
    const search = document.querySelector('[data-search]');
    const typeFilter = document.querySelector('[data-type-filter]');
    const selectedPanel = document.querySelector('.selected');
    const designPanel = document.querySelector('[data-ringneck-design]');
    const designLink = designPanel.querySelector('a');
    const designCards = [...document.querySelectorAll('.ringneck-choice')].map(group => {
      const link = group.querySelector('a');
      const image = group.querySelector('img');
      const label = group.querySelector("em");
      return { link, image, label, initialLabel:label.textContent, src: image.src, alt: image.alt, handle: group.querySelector('[data-handle]').dataset.handle, original: link.href };
    });
    function updateDesigner() {
      const url = selectedVariant.designerUrl || selectedVariant.designer30Url;
      designPanel.hidden = !url;
      if (url) {
        designLink.href = url;
        designLink.textContent = 'Design Online · ' + (selectedVariant.designLabel || selectedVariant.optionValue);
      } else {
        designLink.removeAttribute('href');
      }
      for (const card of designCards) {
        const active = card.handle === selectedProduct.handle;
        const match = exactSearch?.product.handle === card.handle ? exactSearch : null;
        const product = match?.product || (active ? selectedProduct : null);
        const variant = match?.variant || (active ? selectedVariant : null);
        const target = variant?.designerUrl || variant?.designer30Url;
        const src = variant?.thumbnail || variant?.image || card.src;
        if (card.image.getAttribute('src') !== src) card.image.src = src;
        card.image.alt = variant ? (variant.designName || product.title) + ' · ' + (variant.designLabel || variant.optionValue) : card.alt;
        const ring = card.original.includes('view=rd-20-colors&');
        if (card.original.includes('view=rd-pc-design&')) {
          card.label.textContent = variant && target ? variant.designLabel + ' · ' + money(tierFor(variant, 1).unitPrice) + ' for one' : card.initialLabel;
        } else if (ring) {
          const price = variant ? money(tierFor(variant, 1).unitPrice) : '';
          card.label.textContent = variant ? variant.optionValue + ' · ' + price + ' for one' : card.initialLabel;
        }
        if (!card.originalAria) card.originalAria = card.link.getAttribute('aria-label');
        card.link.hidden = !!variant && !target;
        if (card.link.hidden) {
          card.link.removeAttribute('href');
          continue;
        }
        card.link.href = target || card.original;
        card.link.setAttribute('aria-label',variant
          ? 'Design Online · ' + product.title + ' · ' + (variant.designLabel || variant.optionValue) + ' · ' + money(tierFor(variant,1).unitPrice) + ' for one'
          : card.originalAria);
      }
    }
    let exactSearch = null;
    function formHasDetails() {
      return [...form.querySelectorAll('input:not([type=hidden]), textarea, select[name=delivery_method]')]
        .some(field => field.tagName === 'SELECT' ? field.selectedIndex > 0 : field.value !== field.defaultValue);
    }
    let selectedProduct = products.find((product) => product.handle === initialHandle) || products[0];
    let selectedVariant = defaultVariantForProduct(selectedProduct, 0);

    function money(value) { return '$' + Number(value || 0).toFixed(2); }
    function defaultVariantForProduct(product, index = 0) {
      const variants = product?.variants || [];
      if (!variants.length) return undefined;

      const colorfulVariants = variants.filter((variant) => {
        const option = [variant.optionValue, variant.title, variant.sku].join(' ').toLowerCase();
        return !/(stainless|silver)/.test(option);
      });
      const pool = colorfulVariants.length ? colorfulVariants : variants;
      const key = String(product.handle || product.title || '') + '-' + index;
      let hash = 0;
      for (const char of key) {
        hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0;
      }
      return pool[Math.abs(hash) % pool.length];
    }
    function swatchStyle(value) {
      const name = String(value || '').toLowerCase();
      const colors = [
        ['stainless', 'linear-gradient(135deg,#f9fafb,#9ca3af 48%,#f3f4f6)'],
        ['black', '#111827'],
        ['white', '#ffffff'],
        ['red', '#cf2430'],
        ['royal blue', '#2457c5'],
        ['navy', '#102a56'],
        ['blue', '#3154b8'],
        ['pink', '#f472b6'],
        ['teal', '#0f9f9a'],
        ['light blue', '#8fd3ff'],
        ['light purple', '#c4a7e7'],
        ['purple', '#7c3aed'],
        ['dark gray', '#4b5563'],
        ['gray', '#6b7280'],
        ['orange', '#f97316'],
        ['maroon', '#7f1d1d'],
        ['green', '#15803d'],
        ['yellow', '#facc15'],
        ['coral', '#fb7185'],
        ['olive', '#6b7d2a'],
      ];
      const match = colors.find(([label]) => name.includes(label));
      return 'background:' + (match ? match[1] : '#f8fafc');
    }
    function tierFor(variant, quantity) {
      const caseQuantity = Math.max(1, Number(variant.caseQuantity || 1));
      const prices = variant.prices || {};
      const tiers = [
        { minimumQuantity: caseQuantity * 40, unitPrice: prices.fortyCases, label: '40 case price' },
        { minimumQuantity: caseQuantity * 20, unitPrice: prices.twentyCases, label: '20 case price' },
        { minimumQuantity: caseQuantity * 10, unitPrice: prices.tenCases, label: '10 case price' },
        { minimumQuantity: caseQuantity * 5, unitPrice: prices.fiveCases, label: '5 case price' },
        { minimumQuantity: caseQuantity, unitPrice: prices.oneCase, label: 'case price' },
        { minimumQuantity: 1, unitPrice: prices.lessThanCase, label: 'less than case price' },
      ];
      return tiers.find((tier) => quantity >= tier.minimumQuantity && Number.isFinite(tier.unitPrice)) || tiers.find((tier) => Number.isFinite(tier.unitPrice));
    }
    function renderTiers(variant) {
      const caseQuantity = Math.max(1, Number(variant.caseQuantity || 1));
      const rows = [
        { label: '1-' + Math.max(1, caseQuantity - 1), unitPrice: variant.prices.lessThanCase },
        { label: caseQuantity + '+', unitPrice: variant.prices.oneCase },
        { label: (caseQuantity * 5) + '+', unitPrice: variant.prices.fiveCases },
        { label: (caseQuantity * 10) + '+', unitPrice: variant.prices.tenCases },
        { label: (caseQuantity * 20) + '+', unitPrice: variant.prices.twentyCases },
        { label: (caseQuantity * 40) + '+', unitPrice: variant.prices.fortyCases },
      ].filter((tier) => Number.isFinite(tier.unitPrice));
      priceTable.innerHTML = rows.map((tier) => '<tr><td>' + tier.label + '</td><td>' + money(tier.unitPrice) + '</td></tr>').join('');
    }
    function updatePrice() {
      const quantity = Math.max(1, Number.parseInt(form.elements.order_quantity.value || '1', 10));
      const tier = tierFor(selectedVariant, quantity);
      const unitPrice = Number(tier?.unitPrice || 0);
      priceLabel.textContent = money(unitPrice) + ' each - ' + (tier?.label || 'price');
      priceTotal.textContent = money(unitPrice * quantity);
      priceMessage.textContent = 'Estimated total for ' + quantity + ' item' + (quantity === 1 ? '' : 's') + '. Proof required before production.';
      sendHeight();
    }
    function selectVariant(sku) {
      if (exactSearch?.product.handle === selectedProduct.handle) exactSearch = null;
      selectedVariant = selectedProduct.variants.find((variant) => variant.sku === sku) || selectedProduct.variants[0];
      form.elements.sku.value = selectedVariant.sku;
      variantSelect.value = selectedVariant.sku;
      variantPicks.querySelectorAll('[data-sku]').forEach((button) => button.classList.toggle('active', button.dataset.sku === selectedVariant.sku));
      preview.src = selectedVariant.image || selectedProduct.image;
      selectedTitle.textContent = selectedVariant.designName || selectedProduct.title;
      preview.alt = selectedVariant.designName ? selectedVariant.designName + ' · ' + selectedVariant.designLabel : selectedVariant.title || selectedProduct.title;
      updateDesigner();
      selectedDescription.textContent = selectedVariant.description || selectedProduct.description || '';
      renderTiers(selectedVariant);
      updatePrice();
    }
    function scrollToSelectedPanel() {
      if (!selectedPanel || !window.matchMedia('(max-width: 980px)').matches) return;
      window.setTimeout(() => {
        window.parent?.postMessage({
          type: 'rd-polar-camel-select',
          offsetTop: selectedPanel.offsetTop
        }, '*');
        selectedPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const heading = selectedPanel.querySelector('h2');
        if (heading) {
          heading.setAttribute('tabindex', '-1');
          window.setTimeout(() => heading.focus({ preventScroll: true }), 220);
        }
      }, 60);
    }
    function selectProduct(handle, shouldScroll = false) {
      const productIndex = Math.max(0, products.findIndex((product) => product.handle === handle));
      selectedProduct = products[productIndex] || products[0];
      selectedVariant = exactSearch?.product === selectedProduct
        ? exactSearch.variant : defaultVariantForProduct(selectedProduct, productIndex);
      selectedTitle.textContent = selectedProduct.title;
      variantLabel.textContent = selectedProduct.optionName || 'Option';
      variantSelect.innerHTML = selectedProduct.variants.map((variant) => '<option value="' + variant.sku + '">' + (variant.designLabel || variant.optionValue) + ' - ' + variant.sku + '</option>').join('');
      variantPicks.innerHTML = selectedProduct.variants.map((variant) => '<button class="variant-pick" type="button" data-sku="' + variant.sku + '"><span class="swatch" style="' + swatchStyle(variant.optionValue) + '"></span>' + (variant.designLabel || variant.optionValue) + '</button>').join('');
      variantPicks.querySelectorAll('[data-sku]').forEach((button) => button.addEventListener('click', () => selectVariant(button.dataset.sku)));
      cards.forEach((card) => card.classList.toggle('active', card.dataset.handle === selectedProduct.handle));
      selectVariant(selectedVariant.sku);
      if (shouldScroll) scrollToSelectedPanel();
    }
    function filterProducts() {
      const term = search.value.trim().toLowerCase();
      const selectedCategory = typeFilter.value;
      exactSearch = null;
      for (const card of designCards) {
        const product = products.find(p => p.handle === card.handle);
        if (!term || !product || (selectedCategory && product.categoryId !== selectedCategory)) continue;
        const variant = product.variants.find(v => v.sku.toLowerCase() === term);
        if (variant) {
          exactSearch = {product,variant};
          // A shopper typing into Search must never move existing art or personalization.
          if (!formHasDetails()) selectProduct(product.handle);
          break;
        }
      }
      updateDesigner();
      cards.forEach((card) => {
        const product = products.find((entry) => entry.handle === card.dataset.handle);
        const variants = (product.variants || []).map((variant) => [variant.sku, variant.optionValue, variant.title].join(' ')).join(' ');
        const haystack = [product.title, product.type, product.handle, product.categoryId, variants].join(' ').toLowerCase();
        (card.closest('.ringneck-choice') || card).hidden = (selectedCategory && product.categoryId !== selectedCategory) || (term && !haystack.includes(term));
      });
      sendHeight();
    }
    function navigateToCategory() {
      const category = typeFilter.value;
      window.location.href = category ? '/polar-camel/' + category : '/polar-camel';
    }
    function sendHeight() {
      window.parent?.postMessage({ type: 'rd-polar-camel-height', height: document.body.offsetHeight }, '*');
    }
    cards.forEach((card) => card.addEventListener('click', () => selectProduct(card.dataset.handle, true)));
    variantSelect.addEventListener('change', () => selectVariant(variantSelect.value));
    document.querySelectorAll('.ringneck-design').forEach(link => link.addEventListener('click', () => {
      const changed = formHasDetails();
      link.target = changed ? '_blank' : '_top';
    }));
    form.elements.order_quantity.addEventListener('input', updatePrice);
    search.addEventListener('input', filterProducts);
    typeFilter.addEventListener('change', navigateToCategory);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submitButton = form.querySelector('button[type="submit"]');
      const originalText = submitButton.textContent;
      submitButton.disabled = true;
      submitButton.textContent = 'Creating checkout...';
      try {
        const response = await fetch(form.action, {
          method: 'POST',
          body: new FormData(form),
          headers: { 'Accept': 'application/json', 'X-Requested-With': 'fetch' }
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.checkoutUrl) throw new Error(result.error || 'Unable to create checkout.');
        window.top.location.href = result.checkoutUrl;
      } catch (error) {
        alert(error.message || 'Unable to create checkout. Please try again.');
        submitButton.disabled = false;
        submitButton.textContent = originalText;
      }
    });
    window.addEventListener('load', sendHeight);
    window.addEventListener('resize', sendHeight);
    selectProduct(initialHandle || products[0].handle);
    filterProducts();
  </script>
  ${customCartClientScript()}
</body>
</html>`;
}

function solarProductCardsHtml(products) {
  return products.map((product) => `
    <button class="product-card${product.featured ? " featured" : ""}" type="button" data-product-key="${escapeHtml(product.key)}">
      ${product.featured ? '<span class="pill">Featured</span>' : ""}
      <img src="${APP_BASE_URL}/assets/solar-placards/${escapeHtml(product.image)}" alt="${escapeHtml(product.title)}" loading="lazy">
      <strong>${escapeHtml(product.title)}</strong>
      <em>${Number.isFinite(product.unitPrice) ? `$${product.unitPrice.toFixed(2)}` : "Price review required"}</em>
      <small>${product.type === "placard" ? "Upload PDF plan sheet/design" : "Enter requested plate text"}</small>
    </button>
  `).join("");
}

const LOCAL_SEO_PAGES = [
  {
    area: "San Diego",
    slug: "san-diego-custom-signs-banners-name-badges",
    title: "Custom Signs, Banners & Name Badges in San Diego | Recognition Direct",
    description: "Order custom signs, 13oz banners, name badges, DTF transfers, solar placards, awards, and trophies in San Diego with proof before production and local pickup.",
    h1: "Custom Signs, Banners & Name Badges for San Diego",
    intro: "Recognition Direct helps San Diego businesses, schools, contractors, teams, and event organizers order custom print products online with real local support.",
    localNote: "From quick banner orders to repeat name badge programs, we make ordering clear, review artwork before production, and keep pickup easy for customers across San Diego.",
    proofNote: "Every custom order is reviewed before production, and we send a proof when the product needs artwork approval.",
    areaServed: ["San Diego", "Spring Valley", "La Mesa", "East County", "Jamul", "San Diego County"],
    focus: ["Custom signs", "13oz vinyl banners", "Name badges", "DTF transfers", "Solar placards", "Awards and trophies"],
  },
  {
    area: "Spring Valley",
    slug: "spring-valley-custom-signs-banners-name-badges",
    title: "Custom Signs, Banners & Name Badges in Spring Valley | Recognition Direct",
    description: "Spring Valley custom signs, banners, name badges, solar placards, DTF transfers, and awards with proof before production and convenient drive-by pickup.",
    h1: "Custom Signs, Banners & Name Badges in Spring Valley",
    intro: "Recognition Direct is based in Spring Valley and gives local customers a fast way to order banners, signs, name badges, solar placards, awards, and DTF transfers.",
    localNote: "Our convenient drive-by pickup makes it simple for Spring Valley customers to order online, approve artwork, and pick up when the order is ready.",
    proofNote: "We review the details before production so the finished order matches the size, wording, artwork, and deadline you requested.",
    areaServed: ["Spring Valley", "La Mesa", "San Diego", "East County", "Jamul", "El Cajon"],
    focus: ["Drive-by pickup", "Custom signs", "13oz banners", "Name badge reorders", "Solar placards", "Trophies and awards"],
  },
  {
    area: "La Mesa",
    slug: "la-mesa-custom-signs-banners-name-badges",
    title: "Custom Signs, Banners & Name Badges in La Mesa | Recognition Direct",
    description: "La Mesa custom signs, vinyl banners, name badges, awards, trophies, DTF transfers, and solar placards with online ordering and local pickup nearby.",
    h1: "Custom Signs, Banners & Name Badges for La Mesa",
    intro: "La Mesa businesses, schools, sports teams, and organizations can order custom banners, signs, badges, awards, and solar placards online through Recognition Direct.",
    localNote: "We are close by in Spring Valley, making pickup convenient for La Mesa customers who want local service without a long back-and-forth ordering process.",
    proofNote: "If a design needs review, we send a proof before production so you can approve the layout before it is made.",
    areaServed: ["La Mesa", "Spring Valley", "San Diego", "East County", "Lemon Grove", "El Cajon"],
    focus: ["Local pickup near La Mesa", "Custom banners", "Name badges", "Signs and magnets", "Awards", "Solar placards"],
  },
  {
    area: "East County",
    slug: "east-county-custom-signs-banners-name-badges",
    title: "Custom Signs, Banners & Name Badges in East County | Recognition Direct",
    description: "East County custom signs, banners, name badges, solar placards, awards, trophies, and DTF transfers with online ordering, local pickup, and proof before production.",
    h1: "Custom Signs, Banners & Name Badges for East County",
    intro: "Recognition Direct serves East County with custom signs, 13oz banners, name badges, trophies, awards, solar placards, DTF transfers, and repeat-order support.",
    localNote: "We work with customers from Spring Valley, La Mesa, El Cajon, Santee, Jamul, Alpine, Lemon Grove, and beyond.",
    proofNote: "Our process is built for speed and clarity: order online, upload artwork or details, receive a proof when needed, then pick up locally or have it shipped.",
    areaServed: ["East County", "Spring Valley", "La Mesa", "El Cajon", "Santee", "Jamul", "Alpine", "Lemon Grove"],
    focus: ["East County signs", "Sports banners", "Name badge programs", "Solar placards", "Awards", "DTF transfers"],
  },
  {
    area: "Jamul",
    slug: "jamul-custom-banners-signs",
    title: "Custom Banners, Signs & Name Badges in Jamul | Recognition Direct",
    description: "Jamul custom banners, youth sports banners, signs, name badges, awards, trophies, and solar placards with local pickup and proof before production.",
    h1: "Custom Banners, Signs & Name Badges for Jamul",
    intro: "Recognition Direct helps Jamul teams, leagues, businesses, schools, and families order custom banners, signs, name badges, awards, and solar placards online.",
    localNote: "We are a local option for youth sports banners, event signs, business signage, and repeat orders that need clear communication and fast turnaround.",
    proofNote: "For custom artwork, we review the order and send a proof before production so the final product is ready for pickup or shipping.",
    areaServed: ["Jamul", "Spring Valley", "East County", "San Diego County"],
    focus: ["Jamul banners", "Youth sports banners", "Custom signs", "Name badges", "Awards and trophies", "Solar placards"],
  },
];

function localSeoCanonicalPath(page) {
  return `/local/${page.slug}`;
}

function localSeoPathsForPage(page) {
  return [localSeoCanonicalPath(page), `/pages/local-${page.slug}`];
}

function getLocalSeoPageByPath(pathname) {
  return LOCAL_SEO_PAGES.find((page) => localSeoPathsForPage(page).includes(pathname));
}

function jsonLdSafe(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function localSeoPageHtml(page) {
  const canonicalUrl = `https://recognition-direct.com${localSeoCanonicalPath(page)}`;
  const productLinks = [
    { href: "/products/13oz-vinyl-banner?view=catalog-configurator-v4", label: "Build a 13oz banner", note: "$2.50 per sq ft with hems and grommets included" },
    { href: "/pages/name-badges", label: "Order name badges", note: "Badge colors, frames, fasteners, and quantity pricing" },
    { href: "/pages/solar-placards", label: "Order solar placards", note: "Upload plan sheets or enter custom plate text" },
    { href: "/pages/trophies", label: "Shop trophies", note: "Personalized plate text and online checkout" },
  ];
  const faqs = [
    {
      question: `Do you serve ${page.area} customers?`,
      answer: `Yes. Recognition Direct serves ${page.area} and nearby San Diego County customers with custom signs, banners, name badges, awards, solar placards, and DTF transfers.`,
    },
    {
      question: "Can I pick up my order locally?",
      answer: "Yes. We offer convenient local pickup, including drive-by pickup when available, and we also ship orders when customers prefer delivery.",
    },
    {
      question: "Will I receive a proof before production?",
      answer: "Yes. For custom artwork and products that need approval, we send a proof before production so you can review the design.",
    },
  ];
  const schema = [
    {
      "@context": "https://schema.org",
      "@type": "LocalBusiness",
      name: "Recognition Direct",
      url: canonicalUrl,
      image: "https://recognition-direct.com/assets/full-color-banner-eye.png",
      telephone: "+1-619-465-0055",
      email: "roth@recognition-direct.com",
      address: {
        "@type": "PostalAddress",
        streetAddress: "8680 Troy Street",
        addressLocality: "Spring Valley",
        addressRegion: "CA",
        postalCode: "91977",
        addressCountry: "US",
      },
      areaServed: page.areaServed,
      description: page.description,
      makesOffer: productLinks.map((item) => ({
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: item.label,
          description: item.note,
        },
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answer,
        },
      })),
    },
  ];
  const focusList = page.focus.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const productCards = productLinks.map((item) => `
    <a class="rd-card" href="${escapeHtml(item.href)}">
      <strong>${escapeHtml(item.label)}</strong>
      <span>${escapeHtml(item.note)}</span>
    </a>
  `).join("");
  const localLinks = LOCAL_SEO_PAGES.map((item) => `
    <a href="${escapeHtml(localSeoCanonicalPath(item))}"${item.slug === page.slug ? ' aria-current="page"' : ""}>${escapeHtml(item.area)}</a>
  `).join("");
  const faqHtml = faqs.map((item) => `
    <details>
      <summary>${escapeHtml(item.question)}</summary>
      <p>${escapeHtml(item.answer)}</p>
    </details>
  `).join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(page.title)}</title>
  <meta name="description" content="${escapeHtml(page.description)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:title" content="${escapeHtml(page.title)}">
  <meta property="og:description" content="${escapeHtml(page.description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="website">
  <meta property="og:image" content="https://recognition-direct.com/assets/full-color-banner-eye.png">
  <style>
    :root {
      color-scheme: light;
      --blue: #3154b8;
      --red: #d7192a;
      --ink: #111827;
      --muted: #4b5563;
      --line: #d8e0ee;
      --soft: #f4f7fc;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Arial, Helvetica, sans-serif;
      color: var(--ink);
      background: #fff;
      line-height: 1.55;
    }
    a { color: #1f49b6; font-weight: 700; text-decoration: none; }
    a:hover { text-decoration: underline; }
    .rd-top {
      border-bottom: 1px solid var(--line);
      background: #fff;
    }
    .rd-top-inner {
      width: min(1180px, calc(100% - 32px));
      margin: 0 auto;
      min-height: 92px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
    }
    .rd-brand {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-weight: 800;
      color: var(--ink);
    }
    .rd-brand span {
      color: var(--muted);
      font-size: 13px;
      font-weight: 600;
    }
    .rd-nav {
      display: flex;
      flex-wrap: wrap;
      gap: 18px;
      font-size: 14px;
    }
    .rd-sale {
      background: var(--blue);
      color: #fff;
      text-align: center;
      padding: 12px 16px;
      font-weight: 800;
    }
    .rd-page {
      width: min(1180px, calc(100% - 32px));
      margin: 0 auto;
      padding: 44px 0 56px;
    }
    .rd-hero {
      display: grid;
      grid-template-columns: minmax(0, 1.02fr) minmax(320px, 0.98fr);
      gap: 34px;
      align-items: start;
    }
    .rd-hero-media {
      border: 1px solid var(--line);
      background: var(--soft);
    }
    .rd-hero-media img {
      display: block;
      width: 100%;
      aspect-ratio: 5 / 3;
      object-fit: cover;
    }
    .rd-kicker {
      color: var(--red);
      font-size: 12px;
      font-weight: 800;
      text-transform: uppercase;
    }
    h1 {
      margin: 8px 0 14px;
      font-size: clamp(36px, 5vw, 60px);
      line-height: 1.08;
      font-weight: 500;
    }
    h2 {
      margin: 0 0 12px;
      font-size: 25px;
      line-height: 1.2;
    }
    p { color: var(--muted); margin: 0 0 18px; }
    .rd-price {
      display: inline-flex;
      align-items: baseline;
      gap: 8px;
      margin: 8px 0 22px;
      padding: 16px 22px;
      border-left: 5px solid var(--blue);
      background: #eef3ff;
      font-weight: 800;
    }
    .rd-price strong { font-size: 26px; }
    .rd-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 24px;
    }
    .rd-button {
      display: inline-flex;
      justify-content: center;
      align-items: center;
      min-height: 48px;
      padding: 13px 20px;
      border: 1px solid var(--blue);
      background: #fff;
      color: #2247b2;
      font-weight: 800;
    }
    .rd-button.primary {
      background: var(--blue);
      color: #fff;
    }
    .rd-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      margin: 28px 0;
    }
    .rd-card,
    .rd-panel,
    details {
      border: 1px solid var(--line);
      border-radius: 6px;
      background: #fff;
    }
    .rd-card {
      min-height: 118px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .rd-card span {
      color: var(--muted);
      font-weight: 400;
    }
    .rd-panel {
      margin-top: 30px;
      padding: 24px;
    }
    .rd-panel ul {
      margin: 0;
      padding-left: 20px;
      color: var(--muted);
    }
    .rd-local-links {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 12px;
    }
    .rd-local-links a {
      border: 1px solid var(--line);
      border-radius: 6px;
      padding: 9px 12px;
      background: var(--soft);
      color: var(--ink);
    }
    .rd-local-links a[aria-current="page"] {
      border-color: var(--blue);
      color: var(--blue);
    }
    details {
      padding: 16px 18px;
      margin: 10px 0;
    }
    summary {
      cursor: pointer;
      font-weight: 800;
    }
    details p {
      margin-top: 10px;
      margin-bottom: 0;
    }
    .rd-footer-note {
      margin-top: 28px;
      padding-top: 22px;
      border-top: 1px solid var(--line);
      color: var(--muted);
      font-size: 14px;
    }
    @media (max-width: 860px) {
      .rd-top-inner { align-items: flex-start; flex-direction: column; padding: 18px 0; }
      .rd-hero, .rd-grid { grid-template-columns: 1fr; }
      .rd-page { padding-top: 30px; }
      .rd-button { width: 100%; }
      h1 { font-size: 40px; }
    }
  </style>
  <script type="application/ld+json">${jsonLdSafe(schema)}</script>
</head>
<body>
  <header class="rd-top">
    <div class="rd-top-inner">
      <a class="rd-brand" href="https://recognition-direct.com/">
        Recognition Direct
        <span>Family run since 1984</span>
      </a>
      <nav class="rd-nav" aria-label="Main navigation">
        <a href="https://recognition-direct.com/">Home</a>
        <a href="https://recognition-direct.com/pages/how-ordering-works">How Ordering Works</a>
        <a href="https://recognition-direct.com/products/13oz-vinyl-banner?view=catalog-configurator-v4">Banners</a>
        <a href="https://recognition-direct.com/pages/name-badges">Name Badges</a>
        <a href="https://recognition-direct.com/pages/contact">Contact</a>
      </nav>
    </div>
    <div class="rd-sale">Full Color Banner Sale: 13oz banners are $2.50 per sq ft</div>
  </header>
  <main class="rd-page">
    <section class="rd-hero">
      <div class="rd-hero-media">
        <img src="/assets/full-color-banner-eye.png" alt="Full color banner printed by Recognition Direct">
      </div>
      <div>
        <div class="rd-kicker">Serving ${escapeHtml(page.area)} and beyond</div>
        <h1>${escapeHtml(page.h1)}</h1>
        <p>${escapeHtml(page.intro)}</p>
        <div class="rd-price"><strong>$2.50</strong><span>per sq ft 13oz banners</span></div>
        <div class="rd-actions">
          <a class="rd-button primary" href="/products/13oz-vinyl-banner?view=catalog-configurator-v4">Build a 13oz banner</a>
          <a class="rd-button" href="/pages/name-badges">Shop name badges</a>
          <a class="rd-button" href="https://recognition-direct.com/">Return to Home Page</a>
        </div>
        <p>${escapeHtml(page.localNote)}</p>
      </div>
    </section>

    <section class="rd-grid" aria-label="Popular local products">
      ${productCards}
    </section>

    <section class="rd-panel">
      <h2>Local ordering with proof before production</h2>
      <p>${escapeHtml(page.proofNote)}</p>
      <ul>
        ${focusList}
      </ul>
    </section>

    <section class="rd-panel">
      <h2>Helpful banner design resources</h2>
      <p>Need help creating a banner idea? Customers can use our ChatGPT banner design guide, then upload the design, photos, logo, or notes with the order.</p>
      <a class="rd-button" href="/pages/custom-banners-from-chatgpt-designs">Learn how AI banner printing works</a>
    </section>

    <section class="rd-panel">
      <h2>More local service areas</h2>
      <p>Recognition Direct serves local customers across San Diego County with online ordering, proof support, pickup, and shipping.</p>
      <div class="rd-local-links">${localLinks}</div>
    </section>

    <section class="rd-panel">
      <h2>Frequently asked questions</h2>
      ${faqHtml}
    </section>

    <p class="rd-footer-note">Recognition Direct, 8680 Troy Street, Spring Valley, CA 91977. Call 619-465-0055 or email roth@recognition-direct.com for help with custom signs, banners, name badges, solar placards, awards, and more.</p>
  </main>
</body>
</html>`;
}

function solarPlacardsPageHtml() {
  const featured = SOLAR_PLACARD_PRODUCTS.filter((product) => product.type === "placard" && product.featured);
  const otherPlacards = SOLAR_PLACARD_PRODUCTS.filter((product) => product.type === "placard" && !product.featured);
  const plates = SOLAR_PLACARD_PRODUCTS.filter((product) => product.type === "plate");
  const first = SOLAR_PLACARD_PRODUCTS[0];
  const pageTitle = "Solar Placards & PV Labels | San Diego + Shipping";
  const pageDescription = "Order solar placards, PV warning labels, and custom solar plates online. San Diego pickup or shipping across California and the U.S. Proof before production.";
  const pageImage = `/assets/solar-placards/${first.image}`;
  const faqSchema = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: "What should I upload for a solar placard order?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Upload the PDF plan sheet or reference file that contains the solar placard design, layout, and required labeling. Recognition Direct reviews the file and sends a proof before production."
        }
      },
      {
        "@type": "Question",
        name: "Can Recognition Direct make custom solar plates?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Yes. Custom solar plates can be ordered by entering the requested text and size. The maximum custom plate size is 12 inches by 24 inches or 24 inches by 12 inches."
        }
      },
      {
        "@type": "Question",
        name: "Do you offer local pickup for solar placards?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Yes. Solar placard orders can be shipped or picked up at 8680 Troy St., Spring Valley, CA 91977."
        }
      },
      {
        "@type": "Question",
        name: "Do you ship solar placards outside San Diego?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Yes. Solar placards and PV labels are lightweight and can be shipped for projects outside San Diego, including South Bay, Southern California, California, and other U.S. locations."
        }
      },
      {
        "@type": "Question",
        name: "Can you make NEC or AHJ-required PV warning labels?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Yes. Recognition Direct can produce PV warning labels and solar plates from the wording, plan sheet, or reference file supplied with the order. Solar code, utility, and inspector requirements vary by project, so customers should confirm the final wording before production."
        }
      },
      {
        "@type": "Question",
        name: "Will I receive a proof before production?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Yes. Recognition Direct sends a proof before production so the final solar placard or plate can be reviewed before it is made."
        }
      }
    ]
  }).replace(/</g, "\\u003c");
  const serviceSchema = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Service",
    name: "Solar Placards and PV Labels",
    serviceType: "Solar placard and PV label production",
    description: "Custom solar placards, PV warning labels, and engraved-style solar plates with plan-sheet upload, proof before production, San Diego pickup, and shipping across California and the U.S.",
    provider: {
      "@type": "LocalBusiness",
      name: "Recognition Direct",
      telephone: "619-465-0055",
      address: {
        "@type": "PostalAddress",
        streetAddress: "8680 Troy Street",
        addressLocality: "Spring Valley",
        addressRegion: "CA",
        postalCode: "91977",
        addressCountry: "US"
      }
    },
    areaServed: [
      "San Diego",
      "San Diego County",
      "Spring Valley",
      "La Mesa",
      "El Cajon",
      "Chula Vista",
      "National City",
      "Imperial Beach",
      "Otay Mesa",
      "San Ysidro",
      "Southern California",
      "California",
      "United States"
    ],
    offers: {
      "@type": "Offer",
      availability: "https://schema.org/InStock",
      category: "Solar placards and PV labels"
    }
  }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(pageDescription)}">
  ${checkoutSeoTags({ title: pageTitle, description: pageDescription, path: "/solar-placards", image: pageImage })}
  <script type="application/ld+json">${faqSchema}</script>
  <script type="application/ld+json">${serviceSchema}</script>
  <style>
    :root{--ink:#18212f;--muted:#5d6675;--line:#d9dee7;--accent:#c6262e;--blue:#3154b8;--soft:#f5f7fb}
    *{box-sizing:border-box}
    body{margin:0;background:#fff;color:var(--ink);font:16px/1.45 Arial,Helvetica,sans-serif}
    .wrap{width:min(1180px,calc(100% - 32px));margin:0 auto;padding:38px 0 48px}
    .eyebrow{margin:0 0 8px;color:var(--accent);font-size:13px;font-weight:900;letter-spacing:.08em;text-transform:uppercase}
    h1{margin:0;font-size:clamp(36px,5vw,62px);line-height:1}
    h2{margin:0 0 14px;font-size:24px;line-height:1.2}
    h3{margin:28px 0 12px;font-size:20px}
    .intro{max-width:760px;margin:14px 0 26px;color:var(--muted);font-size:18px}
    .layout{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(380px,.95fr);gap:24px;align-items:start}
    .panel{border:1px solid var(--line);border-radius:8px;background:#fff;padding:18px}
    .gallery{background:linear-gradient(135deg,#fff,#eef2f8)}
    .product-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    .product-card{position:relative;display:grid;gap:8px;width:100%;min-height:170px;border:1px solid var(--line);border-radius:8px;background:#fff;padding:12px;text-align:left;cursor:pointer}
    .product-card:hover,.product-card.active{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent) inset}
    .product-card img{display:block;width:auto;max-width:100%;height:auto;max-height:180px;margin:0 auto;object-fit:contain;background:#ef2d32;border-radius:4px}
    .product-card strong{font-size:15px;line-height:1.2}
    .product-card em{color:var(--accent);font-style:normal;font-weight:900}
    .product-card small{color:var(--muted);font-size:12px}
    .pill{position:absolute;top:10px;left:10px;z-index:1;border-radius:999px;background:#18212f;color:#fff;padding:4px 8px;font-size:11px;font-weight:900;text-transform:uppercase}
    .selected{display:grid;gap:14px}
    .preview{display:block;width:auto;max-width:100%;height:auto;max-height:520px;margin:0 auto;object-fit:contain;border:1px solid var(--line);border-radius:8px;background:#ef2d32}
    form{display:grid;gap:16px}
    .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
    .full{grid-column:1/-1}
    label{display:block;margin:0 0 6px;font-size:13px;font-weight:900;color:#344055}
    input,select,textarea{width:100%;min-height:44px;border:1px solid #b9c3d2;border-radius:4px;padding:10px;font:inherit;background:#fff}
    textarea{min-height:112px;resize:vertical}
    .note{margin:8px 0 0;color:var(--muted);font-size:13px}
    .price-note{border-radius:8px;background:#18212f;color:#fff;padding:16px}
    .price-note strong{display:block;margin-bottom:4px}
    .price-note span{color:#d7dde8}
    .estimate{border-radius:8px;background:#18212f;color:#fff;padding:16px}
    .estimate small{display:block;color:#d7dde8;text-transform:uppercase;font-weight:900;letter-spacing:.05em}
    .estimate strong{display:block;margin:4px 0;font-size:34px;line-height:1}
    .estimate span{color:#d7dde8}
    button.submit{min-height:50px;border:0;border-radius:4px;background:var(--accent);color:#fff;font:inherit;font-weight:900;cursor:pointer}
    .cart-actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
    .cart-actions .submit{flex:1 1 220px}
    .cart-link{display:inline-flex;align-items:center;justify-content:center;min-height:50px;flex:1 1 180px;border:1px solid var(--accent);border-radius:4px;background:#fff;color:var(--accent);font:inherit;font-weight:900;text-decoration:none}
    .seo-band{margin-top:30px;border:1px solid var(--line);border-left:5px solid var(--accent);border-radius:8px;background:#fff;padding:24px}
    .seo-band p{margin:0;color:var(--muted)}
    .seo-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:18px}
    .seo-card{border:1px solid var(--line);border-radius:8px;background:var(--soft);padding:16px}
    .seo-card strong{display:block;margin-bottom:6px;font-size:15px}
    .seo-card span{display:block;color:var(--muted);font-size:14px}
    .faq{margin-top:24px}
    .faq details{border-top:1px solid var(--line);padding:14px 0}
    .faq details:last-child{border-bottom:1px solid var(--line)}
    .faq summary{cursor:pointer;font-weight:900}
    .faq p{margin:8px 0 0;color:var(--muted)}
    .service-area{margin-top:14px;color:var(--muted);font-size:14px}
    [hidden]{display:none!important}
    @media(max-width:920px){.layout{grid-template-columns:1fr}.product-grid{grid-template-columns:1fr 1fr}.seo-grid{grid-template-columns:1fr}}
    @media(max-width:560px){.product-grid,.grid{grid-template-columns:1fr}.seo-band{padding:18px}}
  </style>
</head>
<body>
  <main class="wrap">
    <p class="eyebrow">Recognition Direct</p>
    <h1>Solar Placards &amp; PV Labels</h1>
    <p class="intro">Order solar placards, PV warning labels, and custom red-and-white solar plates for San Diego County installs or shipped solar jobs throughout California and the U.S. Upload your PDF plan sheet or enter plate text online, then receive a proof before production.</p>
    ${productTrustBlocksHtml("solar")}

    <div class="layout">
      <section class="panel gallery" aria-label="Solar placard products">
        <h2>Featured Solar Placards</h2>
        <div class="product-grid">${solarProductCardsHtml(featured)}</div>
        <h3>Other Solar Placards</h3>
        <div class="product-grid">${solarProductCardsHtml(otherPlacards)}</div>
        <h3>Solar Plates</h3>
        <div class="product-grid">${solarProductCardsHtml(plates)}</div>
      </section>

      <section class="selected">
        <img class="preview" data-preview src="${APP_BASE_URL}/assets/solar-placards/${escapeHtml(first.image)}" alt="${escapeHtml(first.title)}">
        <form action="${APP_BASE_URL}/api/solar-placard-checkout" method="post" enctype="multipart/form-data" data-solar-form>
          <input type="hidden" name="product_key" value="${escapeHtml(first.key)}">
          <div class="panel grid">
            <div class="full">
              <label for="selected_product">Selected item</label>
              <input id="selected_product" data-selected-title value="${escapeHtml(first.title)}" readonly>
              <p class="note" data-selected-instruction>Upload the PDF plan sheet that contains the placard design.</p>
            </div>
            <div>
              <label for="order_quantity">Quantity</label>
              <input id="order_quantity" name="order_quantity" type="number" min="1" step="1" value="1" required>
            </div>
            <div>
              <label for="delivery_method">Delivery</label>
              <select id="delivery_method" name="delivery_method">
                <option value="ship">Ship</option>
                <option value="pickup-spring-valley">${SPRING_VALLEY_PICKUP_LABEL}</option>
              </select>
            </div>
            <div data-custom-size hidden>
              <label for="custom_width">Custom width in inches</label>
              <input id="custom_width" name="custom_width" type="number" min="0.1" max="${SOLAR_CUSTOM_PLATE_MAX_LONG_SIDE_INCHES}" step="0.1">
            </div>
            <div data-custom-size hidden>
              <label for="custom_height">Custom height in inches</label>
              <input id="custom_height" name="custom_height" type="number" min="0.1" max="${SOLAR_CUSTOM_PLATE_MAX_LONG_SIDE_INCHES}" step="0.1">
            </div>
            <div class="full" data-custom-size hidden>
              <p class="note">Custom solar plates can be up to 12&quot; x 24&quot; or 24&quot; x 12&quot; max.</p>
            </div>
            <div class="full" data-placard-upload>
              <label for="plan_file">PDF plan sheet / placard design</label>
              <input id="plan_file" name="plan_file" type="file" accept=".pdf,application/pdf">
              <p class="note">Upload the plan sheet that shows the placard layout and required labeling.</p>
            </div>
            <div class="full" data-plate-text hidden>
              <label for="plate_text">Plate text</label>
              <textarea id="plate_text" name="plate_text" placeholder="Type the exact text you would like on the plate."></textarea>
            </div>
            <div class="full">
              <label for="artwork">Additional artwork or reference file</label>
              <input id="artwork" name="artwork" type="file" accept=".pdf,.ai,.eps,.psd,.jpg,.jpeg,.png">
            </div>
          </div>

          <div class="panel grid">
            <div>
              <label for="name">Name</label>
              <input id="name" name="name" required>
            </div>
            <div>
              <label for="company">Company</label>
              <input id="company" name="company">
            </div>
            <div>
              <label for="email">Email</label>
              <input id="email" name="email" type="email" required>
            </div>
            <div>
              <label for="phone">Phone</label>
              <input id="phone" name="phone" type="tel">
            </div>
            <div>
              <label for="need_by">Need-by date</label>
              <input id="need_by" name="need_by" type="date">
            </div>
            <div class="full">
              <label for="notes">Notes</label>
              <textarea id="notes" name="notes" placeholder="Tell us anything else we should know about the solar placard or plate."></textarea>
            </div>
          </div>

          <div class="estimate">
            <small data-price-label>Pricing review required</small>
            <strong data-price-total>Quote</strong>
      <span data-price-message>You will receive a proof before production.</span>
          </div>
          <div class="cart-actions">
            <button class="submit" type="submit">Add to Cart</button>
            <a class="cart-link" data-custom-cart-link href="${APP_BASE_URL}/custom-order-cart" target="_top">Go to Cart</a>
          </div>
          <p class="note"><strong>Add as many solar items as you need.</strong> Add the current item to your cart, then keep shopping or go to cart when ready.</p>
        </form>
      </section>
    </div>

    <section class="seo-band" aria-labelledby="solar-seo-heading">
      <p class="eyebrow">Solar installer support</p>
      <h2 id="solar-seo-heading">Solar placards for San Diego installers and shipped PV label orders</h2>
      <p>Recognition Direct helps solar contractors, project coordinators, and homeowners order clear solar placards without slowing down the job. Choose a standard placard size, upload the PDF plan sheet that contains the design, or order a custom plate with the exact text needed for the project.</p>
      <div class="seo-grid">
        <div class="seo-card">
          <strong>Upload the plan sheet</strong>
          <span>Send the PDF that shows the placard design, NEC/AHJ wording, or PV labeling details, and we will review it before production.</span>
        </div>
        <div class="seo-card">
          <strong>Local pickup or shipping</strong>
          <span>San Diego County orders can use local pickup, and lightweight solar placard orders can be shipped to South Bay, Southern California, California, and U.S. job sites.</span>
        </div>
        <div class="seo-card">
          <strong>Proof before production</strong>
          <span>We send a proof so your solar placard, warning label, or custom plate can be checked before it is made.</span>
        </div>
      </div>
      <p class="service-area">Recognition Direct serves San Diego, Spring Valley, La Mesa, El Cajon, Chula Vista, National City, Imperial Beach, Otay Mesa, San Ysidro, and nearby San Diego County solar projects, with shipping available for customers outside the local pickup area. Note: solar code, utility, and inspection requirements can vary by project. Installers and customers are responsible for confirming final requirements with the city, county, utility, or inspector for the job.</p>

      <div class="faq" aria-label="Solar placard frequently asked questions">
        <h3>Solar Placard Ordering Questions</h3>
        <details>
          <summary>What file should I upload?</summary>
          <p>Upload the PDF plan sheet or reference file that contains the solar placard design, layout, and required labeling. If something is unclear, we will contact you before production.</p>
        </details>
        <details>
          <summary>Can you make custom solar plates?</summary>
          <p>Yes. Choose the custom plate option, enter the size and exact text, and upload any artwork or reference file. Custom plates can be up to 12&quot; x 24&quot; or 24&quot; x 12&quot;.</p>
        </details>
        <details>
          <summary>Do you offer pickup for local solar companies?</summary>
          <p>Yes. Solar placard orders can be shipped or picked up locally when available. Local pickup is especially useful for San Diego, Spring Valley, La Mesa, East County, and South Bay solar companies.</p>
        </details>
        <details>
          <summary>Do you ship solar placards outside San Diego?</summary>
          <p>Yes. Solar placards and PV labels are lightweight and can be shipped for projects outside San Diego, including South Bay, Southern California, California, and other U.S. locations.</p>
        </details>
        <details>
          <summary>Can you make NEC or AHJ-required PV warning labels?</summary>
          <p>Yes. We can produce PV warning labels and solar plates from the wording, plan sheet, or reference file you provide. Requirements vary by project, so please confirm the final wording, size, color, and material requirements before production.</p>
        </details>
        <details>
          <summary>Will I receive a proof?</summary>
          <p>Yes. You will receive a proof before production so the placard or plate can be reviewed before it is made.</p>
        </details>
      </div>
    </section>
  </main>
  <script>
    const products = ${JSON.stringify(SOLAR_PLACARD_PRODUCTS)};
    const customSquareInchRate = ${SOLAR_CUSTOM_PLATE_SQUARE_INCH_RATE};
    const customMaxLongSide = ${SOLAR_CUSTOM_PLATE_MAX_LONG_SIDE_INCHES};
    const customMaxShortSide = ${SOLAR_CUSTOM_PLATE_MAX_SHORT_SIDE_INCHES};
    const form = document.querySelector('[data-solar-form]');
    const cards = [...document.querySelectorAll('[data-product-key]')];
    const preview = document.querySelector('[data-preview]');
    const selectedTitle = document.querySelector('[data-selected-title]');
    const selectedInstruction = document.querySelector('[data-selected-instruction]');
    const customSizeFields = [...document.querySelectorAll('[data-custom-size]')];
    const placardUpload = document.querySelector('[data-placard-upload]');
    const plateText = document.querySelector('[data-plate-text]');
    const priceLabel = document.querySelector('[data-price-label]');
    const priceTotal = document.querySelector('[data-price-total]');
    const priceMessage = document.querySelector('[data-price-message]');
    const selectedPanel = document.querySelector('.selected');
    let selectedProduct = products[0];
    function money(value) {
      return '$' + Number(value).toFixed(2);
    }
    function updatePrice() {
      const quantity = Math.max(1, Number.parseInt(form.elements.order_quantity.value || '1', 10));
      const customWidth = Number.parseFloat(form.elements.custom_width.value || '');
      const customHeight = Number.parseFloat(form.elements.custom_height.value || '');
      if (selectedProduct.key === 'plate-custom' && Number.isFinite(customWidth) && Number.isFinite(customHeight) && customWidth > 0 && customHeight > 0) {
        const area = customWidth * customHeight;
        const shortSide = Math.min(customWidth, customHeight);
        const longSide = Math.max(customWidth, customHeight);
        if (longSide > customMaxLongSide || shortSide > customMaxShortSide) {
          priceLabel.textContent = 'Size too large';
          priceTotal.textContent = 'Adjust size';
          priceMessage.textContent = 'Maximum custom plate size is 12" x 24" or 24" x 12".';
          return;
        }
        const unitPrice = area * customSquareInchRate;
        priceLabel.textContent = money(customSquareInchRate) + ' per square inch';
        priceTotal.textContent = money(unitPrice * quantity);
        priceMessage.textContent = area.toFixed(2) + ' sq in each. Estimated total based on custom size and quantity.';
      } else if (selectedProduct.key === 'plate-custom') {
        priceLabel.textContent = money(customSquareInchRate) + ' per square inch';
        priceTotal.textContent = 'Enter size';
        priceMessage.textContent = 'Enter custom width and height in inches to estimate the price.';
      } else if (Number.isFinite(selectedProduct.unitPrice)) {
        priceLabel.textContent = money(selectedProduct.unitPrice) + ' each';
        priceTotal.textContent = money(selectedProduct.unitPrice * quantity);
        priceMessage.textContent = 'Estimated total based on selected item and quantity. You will receive a proof before production.';
      } else {
        priceLabel.textContent = 'Pricing review required';
        priceTotal.textContent = 'Quote';
        priceMessage.textContent = 'Submit this item and we will confirm pricing before production.';
      }
    }
    function scrollToSelectedPanel() {
      if (!selectedPanel || !window.matchMedia('(max-width: 920px)').matches) return;
      window.setTimeout(() => {
        window.parent?.postMessage({
          type: 'rd-solar-select',
          offsetTop: selectedPanel.offsetTop
        }, '*');
        selectedPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const firstField = selectedPanel.querySelector('input, select, textarea, button');
        if (firstField) window.setTimeout(() => firstField.focus({ preventScroll: true }), 220);
      }, 60);
    }
    function selectProduct(key, shouldScroll = false) {
      const product = products.find((entry) => entry.key === key) || products[0];
      selectedProduct = product;
      form.elements.product_key.value = product.key;
      selectedTitle.value = product.title;
      preview.src = '${APP_BASE_URL}/assets/solar-placards/' + product.image;
      preview.alt = product.title;
      selectedInstruction.textContent = product.type === 'placard'
        ? 'Upload the PDF plan sheet that contains the placard design.'
        : 'Type the exact text you would like on the plate.';
      placardUpload.hidden = product.type !== 'placard';
      plateText.hidden = product.type !== 'plate';
      customSizeFields.forEach((field) => { field.hidden = product.key !== 'plate-custom'; });
      cards.forEach((card) => card.classList.toggle('active', card.dataset.productKey === product.key));
      updatePrice();
      if (shouldScroll) scrollToSelectedPanel();
    }
    cards.forEach((card) => card.addEventListener('click', () => selectProduct(card.dataset.productKey, true)));
    form.elements.order_quantity.addEventListener('input', updatePrice);
    form.elements.custom_width.addEventListener('input', updatePrice);
    form.elements.custom_height.addEventListener('input', updatePrice);
    selectProduct('${escapeHtml(first.key)}');
  </script>
  ${customCartClientScript()}
</body>
</html>`;
}

function solarPlacardsThanksHtml(url) {
  const id = escapeHtml(url.searchParams.get("id") || "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Solar Request Sent | Recognition Direct</title>
  <style>body{margin:0;font:16px/1.45 Arial,Helvetica,sans-serif;color:#18212f}.wrap{width:min(760px,calc(100% - 32px));margin:0 auto;padding:56px 0}.box{border:1px solid #d9dee7;border-radius:8px;padding:24px}h1{margin:0 0 12px;font-size:38px;line-height:1}p{color:#5d6675}.button{display:inline-flex;align-items:center;justify-content:center;min-height:46px;margin-top:10px;padding:0 18px;background:#3154b8;color:#fff;text-decoration:none;border-radius:4px;font-weight:800}</style>
</head>
<body>
  <main class="wrap">
    <div class="box">
      <h1>Solar request sent</h1>
      <p>Thank you. Your solar placard or plate request has been saved for review. We will follow up with pricing before any checkout is created.</p>
      ${id ? `<p>Request ID: ${id}</p>` : ""}
      <a class="button" href="${APP_BASE_URL}/solar-placards">Back to Solar Placards</a>
    </div>
  </main>
</body>
</html>`;
}

function leagueBannerThanksHtml(url) {
  const id = escapeHtml(url.searchParams.get("id") || "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Banner Order Sent | Recognition Direct</title>
  <style>
    body{margin:0;font:16px/1.45 Arial,Helvetica,sans-serif;color:#18212f;background:#f7f9fc}
    .wrap{width:min(760px,calc(100% - 32px));margin:0 auto;padding:56px 0}
    .box{background:#fff;border:1px solid #d9dee7;border-radius:8px;padding:28px}
    h1{margin:0 0 12px;font-size:38px;line-height:1}
    p{color:#4d5868}
    .billing{margin:18px 0;padding:18px;border-left:4px solid #3154b8;background:#f1f5ff;font-size:20px;font-weight:800;color:#14213d}
    .button{display:inline-flex;align-items:center;justify-content:center;min-height:46px;margin-top:10px;padding:0 18px;background:#3154b8;color:#fff;text-decoration:none;border-radius:4px;font-weight:800}
  </style>
</head>
<body>
  <main class="wrap">
    <div class="box">
      <h1>Banner order received</h1>
      <p>Thank you. Your Jamul team banner details have been sent to Recognition Direct for design and proofing.</p>
      <div class="billing">Your order will be billed to Jamul AYSO.</div>
      <p>No payment is due from you today. We will prepare the banner proof and follow the league billing process.</p>
      ${id ? `<p>Order reference: ${id}</p>` : ""}
      <a class="button" href="${APP_BASE_URL}/jamul-ayso-banners">Submit another banner</a>
    </div>
  </main>
</body>
</html>`;
}

async function handleMockCheckout(res, url) {
  const id = url.searchParams.get("id") || "";
  try {
    const order = JSON.parse(await readFile(join(ORDER_DIR, `${id}.json`), "utf8"));
    html(res, 200, `<!doctype html>
      <html><head><meta charset="utf-8"><title>Mock Shopify Checkout</title>
      <style>body{font:16px Arial;margin:40px;color:#18212f}.box{max-width:680px;border:1px solid #d9dee7;padding:24px;border-radius:8px}dt{font-weight:700}dd{margin:0 0 10px}</style></head>
      <body><div class="box"><h1>Mock Shopify Checkout</h1><p>Local verification only. Production redirects to Shopify payment.</p>
      <dl><dt>Item</dt><dd>Custom 13oz Vinyl Banner</dd><dt>Quantity</dt><dd>${order.quantity}</dd>
      <dt>Unit price</dt><dd>$${order.unitPrice.toFixed(2)}</dd><dt>Total</dt><dd>$${order.totalPrice.toFixed(2)}</dd>
      <dt>Delivery method</dt><dd>${escapeHtml(order.deliveryMethod || "Ship")}</dd>
      <dt>Email</dt><dd>${escapeHtml(order.email)}</dd></dl></div></body></html>`);
  } catch {
    json(res, 404, { error: "Not found." });
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", APP_BASE_URL);
  try {
    if(SHIPPING_INTEGRATION_PREVIEW){
      if(url.pathname==='/health'){return json(res,200,{ok:true,integrationPreview:true,ordersEnabled:false,paymentsEnabled:false});}
      res.setHeader('X-Robots-Tag','noindex, nofollow');
      if(req.method==='POST'&&!['/api/custom-order-cart/shipping-estimate','/api/custom-order-cart/checkout','/api/custom-order-cart/remove'].includes(url.pathname))return json(res,403,{error:'ORDER_PLACEMENT_DISABLED'});
    }
    if(url.pathname.startsWith('/team-badges/')){
      if(teamBadges)return await teamBadges.handle(req,res,url);
      return json(res,404,{error:'Not available.'});
    }
    if(url.pathname==='/badge-reorders'||url.pathname.startsWith('/badge-reorders/')){
      if(lockedBadges)return await lockedBadges.handle(req,res,url);
      return json(res,503,{ready:false,error:'Badge reorders are unavailable.'});
    }
    if(url.pathname.startsWith('/team-plates/')){
      if(teamPlates)return await teamPlates.handle(req,res,url);
      return json(res,503,{ready:false,error:'Team nameplates unavailable.'});
    }
    if(url.pathname==='/private-sign-receipts'){
      if(signReceipts&&tumblerPrivate)return await signReceipts.handle(req,res);
      return json(res,404,{});
    }
    if(url.pathname==='/private-tumbler'||url.pathname.startsWith('/private-tumbler/')){
      if(tumblerPrivate)await tumblerPrivate.handle(req,res,url);
      else json(res,503,{error:'PRIVATE_TUMBLER_PREVIEW_UNAVAILABLE'});
      return;
    }
    if(url.pathname.startsWith('/badge-studio/')) return await (await import('./badge-studio/routes.mjs')).studio(req,res,url);
    if(url.pathname==='/photo-id'||url.pathname.startsWith('/photo-id/')){
      if(photoIdOrders)await photoIdOrders.handle(req,res,url);
      else {res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'});res.end('Photo ID ordering is temporarily unavailable. Please call (619) 465-0055.');}
      return;
    }
    if(url.pathname==='/photo-id-pilot'||url.pathname.startsWith('/photo-id-pilot/')){
      if(photoIdPilot)await photoIdPilot.handle(req,res,url);
      else {res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'});res.end('The private Photo ID pilot is temporarily unavailable. Public ordering is unchanged.');}
      return;
    }
    if (await serveBadgeProductionAsset(req, res, url, Boolean(badgeDesignAccount))) return;
    if (url.pathname.startsWith(BADGE_DESIGN_PATH + "/")) {
      if (!badgeDesignAccount) return json(res, 503, { error: "SAVED_DESIGNS_UNAVAILABLE" });
      return await badgeDesignAccount.handle(req, res, url);
    }
    if (serveAwardSitemap(req, res, url)) return;
    if (req.method === "GET" && url.pathname === "/health") return json(res, 200, { ok: true, customCartAnalyticsVersion: 1, orderAttributionVersion: 1, catalogQuoteVersion: 1 });
    if (url.pathname.startsWith("/express-one") || url.pathname.startsWith("/api/express-one")) {
      if (!expressOnePortal) return json(res, 503, { error: "Express One customer access is not enabled. Please contact Recognition Direct." });
      return await expressOnePortal(req, res);
    }
    if (req.method === "GET" && url.pathname === "/order-attribution.js") return await servePublicFile(res, "order-attribution.js", "application/javascript; charset=utf-8");
    if (req.method === "GET" && url.pathname === "/store-cart-frame.js") return await servePublicFile(res, "store-cart-frame.js", "application/javascript; charset=utf-8", {"Cache-Control":"public, max-age=300"});
    if (req.method === "OPTIONS" && url.pathname.startsWith("/api/catalog-")) return json(res, 204, {}, corsHeaders(req));
    if (await catalogQuoteHandler(req, res, url)) return;
    if (req.method === "OPTIONS" && url.pathname.startsWith("/api/name-badge-")) return json(res, 204, {}, corsHeaders(req));
    if (req.method === "OPTIONS" && url.pathname.startsWith("/api/solar-placard-")) return json(res, 204, {}, corsHeaders(req));
    if (req.method === "OPTIONS" && url.pathname.startsWith("/api/premier-award-")) return json(res, 204, {}, corsHeaders(req));
    if (req.method === "OPTIONS" && url.pathname.startsWith("/api/polar-camel-")) return json(res, 204, {}, corsHeaders(req));
    if (req.method === "OPTIONS" && url.pathname.startsWith("/api/express-one-")) return json(res, 204, {}, corsHeaders(req));
    if (req.method === "OPTIONS" && url.pathname.startsWith("/api/jamul-ayso-")) return json(res, 204, {}, corsHeaders(req));
    if(stagedShipping&&req.method==='POST'&&url.pathname==='/api/custom-order-cart/shipping-estimate')return await stagedShipping.estimate(req,res,url);
    if (req.method === "OPTIONS" && url.pathname === "/api/custom-order-cart/checkout") return json(res, 204, {}, corsHeaders(req));
    if (req.method === "OPTIONS" && url.pathname === "/api/custom-order-cart/remove") return json(res, 204, {}, corsHeaders(req));
    if (req.method === "GET" && url.pathname === "/api/catalog-product") return await handleCatalogProduct(req, res, url);
    if (req.method === "POST" && url.pathname === "/api/catalog-price") return await handleCatalogPrice(req, res);
    if (req.method === "POST" && url.pathname === "/api/name-badge-price") return await handleNameBadgePrice(req, res);
    if (req.method === "POST" && url.pathname === "/api/solar-placard-price") return await handleSolarPlacardPrice(req, res);
    if (req.method === "POST" && url.pathname === "/api/premier-award-price") return await handlePremierAwardPrice(req, res);
    if(req.method==='GET'&&url.pathname==='/api/tumbler-native-status')return json(res,200,tumblerPrivate?.launchStatus()||{enabled:false},corsHeaders(req));
    if(url.pathname.startsWith('/tumbler-proof/')){if(tumblerPrivate)return await tumblerPrivate.handle(req,res,url);return json(res,404,{error:'Proof unavailable.'});}
    if (req.method === "POST" && url.pathname === "/api/polar-camel-price") return await handlePolarCamelPrice(req, res);
    if (req.method === "GET") {
      const localSeoPage = getLocalSeoPageByPath(url.pathname);
      if (localSeoPage) {
        return html(res, 200, localSeoPageHtml(localSeoPage), { "X-Robots-Tag": "index, follow" });
      }
    }
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/custom-13oz-vinyl-banner")) {
      return await servePublicFile(res, "custom-13oz-vinyl-banner.html", "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/jamul-ayso-banners") {
      return await servePublicFile(res, "jamul-ayso-banners.html", "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/name-badges") return html(res, 200, nameBadgePageHtml());
    if (req.method === "GET" && url.pathname === "/custom-name-badges") return html(res, 200, customNameBadgePageHtml());
    if (req.method === "GET" && url.pathname === "/custom-name-badges/thanks") return html(res, 200, customNameBadgeThanksHtml(url));
    if (req.method === "GET" && url.pathname === "/express-one") return html(res, 200, expressOneLoginHtml());
    if (req.method === "GET" && url.pathname === "/express-one/open") return await handleExpressOneOpen(req, res, url);
    if (req.method === "GET" && url.pathname === "/express-one/release-thanks") return html(res, 200, expressOneReleaseThanksHtml(url.searchParams.get("id") || ""));
    if (req.method === "GET" && url.pathname.startsWith("/express-one/customer/")) {
      const customerId = decodeURIComponent(url.pathname.slice("/express-one/customer/".length));
      const customer = await expressOneCustomer(customerId, url.searchParams.get("code") || "");
      return customer ? html(res, 200, expressOneDashboardHtml(customer)) : html(res, 404, expressOneNotFoundHtml());
    }
    if (req.method === "GET" && url.pathname === "/solar-placards") return html(res, 200, solarPlacardsPageHtml());
    if (req.method === "GET" && url.pathname === "/solar-placards/thanks") return html(res, 200, solarPlacardsThanksHtml(url));
    if (req.method === "GET" && url.pathname === "/league-banner-order-received") return html(res, 200, leagueBannerThanksHtml(url));
    if (req.method === "GET" && url.pathname === "/baseball-softball-resin-trophies") return html(res, 200, premierAwardsPageHtml("baseball-softball", url.searchParams.get("sku") || ""));
    if (req.method === "GET" && url.pathname === "/soccer-resin-trophies") return html(res, 200, premierAwardsPageHtml("soccer", url.searchParams.get("sku") || ""));
    if (req.method === "GET" && url.pathname === "/acrylic-awards") return html(res, 200, premierAwardsPageHtml("acrylic", url.searchParams.get("sku") || ""));
    if (req.method === "GET" && url.pathname === "/award-plaques") return html(res, 200, premierAwardsPageHtml("plaques", url.searchParams.get("sku") || ""));
    if (req.method === "GET" && url.pathname === "/executive-awards") return html(res, 200, premierAwardsPageHtml("executive-awards"));
    if (req.method === "GET" && url.pathname === "/glass-crystal-awards") return html(res, 200, premierAwardsPageHtml("glass-crystal-awards"));
    if (req.method === "GET" && url.pathname === "/award-clocks") return html(res, 200, premierAwardsPageHtml("clocks"));
    if (req.method === "GET" && url.pathname === "/office-accessories") return html(res, 200, premierAwardsPageHtml("office-accessories"));
    if (req.method === "GET" && url.pathname === "/cutting-boards") return html(res, 200, premierAwardsPageHtml("cutting-boards"));
    if (req.method === "GET" && url.pathname === "/bison-river-knives") return html(res, 200, premierAwardsPageHtml("bison-river-knives"));
    if (req.method === "GET" && url.pathname === "/award-drinkware") return html(res, 200, premierAwardsPageHtml("award-drinkware"));
    if (req.method === "GET" && url.pathname === "/polar-camel") return html(res, 200, polarCamelPageHtml(url.searchParams.get("category") || ""));
    const polarCamelCategoryMatch = url.pathname.match(/^\/polar-camel\/([a-z0-9-]+)\/?$/i);
    if (req.method === "GET" && polarCamelCategoryMatch) return html(res, 200, polarCamelPageHtml(polarCamelCategoryMatch[1]));
    if (req.method === "GET" && /^\/assets\/name-badges\/[a-z0-9.-]+\.png$/i.test(url.pathname)) {
      return await servePublicFile(res, url.pathname.slice("/assets/".length), publicAssetResponseHeaders(url.pathname));
    }
    if (req.method === "GET" && /^\/assets\/solar-placards\/[a-z0-9.-]+\.png$/i.test(url.pathname)) {
      return await servePublicFile(res, url.pathname.slice("/assets/".length), publicAssetResponseHeaders(url.pathname));
    }
    if (req.method === "GET" && url.pathname === "/assets/full-color-banner-eye.png") {
      return await servePublicFile(res, "full-color-banner-eye.png", "image/png");
    }
    if (req.method === "GET" && url.pathname.startsWith("/uploads/")) return await handleUpload(req, res, url.pathname);
    if (req.method === "GET" && url.pathname === "/mock-checkout") return await handleMockCheckout(res, url);
    if (req.method === "GET" && url.pathname === "/custom-order-cart") return await handleCustomOrderCartPage(req, res, url);
    if (req.method === "GET" && url.pathname === "/api/custom-order-cart/drinkware") return await handleCartDrinkware(req, res, url);
    if (req.method === "POST" && url.pathname === "/api/banner-checkout") return await handleCheckout(req, res);
    if (req.method === "POST" && url.pathname === "/api/jamul-ayso-banner-order") return await handleJamulAysoBannerOrder(req, res);
    if (req.method === "POST" && url.pathname === "/api/catalog-checkout") return await handleCatalogCheckout(req, res);
    if (req.method === "POST" && url.pathname === "/api/name-badge-checkout") return await handleNameBadgeCheckout(req, res);
    if (req.method === "POST" && url.pathname === "/api/custom-name-badge-inquiry") return await handleCustomNameBadgeInquiry(req, res);
    if (req.method === "POST" && url.pathname === "/api/solar-placard-checkout") return await handleSolarPlacardCheckout(req, res);
    if (req.method === "POST" && url.pathname === "/api/premier-award-checkout") return await handlePremierAwardCheckout(req, res);
    if (req.method === "POST" && url.pathname === "/api/polar-camel-checkout") return await handlePolarCamelCheckout(req, res);
    if (req.method === "POST" && url.pathname === "/api/express-one-release") return await handleExpressOneRelease(req, res);
    if (req.method === "POST" && url.pathname === "/api/custom-order-cart/remove") return await handleCustomOrderCartRemove(req, res);
    if (req.method === "POST" && url.pathname === "/api/custom-order-cart/checkout") return await handleCustomOrderCartCheckout(req, res);
    return json(res, 404, { error: "Not found." });
  } catch (error) {
    console.error(error);
    return json(res, error.status??400, { error: error.message || "Unable to create checkout.", code:error.code }, corsHeaders(req));
  }
});

server.listen(PORT, SHIPPING_INTEGRATION_PREVIEW ? "127.0.0.1" : "0.0.0.0", () => {
  console.log(`Recognition Direct banner checkout listening on ${APP_BASE_URL}`);
});

